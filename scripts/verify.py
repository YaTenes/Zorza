"""Łączy prognozy NOAA z pomiarami GFZ i liczy, jak trafne były prognozy.

Kroki:
1. Czyta wszystkie pobrane prognozy (data/raw/noaa_3day/**) i zostawia tylko
   przedziały, które zaczynają się po wydaniu prognozy.
2. Do każdego przedziału dopisuje Kp zmierzony przez GFZ w tym samym przedziale.
3. Zapisuje pary do data/processed/forecast_vs_observed.csv.
4. Liczy metryki osobno dla dnia 1, 2 i 3 i zapisuje je do data/processed/metrics.json.
5. Wypisuje krótki raport po polsku.

Użycie:
    python scripts/verify.py
"""

import csv
import datetime as dt
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from parse_forecast import ForecastFormatError, parse_file, true_forecasts  # noqa: E402

FORECASTS = ROOT / "data" / "raw" / "noaa_3day"
OBSERVED = ROOT / "data" / "processed" / "kp_observed.csv"
PAIRS = ROOT / "data" / "processed" / "forecast_vs_observed.csv"
METRICS = ROOT / "data" / "processed" / "metrics.json"

# Progi. Kp jest podawany co 1/3, a NOAA uznaje za burzę G1 już wartość 5- (= 4.67).
# Dlatego "Kp ≥ 5" w praktyce oznacza Kp ≥ 4.67, a "Kp ≥ 6" oznacza Kp ≥ 5.67.
THRESHOLDS = {
    "storm": {"value": 4.67, "label": "burza (G1 lub silniejsza, Kp ≥ 5-)"},
    "aurora_pl": {"value": 5.67, "label": "próg zorzy w Polsce – przybliżenie (Kp ≥ 6-)"},
}
EPS = 0.005          # tolerancja na zaokrąglenia do 2 miejsc po przecinku
NEAR = 1.0 + EPS     # "trafienie ±1 Kp"


def load_observed() -> dict:
    obs = {}
    with OBSERVED.open(encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            t = dt.datetime.strptime(row["time"], "%Y-%m-%dT%H:%MZ").replace(tzinfo=dt.timezone.utc)
            obs[t] = (float(row["kp"]), row["source"])
    return obs


def load_forecasts(folder: pathlib.Path = FORECASTS) -> list:
    records, bad = [], []
    for path in sorted(folder.rglob("*0030three_day_forecast.txt")):
        try:
            parsed = parse_file(path)
            # W archiwum zdarza się plik z prognozą z innego dnia (np. 2022-05-23 zawierał wydanie z 22 maja).
            # Bez tego sprawdzenia ta sama prognoza liczyłaby się dwa razy.
            issued = f"{parsed[0].issue_time:%Y%m%d}"
            if issued != path.name[:8]:
                raise ForecastFormatError(f"w środku jest prognoza wydana {issued}")
            records.extend(true_forecasts(parsed))
        except ForecastFormatError as err:
            bad.append(f"{path.name}: {err}")
    for msg in bad:
        print("UWAGA, pominięto plik:", msg)
    return records


def build_pairs(forecasts: list, observed: dict) -> list:
    pairs = []
    for f in forecasts:
        if f.target_time not in observed:
            continue  # pomiaru jeszcze nie ma (przyszłość albo opóźnienie GFZ)
        kp_obs, source = observed[f.target_time]
        pairs.append({
            "issue_time": f.issue_time,
            "target_time": f.target_time,
            "lead_day": f.lead_day,
            "kp_forecast": f.kp,
            "kp_observed": kp_obs,
            "kp_source": source,
            "integer_format": f.integer_format,
        })
    return pairs


def write_pairs(pairs: list) -> None:
    with PAIRS.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["issue_time", "target_time", "lead_day", "kp_forecast", "kp_observed", "kp_source"])
        for p in pairs:
            w.writerow([p["issue_time"].strftime("%Y-%m-%dT%H:%MZ"), p["target_time"].strftime("%Y-%m-%dT%H:%MZ"),
                        p["lead_day"], f"{p['kp_forecast']:.2f}", f"{p['kp_observed']:.2f}", p["kp_source"]])


def contingency(fc: list, ob: list, threshold: float) -> dict:
    """Tablica zdarzeń: czy prognoza i pomiar przekroczyły próg."""
    t = threshold - EPS
    hits = sum(f >= t and o >= t for f, o in zip(fc, ob))
    false_alarms = sum(f >= t and o < t for f, o in zip(fc, ob))
    misses = sum(f < t and o >= t for f, o in zip(fc, ob))
    quiet = sum(f < t and o < t for f, o in zip(fc, ob))
    return {
        "hits": hits, "false_alarms": false_alarms, "misses": misses, "correct_quiet": quiet,
        "pod": hits / (hits + misses) if hits + misses else None,
        "far": false_alarms / (hits + false_alarms) if hits + false_alarms else None,
    }


def daily_max(pairs: list) -> tuple:
    """Najwyższy Kp w każdym dniu prognozy (osobno prognoza i pomiar) – „czy tego dnia była burza?”."""
    days = {}
    for p in pairs:
        key = (p["issue_time"], p["target_time"].date())
        f, o = days.get(key, (0.0, 0.0))
        days[key] = (max(f, p["kp_forecast"]), max(o, p["kp_observed"]))
    return [v[0] for v in days.values()], [v[1] for v in days.values()]


def metrics_for(pairs: list) -> dict:
    fc = [p["kp_forecast"] for p in pairs]
    ob = [p["kp_observed"] for p in pairs]
    err = [f - o for f, o in zip(fc, ob)]
    n = len(err)
    if n == 0:
        return {"n": 0}
    fd, od = daily_max(pairs)
    return {
        "n": n,
        "mae": sum(abs(e) for e in err) / n,
        "bias": sum(err) / n,
        "within_1": sum(abs(e) <= NEAR for e in err) / n,
        "over_by_more_than_1": sum(e > NEAR for e in err) / n,
        "under_by_more_than_1": sum(e < -NEAR for e in err) / n,
        "events_3h": {k: contingency(fc, ob, v["value"]) for k, v in THRESHOLDS.items()},
        "days": len(fd),
        "events_daily": {k: contingency(fd, od, v["value"]) for k, v in THRESHOLDS.items()},
    }


def pct(x) -> str:
    return "brak danych" if x is None else f"{100 * x:.0f}%"


def report(result: dict) -> None:
    print()
    print("=" * 66)
    print("  CZY KOSMOS DOTRZYMAŁ SŁOWA? – raport z weryfikacji prognoz NOAA")
    print("=" * 66)
    print(f"Prognozy wydane: {result['period']['first_issue']} – {result['period']['last_issue']}"
          f" (liczba wydań: {result['period']['forecasts']}, wydanie z 00:30 UT)")
    print(f"Pomiar: GFZ Potsdam; wartości wstępne (nowcast) w {result['nowcast_share']:.0%} par")
    for lead in ("1", "2", "3"):
        m = result["by_lead_day"][lead]
        if not m["n"]:
            continue
        print(f"\n--- Prognoza na dzień {lead} ({m['n']} przedziałów 3-godzinnych, {m['days']} dni) ---")
        print(f"  Średni błąd (MAE):          {m['mae']:.2f} Kp  – o tyle średnio myli się prognoza")
        direction = "przesadza" if m["bias"] > 0 else "nie doszacowuje"
        print(f"  Obciążenie (bias):          {m['bias']:+.2f} Kp  – średnio {direction}")
        print(f"  Trafienie ±1 Kp:            {pct(m['within_1'])}")
        print(f"  Za wysoko o ponad 1 Kp:     {pct(m['over_by_more_than_1'])}")
        print(f"  Za nisko o ponad 1 Kp:      {pct(m['under_by_more_than_1'])}")
        for key, meta in THRESHOLDS.items():
            e = m["events_daily"][key]
            print(f"  Dni z progiem: {meta['label']}")
            print(f"     trafione {e['hits']}, fałszywe alarmy {e['false_alarms']}, przegapione {e['misses']},"
                  f" spokój zgodny z prognozą {e['correct_quiet']}  |  POD {pct(e['pod'])}, FAR {pct(e['far'])}")
    print("\nPOD = jaką część prawdziwych burz prognoza zapowiedziała;"
          " FAR = jaka część zapowiedzianych burz nie nastąpiła.")
    print("Próg zorzy w Polsce to przybliżenie: Kp jest wskaźnikiem globalnym.")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    observed = load_observed()
    forecasts = load_forecasts()
    if not forecasts:
        print("Brak prognoz – najpierw uruchom scripts/fetch_forecasts.py")
        return 1
    pairs = build_pairs(forecasts, observed)
    write_pairs(pairs)

    issues = sorted({p["issue_time"] for p in pairs})
    result = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "period": {
            "first_issue": issues[0].strftime("%Y-%m-%d"),
            "last_issue": issues[-1].strftime("%Y-%m-%d"),
            "forecasts": len(issues),
            "last_observed": max(p["target_time"] for p in pairs).strftime("%Y-%m-%dT%H:%MZ"),
        },
        "nowcast_share": sum(p["kp_source"] == "nowcast" for p in pairs) / len(pairs),
        "thresholds": THRESHOLDS,
        "by_lead_day": {str(d): metrics_for([p for p in pairs if p["lead_day"] == d]) for d in (1, 2, 3)},
    }
    METRICS.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Zapisano {len(pairs)} par do {PAIRS.relative_to(ROOT)} i metryki do {METRICS.relative_to(ROOT)}")
    report(result)
    return 0


if __name__ == "__main__":
    sys.exit(main())

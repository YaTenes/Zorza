"""Przygotowuje mały plik JSON dla strony: site/data/summary.json.

Wejście (wyniki verify.py):
- data/processed/forecast_vs_observed.csv
- data/processed/metrics.json
- data/raw/noaa_3day/missing.txt (dni, których brakuje w archiwum NOAA)

Żeby plik był mały, wartości Kp zapisujemy jako liczby całkowite w „trzecich częściach”:
Kp 4.67 → 14, Kp 5.00 → 15 (strona dzieli je przez 3). Kolejne pozycje list to
kolejne przedziały 3-godzinne, licząc od pola "start".

Użycie:
    python scripts/build_site_data.py
"""

import csv
import datetime as dt
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAIRS = ROOT / "data" / "processed" / "forecast_vs_observed.csv"
METRICS = ROOT / "data" / "processed" / "metrics.json"
MISSING = ROOT / "data" / "raw" / "noaa_3day" / "missing.txt"
OBSERVED = ROOT / "data" / "processed" / "kp_observed.csv"
YEARLY = ROOT / "data" / "processed" / "kp_yearly.csv"
OUT = ROOT / "site" / "data" / "summary.json"
STEP = dt.timedelta(hours=3)


def parse_time(text: str) -> dt.datetime:
    return dt.datetime.strptime(text, "%Y-%m-%dT%H:%MZ").replace(tzinfo=dt.timezone.utc)


def thirds(kp: float) -> int:
    return round(kp * 3)


def rounded(obj, digits=6):
    """Zaokrągla wszystkie liczby zmiennoprzecinkowe – mniejszy plik, czytelniejsze liczby.
    Sześć miejsc, bo strona zaokrągla jeszcze raz: 0,2946 skrócone do 0,295 pokazałoby się jako 30% zamiast 29%."""
    if isinstance(obj, float):
        return round(obj, digits)
    if isinstance(obj, dict):
        return {k: rounded(v, digits) for k, v in obj.items()}
    if isinstance(obj, list):
        return [rounded(v, digits) for v in obj]
    return obj


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    if not PAIRS.exists() or not METRICS.exists():
        print("Brak wyników – najpierw uruchom scripts/verify.py")
        return 1

    obs, source, fc = {}, {}, {1: {}, 2: {}, 3: {}}
    with PAIRS.open(encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            t = parse_time(row["target_time"])
            obs[t] = thirds(float(row["kp_observed"]))
            source[t] = row["kp_source"]
            fc[int(row["lead_day"])][t] = thirds(float(row["kp_forecast"]))

    start, end = min(obs), max(obs)
    times = []
    t = start
    while t <= end:
        times.append(t)
        t += STEP

    nowcast = [i for i, t in enumerate(times) if source.get(t) == "nowcast"]
    metrics = json.loads(METRICS.read_text(encoding="utf-8"))

    first_day = dt.date.fromisoformat(metrics["period"]["first_issue"])
    last_day = dt.date.fromisoformat(metrics["period"]["last_issue"])
    missing = []
    if MISSING.exists():
        for name in MISSING.read_text(encoding="utf-8").split():
            d = dt.datetime.strptime(name[:8], "%Y%m%d").date()
            if first_day <= d <= last_day:
                missing.append(d.isoformat())

    # Najnowsza pobrana prognoza (wydanie 00:30 UT), także taka, której jeszcze nie da się
    # sprawdzić. Strona porównuje ją z datą przeliczenia i ostrzega, gdy NOAA dawno nic nie wydała.
    issues = sorted(p.name[:8] for p in MISSING.parent.glob("*/????????0030three_day_forecast.txt"))
    latest_forecast = (dt.datetime.strptime(issues[-1], "%Y%m%d").date().isoformat()
                       if issues else None)

    # Najnowszy pomiar GFZ w ogóle (nie tylko ten, do którego mamy prognozę)
    # oraz osiem ostatnich przedziałów (24 godziny) dla sekcji „Teraz”
    with OBSERVED.open(encoding="utf-8") as fh:
        recent_rows = list(csv.DictReader(fh))[-8:]
    last_obs = recent_rows[-1]
    recent = [{"t": r["time"], "k": thirds(float(r["kp"])), "s": r["source"]} for r in recent_rows]

    # Paski Słońca: [rok, średni Kp, dni z burzą, dni z Kp ≥ 6-, czy rok niepełny lub z pomiarami wstępnymi]
    yearly = []
    if YEARLY.exists():
        with YEARLY.open(encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                incomplete = int(r["nowcast_intervals"]) > 0 or int(r["intervals"]) < 2920
                yearly.append([int(r["year"]), round(float(r["kp_mean"]), 2),
                               int(r["storm_days"]), int(r["aurora_pl_days"]), int(incomplete)])

    data = {
        "generated_at": metrics["generated_at"],
        "period": metrics["period"],
        "last_measurement": {"time": last_obs["time"], "source": last_obs["source"]},
        "recent_observed": recent,
        "missing_forecast_days": sorted(missing),
        "latest_forecast_issue": latest_forecast,
        "nowcast_share": metrics["nowcast_share"],
        "thresholds": metrics["thresholds"],
        "metrics": metrics["by_lead_day"],
        "series": {
            "start": start.strftime("%Y-%m-%dT%H:%MZ"),
            "step_hours": 3,
            "unit": "Kp × 3 (np. 14 = 4.67)",
            "observed": [obs.get(t) for t in times],
            "nowcast_from": nowcast[0] if nowcast else None,
            "forecast": {str(d): [fc[d].get(t) for t in times] for d in (1, 2, 3)},
        },
        "yearly": yearly,
        "sources": {
            "forecast": "NOAA Space Weather Prediction Center, „3-Day Forecast” (domena publiczna)",
            "observed": "GFZ Helmholtz Centre for Geosciences, indeks Kp, CC BY 4.0, https://doi.org/10.5880/Kp.0001",
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(rounded(data), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Zapisano {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1024:.1f} KB, {len(times)} przedziałów)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

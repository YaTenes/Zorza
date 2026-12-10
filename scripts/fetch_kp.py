"""Pobiera zmierzony indeks Kp z GFZ Potsdam i zapisuje go jako liczby.

Źródło: https://www-app3.gfz-potsdam.de/kp_index/Kp_ap_since_1932.txt
(jeden plik: Kp co 3 godziny od 1932 r., licencja CC BY 4.0).
Plik NIE zawiera liczby plam słonecznych (SN), której licencja nie pozwala na nasze użycie.

Każdy wiersz ma znacznik D: 1 = wartość definitywna, 0 = wstępna (nowcast).

Wyniki:
- data/raw/gfz/Kp_ap_since_1932.txt        – surowy plik (pamięć podręczna)
- data/processed/kp_observed.csv           – Kp co 3 h od 2022 r. (do weryfikacji prognoz)
- data/processed/kp_yearly.csv             – średni Kp, dni z burzą i dni z Kp ≥ 6- w każdym roku od 1932 („Paski Słońca”)

Użycie:
    python scripts/fetch_kp.py            # pobiera i przelicza
    python scripts/fetch_kp.py --offline  # tylko przelicza z pliku, który już mamy
"""

import argparse
import csv
import datetime as dt
import pathlib
import sys
import urllib.request
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = "https://www-app3.gfz-potsdam.de/kp_index/Kp_ap_since_1932.txt"
RAW = ROOT / "data" / "raw" / "gfz" / "Kp_ap_since_1932.txt"
OUT_3H = ROOT / "data" / "processed" / "kp_observed.csv"
OUT_YEARLY = ROOT / "data" / "processed" / "kp_yearly.csv"
STORM_KP = 4.67      # Kp ≥ 5- (G1) – ten sam próg co w verify.py
AURORA_PL_KP = 5.67  # Kp ≥ 6- – próg zorzy w Polsce (przybliżenie), jak w verify.py
EPS = 0.005
FIRST_YEAR_3H = 2022  # od tego roku są prognozy NOAA w archiwum
USER_AGENT = "kp-forecast-verification/0.1 (python urllib)"

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from parse_forecast import round_to_third  # noqa: E402


def download() -> None:
    """Pobiera plik do pliku tymczasowego i podmienia stary dopiero, gdy nowy wygląda poprawnie."""
    req = urllib.request.Request(URL, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as resp:
        content = resp.read()
    text = content.decode("ascii", errors="replace")
    rows = [line for line in text.splitlines() if line and not line.startswith("#")]
    if len(rows) < 270_000 or not rows[0].startswith("1932 01 01"):
        raise RuntimeError(f"Plik z GFZ wygląda podejrzanie ({len(rows)} wierszy) – zostawiam poprzednią wersję.")
    RAW.parent.mkdir(parents=True, exist_ok=True)
    tmp = RAW.with_suffix(".tmp")
    tmp.write_bytes(content)
    tmp.replace(RAW)


def read_rows():
    """Zwraca (czas_początku_przedziału_UTC, Kp, 'definitive'|'nowcast') dla każdego wiersza."""
    with RAW.open(encoding="ascii", errors="replace") as fh:
        for line in fh:
            if line.startswith("#") or not line.strip():
                continue
            p = line.split()
            # YYYY MM DD hh.h hh._m days days_m Kp ap D
            kp = float(p[7])
            if kp < 0:  # -1.000 = brak danych
                continue
            start = dt.datetime(int(p[0]), int(p[1]), int(p[2]), int(float(p[3])), tzinfo=dt.timezone.utc)
            yield start, round_to_third(kp), ("definitive" if p[9] == "1" else "nowcast")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="nie pobieraj, przelicz tylko istniejący plik")
    args = ap.parse_args()

    if not args.offline:
        download()
    if not RAW.exists():
        print("Brak pliku z GFZ – uruchom bez --offline.")
        return 1

    yearly = defaultdict(lambda: [0.0, 0, 0])  # suma, liczba, ile wstępnych
    daily_max = {}                             # data → najwyższy Kp tego dnia
    OUT_3H.parent.mkdir(parents=True, exist_ok=True)
    n3h = 0
    last = None
    with OUT_3H.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["time", "kp", "source"])
        for start, kp, source in read_rows():
            y = yearly[start.year]
            y[0] += kp
            y[1] += 1
            y[2] += source == "nowcast"
            day = start.date()
            daily_max[day] = max(daily_max.get(day, 0.0), kp)
            if start.year >= FIRST_YEAR_3H:
                w.writerow([start.strftime("%Y-%m-%dT%H:%MZ"), f"{kp:.2f}", source])
                n3h += 1
            last = (start, source)

    # Dni z burzą (najwyższy Kp dnia ≥ 5-) i dni powyżej progu zorzy w Polsce (≥ 6-, przybliżenie)
    storm_days, aurora_days = defaultdict(int), defaultdict(int)
    for day, mx in daily_max.items():
        storm_days[day.year] += mx >= STORM_KP - EPS
        aurora_days[day.year] += mx >= AURORA_PL_KP - EPS

    with OUT_YEARLY.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["year", "kp_mean", "intervals", "nowcast_intervals", "storm_days", "aurora_pl_days"])
        for year in sorted(yearly):
            s, n, pre = yearly[year]
            w.writerow([year, f"{s / n:.3f}", n, pre, storm_days[year], aurora_days[year]])

    print(f"Zapisano {n3h} przedziałów od {FIRST_YEAR_3H} r. do {OUT_3H.relative_to(ROOT)}")
    print(f"Ostatni pomiar: {last[0]:%Y-%m-%d %H} UT ({last[1]})")
    print(f"Średnie roczne {min(yearly)}–{max(yearly)} w {OUT_YEARLY.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

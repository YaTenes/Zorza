"""Pobiera prognozy NOAA "3-Day Forecast" (wydanie z 00:30 UT) z archiwum NCEI.

Użycie (z głównego folderu projektu):
    python scripts/fetch_forecasts.py --days 90
    python scripts/fetch_forecasts.py --start 2025-01-01 --end 2025-12-31

Zasady:
- Pliki trafiają do data/raw/noaa_3day/RRRR/ (to pamięć podręczna, nie idzie do gita).
- Plik, który już mamy, nie jest pobierany drugi raz.
- Serwer archiwum prosi (robots.txt, "Crawl-delay: 60") o minutę przerwy
  między zapytaniami, więc skrypt czeka 60 s między kolejnymi pobraniami.
- Brakujące dni (archiwum NOAA ma luki) zapisujemy w missing.txt, żeby nie
  pytać o nie przy każdym uruchomieniu.
"""

import argparse
import datetime as dt
import pathlib
import sys
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "raw" / "noaa_3day"
MISSING = CACHE / "missing.txt"
ARCHIVE = "https://www.ngdc.noaa.gov/stp/space-weather/swpc-products/daily_reports/3day_forecast/"
# Bieżąca prognoza prosto z SWPC – archiwum dostaje ją z ok. jednodniowym opóźnieniem.
CURRENT = "https://services.swpc.noaa.gov/text/3-day-forecast.txt"
CRAWL_DELAY = 60  # sekund, zgodnie z robots.txt serwera www.ngdc.noaa.gov
USER_AGENT = "kp-forecast-verification/0.1 (python urllib)"


def file_name(day: dt.date) -> str:
    return f"{day:%Y%m%d}0030three_day_forecast.txt"


def local_path(day: dt.date) -> pathlib.Path:
    return CACHE / f"{day:%Y}" / file_name(day)


def remote_url(day: dt.date) -> str:
    return f"{ARCHIVE}{day:%Y}/{day:%m}/{file_name(day)}"


def load_missing() -> set:
    if not MISSING.exists():
        return set()
    return {line.strip() for line in MISSING.read_text(encoding="utf-8").splitlines() if line.strip()}


def download(url: str) -> bytes | None:
    """Zwraca treść pliku albo None, gdy serwer odpowie 404 (brak pliku)."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.read()
    except urllib.error.HTTPError as err:
        if err.code == 404:
            return None
        raise


def fetch_current() -> None:
    """Zapisuje bieżącą prognozę SWPC, jeśli to wydanie z 00:30 UT, którego jeszcze nie mamy."""
    from parse_forecast import ForecastFormatError, parse  # import lokalny: ten sam folder scripts/

    try:
        text = download(CURRENT).decode("utf-8", errors="replace")
        records = parse(text)
    except (urllib.error.URLError, TimeoutError, ForecastFormatError, AttributeError) as err:
        print(f"Bieżąca prognoza SWPC: nie udało się pobrać lub odczytać ({err})", flush=True)
        return
    issue = records[0].issue_time
    if (issue.hour, issue.minute) != (0, 30):
        print(f"Bieżąca prognoza SWPC jest z {issue:%Y-%m-%d %H:%M} UT – to nie wydanie 00:30, pomijam.", flush=True)
        return
    path = local_path(issue.date())
    if path.exists():
        print(f"Bieżąca prognoza SWPC ({issue:%Y-%m-%d} 00:30) – już ją mamy.", flush=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    print(f"Bieżąca prognoza SWPC ({issue:%Y-%m-%d} 00:30) – zapisana.", flush=True)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # polskie znaki i „–” w konsoli Windows
    parser = argparse.ArgumentParser(description="Pobiera prognozy NOAA z archiwum NCEI.")
    parser.add_argument("--days", type=int, help="ile ostatnich dni pobrać (licząc od wczoraj)")
    parser.add_argument("--start", type=dt.date.fromisoformat, help="pierwszy dzień, RRRR-MM-DD")
    parser.add_argument("--end", type=dt.date.fromisoformat, help="ostatni dzień, RRRR-MM-DD")
    parser.add_argument("--current", action="store_true",
                        help="najpierw pobierz bieżącą prognozę z SWPC (wydanie 00:30 z dzisiaj)")
    args = parser.parse_args()

    if args.current:
        fetch_current()

    today = dt.datetime.now(dt.timezone.utc).date()
    end = args.end or today
    if args.start:
        start = args.start
    elif args.days:
        start = end - dt.timedelta(days=args.days - 1)
    else:
        parser.error("podaj --days albo --start")

    missing = load_missing()
    days = [start + dt.timedelta(days=i) for i in range((end - start).days + 1)]
    todo = [d for d in days if not local_path(d).exists() and file_name(d) not in missing]
    print(f"Zakres {start} – {end}: {len(days)} dni, do pobrania {len(todo)} "
          f"(ok. {len(todo)} min z powodu przerw).", flush=True)

    got = lost = 0
    for i, day in enumerate(todo):
        if i:
            time.sleep(CRAWL_DELAY)
        try:
            content = download(remote_url(day))
        except (urllib.error.URLError, TimeoutError) as err:
            print(f"{day}  BŁĄD SIECI: {err} – spróbuję przy następnym uruchomieniu", flush=True)
            continue
        if content is None:
            # Dzisiejszego / wczorajszego pliku może jeszcze nie być w archiwum – tych nie zapamiętujemy jako brak.
            if (today - day).days > 3:
                with MISSING.open("a", encoding="utf-8") as fh:
                    fh.write(file_name(day) + "\n")
            print(f"{day}  brak w archiwum", flush=True)
            lost += 1
            continue
        path = local_path(day)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        print(f"{day}  OK ({len(content)} B)", flush=True)
        got += 1

    print(f"Gotowe: pobrano {got}, brak w archiwum {lost}.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

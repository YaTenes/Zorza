"""Zamienia tekst prognozy NOAA "3-Day Forecast" na listę rekordów.

Z całego pliku interesuje nas tylko tabela "NOAA Kp index breakdown":

                 May 10       May 11       May 12
    00-03UT       3.33         5.33 (G1)    4.67 (G1)
    03-06UT       3.67         7.00 (G3)    5.67 (G2)
    ...

Znane odmiany formatu (sprawdzone na prawdziwych plikach, Etap 1):
- 2022: wartości całkowite ("3"), nagłówek "Issued:" bez dwukropka na początku,
- od 2024 (lub wcześniej): wartości w trzecich częściach ("3.67"), nagłówek ":Issued:",
- dopiski skali burz NOAA, np. "5.33 (G1)".

Uruchomienie jako skrypt wypisuje rekordy z podanego pliku:
    python scripts/parse_forecast.py data/raw/samples/202405100030three_day_forecast.txt
"""

import datetime as dt
import re
import sys
from dataclasses import dataclass

MONTHS = {m: i for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], start=1)}

RE_ISSUED = re.compile(r"^:?Issued:\s*(\d{4}) (\w{3}) (\d{1,2}) (\d{2})(\d{2}) UTC", re.M)
RE_TABLE_TITLE = re.compile(r"^NOAA Kp index breakdown\b.*$", re.M)
RE_COLUMNS = re.compile(r"^\s+([A-Z][a-z]{2}) (\d{2})\s+([A-Z][a-z]{2}) (\d{2})\s+([A-Z][a-z]{2}) (\d{2})\s*$")
RE_ROW = re.compile(r"^(\d{2})-(\d{2})UT\s+(.*)$")
RE_VALUE = re.compile(r"(\d+(?:\.\d+)?)(?:\s*\((G\d)\))?")


class ForecastFormatError(ValueError):
    """Plik nie wygląda tak, jak się spodziewamy – lepiej przerwać niż zgadywać."""


@dataclass(frozen=True)
class KpForecast:
    issue_time: dt.datetime   # kiedy NOAA wydała prognozę (UTC)
    target_time: dt.datetime  # początek 3-godzinnego przedziału, którego dotyczy (UTC)
    lead_day: int             # 1, 2 lub 3 – która kolumna tabeli (dzień wydania = 1)
    kp: float                 # prognozowany Kp
    noaa_scale: str | None    # dopisek NOAA, np. "G1", albo None
    integer_format: bool      # True, gdy NOAA podała liczbę całkowitą (stary format)


def round_to_third(value: float) -> float:
    """Sprowadza Kp do skali co 1/3 (np. 4.667 -> 4.67, 5.333 -> 5.33)."""
    return round(round(value * 3) / 3, 2)


def _column_dates(issue: dt.datetime, parts: tuple) -> list:
    """Daty kolumn. Rok bierzemy z daty wydania; obsługujemy przełom roku (Dec 31 / Jan 01)."""
    dates = []
    for mon, day in zip(parts[0::2], parts[1::2]):
        if mon not in MONTHS:
            raise ForecastFormatError(f"nieznany miesiąc w nagłówku tabeli: {mon}")
        candidates = [dt.date(issue.year + k, MONTHS[mon], int(day)) for k in (-1, 0, 1)]
        best = min(candidates, key=lambda d: abs((d - issue.date()).days))
        if abs((best - issue.date()).days) > 3:
            raise ForecastFormatError(f"data kolumny {mon} {day} nie pasuje do daty wydania {issue:%Y-%m-%d}")
        dates.append(best)
    return dates


def parse(text: str) -> list:
    """Zwraca listę KpForecast (24 rekordy: 8 przedziałów × 3 dni)."""
    m = RE_ISSUED.search(text)
    if not m:
        raise ForecastFormatError("brak linii 'Issued:'")
    year, mon, day, hh, mm = m.groups()
    if mon not in MONTHS:
        raise ForecastFormatError(f"nieznany miesiąc w dacie wydania: {mon}")
    issue = dt.datetime(int(year), MONTHS[mon], int(day), int(hh), int(mm), tzinfo=dt.timezone.utc)

    title = RE_TABLE_TITLE.search(text)
    if not title:
        raise ForecastFormatError("brak tabeli 'NOAA Kp index breakdown'")
    lines = text[title.end():].splitlines()

    dates = None
    records = []
    for line in lines:
        if dates is None:
            cols = RE_COLUMNS.match(line)
            if cols:
                dates = _column_dates(issue, cols.groups())
            elif line.strip():
                raise ForecastFormatError(f"nieoczekiwana linia przed nagłówkiem kolumn: {line!r}")
            continue
        row = RE_ROW.match(line.strip())
        if not row:
            if records:
                break  # koniec tabeli
            continue
        start_hour = int(row.group(1))
        values = RE_VALUE.findall(row.group(3))
        if len(values) != 3:
            raise ForecastFormatError(f"w wierszu {line.strip()!r} jest {len(values)} wartości zamiast 3")
        for lead, (date, (raw, scale)) in enumerate(zip(dates, values), start=1):
            records.append(KpForecast(
                issue_time=issue,
                target_time=dt.datetime(date.year, date.month, date.day, start_hour, tzinfo=dt.timezone.utc),
                lead_day=lead,
                kp=float(raw),
                noaa_scale=scale or None,
                integer_format="." not in raw,
            ))

    if len(records) != 24:
        raise ForecastFormatError(f"tabela ma {len(records)} wartości zamiast 24")
    hours = sorted({r.target_time.hour for r in records})
    if hours != [0, 3, 6, 9, 12, 15, 18, 21]:
        raise ForecastFormatError(f"nieoczekiwane przedziały godzinowe: {hours}")
    return sorted(records, key=lambda r: r.target_time)


def true_forecasts(records: list) -> list:
    """Zostawia tylko przedziały, które zaczynają się PO wydaniu prognozy.

    W tabeli NOAA przedziały z przeszłości (np. 00–12 UT w wydaniu z 12:30)
    są już wypełnione wartościami zaobserwowanymi, a nie prognozą. Liczenie ich
    sztucznie poprawiałoby wynik NOAA, więc je pomijamy.
    """
    return [r for r in records if r.target_time >= r.issue_time]


def parse_file(path) -> list:
    with open(path, encoding="utf-8", errors="replace") as fh:
        return parse(fh.read())


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for p in sys.argv[1:]:
        recs = parse_file(p)
        kept = true_forecasts(recs)
        print(f"{p}: {len(recs)} wartości, prawdziwych prognoz: {len(kept)}")
        for r in kept:
            print(f"  {r.target_time:%Y-%m-%d %H}UT  dzień {r.lead_day}  Kp {r.kp:<5} {r.noaa_scale or ''}")

"""Testy parsera prognoz NOAA na prawdziwych plikach z archiwum.

Uruchomienie (z głównego folderu projektu):
    python -m unittest discover -s tests -v
"""

import datetime as dt
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from parse_forecast import ForecastFormatError, parse, parse_file, round_to_third, true_forecasts  # noqa: E402

FIX = ROOT / "tests" / "fixtures"
UTC = dt.timezone.utc


def at(records, y, m, d, h):
    target = dt.datetime(y, m, d, h, tzinfo=UTC)
    return next(r for r in records if r.target_time == target)


class Format2022(unittest.TestCase):
    """Stary format: liczby całkowite, nagłówek bez dwukropka."""

    def setUp(self):
        self.recs = parse_file(FIX / "202203250030three_day_forecast.txt")

    def test_issue_time(self):
        self.assertEqual(self.recs[0].issue_time, dt.datetime(2022, 3, 25, 0, 30, tzinfo=UTC))

    def test_values(self):
        self.assertEqual(len(self.recs), 24)
        self.assertEqual(at(self.recs, 2022, 3, 25, 0).kp, 3.0)
        self.assertEqual(at(self.recs, 2022, 3, 26, 6).kp, 3.0)
        self.assertEqual(at(self.recs, 2022, 3, 27, 21).kp, 3.0)
        self.assertTrue(all(r.integer_format for r in self.recs))

    def test_lead_days(self):
        self.assertEqual(at(self.recs, 2022, 3, 25, 3).lead_day, 1)
        self.assertEqual(at(self.recs, 2022, 3, 27, 3).lead_day, 3)


class Format2024WithStormLabels(unittest.TestCase):
    """Wielka burza z maja 2024: wartości ułamkowe i dopiski (G1)…(G4)."""

    def setUp(self):
        self.recs = parse_file(FIX / "202405100030three_day_forecast.txt")

    def test_labels(self):
        r = at(self.recs, 2024, 5, 11, 6)
        self.assertEqual((r.kp, r.noaa_scale, r.lead_day), (8.33, "G4", 2))
        self.assertEqual(at(self.recs, 2024, 5, 10, 21).noaa_scale, "G1")
        self.assertIsNone(at(self.recs, 2024, 5, 10, 18).noaa_scale)
        self.assertFalse(any(r.integer_format for r in self.recs))

    def test_drops_interval_that_already_started(self):
        kept = true_forecasts(self.recs)
        self.assertEqual(len(kept), 23)  # 00-03 UT dnia wydania już trwa o 00:30
        self.assertNotIn(dt.datetime(2024, 5, 10, 0, tzinfo=UTC), [r.target_time for r in kept])


class Issue1230ContainsObservations(unittest.TestCase):
    """W wydaniu z 12:30 poranne przedziały to już obserwacje – muszą wypaść."""

    def test_only_future_intervals_kept(self):
        recs = parse_file(FIX / "202611071230three_day_forecast.txt")
        kept = true_forecasts(recs)
        self.assertEqual(len(kept), 19)  # dzień 1: tylko 15, 18, 21 UT + 2 × 8
        self.assertEqual(min(r.target_time for r in kept), dt.datetime(2026, 11, 7, 15, tzinfo=UTC))


class EdgeCases(unittest.TestCase):
    TEMPLATE = """:Product: 3-Day Forecast
:Issued: {issued}
NOAA Kp index breakdown {title}

             {c1}       {c2}       {c3}
00-03UT       1.00         2.00         3.00
03-06UT       1.33         2.33         3.33
06-09UT       1.67         2.67         3.67
09-12UT       1.00         2.00         3.00
12-15UT       1.00         2.00         3.00
15-18UT       1.00         2.00         3.00
18-21UT       1.00         2.00         3.00
21-00UT       1.00         2.00         5.00 (G1)

Rationale: test
"""

    def make(self, **kw):
        return self.TEMPLATE.format(**kw)

    def test_year_boundary(self):
        recs = parse(self.make(issued="2026 Dec 31 0030 UTC", title="Dec 31-Jan 02 2027",
                               c1="Dec 31", c2="Jan 01", c3="Jan 02"))
        self.assertEqual(at(recs, 2027, 1, 2, 21).kp, 5.0)
        self.assertEqual(at(recs, 2027, 1, 1, 0).lead_day, 2)

    def test_missing_value_raises(self):
        text = self.make(issued="2026 Nov 07 0030 UTC", title="Nov 07-Nov 09 2026",
                         c1="Nov 07", c2="Nov 08", c3="Nov 09").replace("2.33         3.33", "3.33")
        with self.assertRaises(ForecastFormatError):
            parse(text)

    def test_no_table_raises(self):
        with self.assertRaises(ForecastFormatError):
            parse(":Issued: 2026 Nov 07 0030 UTC\nnothing here\n")


class Rounding(unittest.TestCase):
    def test_gfz_values_match_noaa_scale(self):
        self.assertEqual(round_to_third(4.667), 4.67)
        self.assertEqual(round_to_third(5.333), 5.33)
        self.assertEqual(round_to_third(0.333), 0.33)
        self.assertEqual(round_to_third(3), 3.0)


if __name__ == "__main__":
    unittest.main()

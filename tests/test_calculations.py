"""Testy obliczeń na małych przykładach policzonych ręcznie.

Uruchomienie (z głównego folderu projektu):
    python -m unittest discover -s tests -v
"""

import datetime as dt
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import build_site_data  # noqa: E402
import fetch_kp  # noqa: E402
import verify  # noqa: E402
from parse_forecast import parse_file, true_forecasts  # noqa: E402

FIX = ROOT / "tests" / "fixtures"
UTC = dt.timezone.utc
STORM = verify.THRESHOLDS["storm"]["value"]
AURORA = verify.THRESHOLDS["aurora_pl"]["value"]


def pair(day, hour, forecast, observed):
    """Para prognoza–pomiar na dzień 1: prognoza wydana tego samego dnia o 00:30 UT."""
    return {
        "issue_time": dt.datetime(2026, 11, day, 0, 30, tzinfo=UTC),
        "target_time": dt.datetime(2026, 11, day, hour, tzinfo=UTC),
        "kp_forecast": forecast,
        "kp_observed": observed,
    }


class BasicMetrics(unittest.TestCase):
    """Cztery przedziały, błędy: +2,00, 0,00, −2,67, +1,00."""

    def setUp(self):
        self.m = verify.metrics_for([
            pair(7, 3, 5.00, 3.00),
            pair(7, 6, 3.67, 3.67),
            pair(8, 3, 2.00, 4.67),
            pair(8, 6, 3.00, 2.00),
        ])

    def test_counts(self):
        self.assertEqual((self.m["n"], self.m["days"]), (4, 2))

    def test_mae(self):
        self.assertAlmostEqual(self.m["mae"], 1.4175)  # (2 + 0 + 2,67 + 1) / 4

    def test_bias_is_forecast_minus_observed(self):
        self.assertAlmostEqual(self.m["bias"], 0.0825)  # (2 + 0 − 2,67 + 1) / 4

    def test_shares(self):
        self.assertEqual(self.m["within_1"], 0.50)
        self.assertEqual(self.m["over_by_more_than_1"], 0.25)
        self.assertEqual(self.m["under_by_more_than_1"], 0.25)

    def test_no_data(self):
        self.assertEqual(verify.metrics_for([]), {"n": 0})


class WithinOneKp(unittest.TestCase):
    """Błąd równy dokładnie 1 Kp to jeszcze trafienie, a 1⅓ Kp już nie."""

    def share(self, forecast, observed):
        return verify.metrics_for([pair(7, 3, forecast, observed)])["within_1"]

    def test_exactly_one_is_a_hit(self):
        for low in range(0, 25):  # wszystkie poziomy Kp od 0 do 8, co 1/3
            a, b = round(low / 3, 2), round(low / 3 + 1, 2)
            with self.subTest(a=a, b=b):
                self.assertEqual(self.share(a, b), 1.0)
                self.assertEqual(self.share(b, a), 1.0)

    def test_one_and_a_third_is_not(self):
        for low in range(0, 24):
            a, b = round(low / 3, 2), round((low + 4) / 3, 2)
            with self.subTest(a=a, b=b):
                self.assertEqual(self.share(a, b), 0.0)
                self.assertEqual(self.share(b, a), 0.0)


class Contingency(unittest.TestCase):
    def test_table_pod_and_far(self):
        # 3 trafione, 1 fałszywy alarm, 2 przegapione, 4 spokojne
        forecast = [5, 6, 7, 5, 2, 3, 1, 2, 3, 4]
        observed = [5, 5, 8, 4, 5, 6, 1, 2, 3, 4]
        t = verify.contingency(forecast, observed, STORM)
        self.assertEqual((t["hits"], t["false_alarms"], t["misses"], t["correct_quiet"]), (3, 1, 2, 4))
        self.assertAlmostEqual(t["pod"], 0.60)  # 3 z 5 prawdziwych burz
        self.assertAlmostEqual(t["far"], 0.25)  # 1 z 4 zapowiedzianych

    def test_storm_threshold_includes_5_minus(self):
        self.assertEqual(verify.contingency([4.67], [4.67], STORM)["hits"], 1)
        self.assertEqual(verify.contingency([4.33], [4.33], STORM)["correct_quiet"], 1)

    def test_aurora_threshold_includes_6_minus(self):
        self.assertEqual(verify.contingency([5.67], [5.67], AURORA)["hits"], 1)
        self.assertEqual(verify.contingency([5.33], [5.33], AURORA)["correct_quiet"], 1)

    def test_no_storms_gives_no_percentage(self):
        t = verify.contingency([2, 3], [3, 2], STORM)
        self.assertIsNone(t["pod"])  # „brak danych”, a nie 0%
        self.assertIsNone(t["far"])


class DailyEvents(unittest.TestCase):
    def test_storm_at_another_hour_counts_as_daily_hit(self):
        m = verify.metrics_for([pair(7, 3, 5.33, 3.67), pair(7, 18, 3.67, 5.33)])
        by_interval, by_day = m["events_3h"]["storm"], m["events_daily"]["storm"]
        self.assertEqual((by_interval["hits"], by_interval["false_alarms"], by_interval["misses"]), (0, 1, 1))
        self.assertEqual((by_day["hits"], by_day["false_alarms"], by_day["misses"]), (1, 0, 0))

    def test_storm_on_another_day_is_not_a_hit(self):
        m = verify.metrics_for([pair(7, 3, 5.33, 3.67), pair(8, 3, 3.67, 5.33)])
        t = m["events_daily"]["storm"]
        self.assertEqual((t["hits"], t["false_alarms"], t["misses"]), (0, 1, 1))


class BuildPairs(unittest.TestCase):
    """Prawdziwa prognoza z 10 maja 2024 + dwa wymyślone pomiary."""

    def test_matches_same_interval_and_skips_unmeasured(self):
        forecasts = true_forecasts(parse_file(FIX / "202405100030three_day_forecast.txt"))
        observed = {
            dt.datetime(2024, 5, 10, 0, tzinfo=UTC): (2.0, "definitive"),  # trwał już w chwili wydania
            dt.datetime(2024, 5, 11, 6, tzinfo=UTC): (8.67, "nowcast"),
        }
        pairs = verify.build_pairs(forecasts, observed)
        self.assertEqual(len(pairs), 1)
        p = pairs[0]
        self.assertEqual(p["target_time"], dt.datetime(2024, 5, 11, 6, tzinfo=UTC))
        self.assertEqual((p["lead_day"], p["kp_forecast"], p["kp_observed"], p["kp_source"]),
                         (2, 8.33, 8.67, "nowcast"))


class LoadForecasts(unittest.TestCase):
    """Archiwum NOAA raz podało pod datą 2022-05-23 prognozę z dnia poprzedniego."""

    def test_file_with_another_days_forecast_is_skipped(self):
        content = (FIX / "202405100030three_day_forecast.txt").read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            folder = pathlib.Path(tmp)
            (folder / "202405100030three_day_forecast.txt").write_bytes(content)
            (folder / "202405110030three_day_forecast.txt").write_bytes(content)  # ta sama treść pod złą datą
            with mock.patch("builtins.print"):  # bez ostrzeżenia w wynikach testów
                records = verify.load_forecasts(folder)
        self.assertEqual(len(records), 23)


class GfzFile(unittest.TestCase):
    def test_reads_values_source_and_skips_gaps(self):
        # Wiersze w układzie GFZ: YYYY MM DD hh.h hh._m days days_m Kp ap D
        text = ("# komentarz\n"
                "2026 11 07 00.0 01.50 34643.00000 34643.06250  4.667   39 1\n"
                "2026 11 07 03.0 04.50 34643.12500 34643.18750 -1.000   -1 0\n"
                "2026 11 07 21.0 22.50 34643.87500 34643.93750  5.333   56 0\n")
        with tempfile.TemporaryDirectory() as tmp:
            raw = pathlib.Path(tmp) / "kp.txt"
            raw.write_text(text, encoding="ascii")
            with mock.patch.object(fetch_kp, "RAW", raw):
                rows = list(fetch_kp.read_rows())
        self.assertEqual(rows, [
            (dt.datetime(2026, 11, 7, 0, tzinfo=UTC), 4.67, "definitive"),
            (dt.datetime(2026, 11, 7, 21, tzinfo=UTC), 5.33, "nowcast"),
        ])


class SharedRules(unittest.TestCase):
    def test_same_thresholds_in_both_scripts(self):
        self.assertEqual((fetch_kp.STORM_KP, fetch_kp.AURORA_PL_KP), (STORM, AURORA))

    def test_rounding_for_site_does_not_change_percentages(self):
        # 71 z 241 to 29,46%: po skróceniu do trzech miejsc strona pokazałaby 30%
        self.assertEqual(f"{build_site_data.rounded(71 / 241):.0%}", "29%")

    def test_site_encoding_keeps_every_kp_level(self):
        for k in range(28):  # Kp od 0 do 9 co 1/3, zapisany na stronie jako Kp × 3
            self.assertEqual(build_site_data.thirds(round(k / 3, 2)), k)


if __name__ == "__main__":
    unittest.main()

"""Guard the distinction between published estimates, survey periods and annual data."""

import unittest
import os
import tempfile
from unittest.mock import patch

import recommendations
import server

from question_bank import evaluate_question


QUESTION = {
    "id": "water-basic", "prompt": "是否具備基本供水？",
    "metric": {"id": "water_basic_pct", "name": "基本供水覆蓋", "reference_value": 100},
    "pending": "資料待查", "action": "查核覆蓋差距。", "maintain": "持續追蹤品質。",
}


class OfficialConditionSemanticsTests(unittest.TestCase):
    def test_official_estimate_is_never_called_an_annual_observation(self):
        row = {"year": 2020, "value": 90, "unit": "%", "data_kind": "official_estimate", "year_type": "estimate_year", "underlying_source_year": 2018, "method_note": "依來源調查推估"}
        result = evaluate_question(QUESTION, [row], "測試國家", 2020, "查核")
        self.assertIn("官方估計", result["status_label"])
        self.assertIn("官方估計", result["sentence"])

    def test_survey_period_does_not_become_a_selected_year_coverage_gap(self):
        row = {"year": 2017, "value": 80, "unit": "%", "data_kind": "survey", "year_type": "survey_year", "period_note": "調查前兩年的出生個案"}
        result = evaluate_question(QUESTION, [row], "測試國家", 2017, "查核")
        self.assertEqual("survey_period", result["status"])
        self.assertIn("非單年", result["sentence"])
        self.assertNotIn("距本站", result["sentence"])


class OfficialSnapshotIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix="official-test-", dir=os.path.dirname(server.__file__))
        cls.environment = patch.dict(os.environ, {"DATABASE_PATH": os.path.join(cls.directory.name, "official.sqlite3")})
        cls.environment.start()
        recommendations.initialize_database()

    @classmethod
    def tearDownClass(cls):
        cls.environment.stop()
        cls.directory.cleanup()

    def bank(self, code, year):
        return server.api_recommendations({"code": [code], "year": [str(year)]})["question_bank"]

    def test_all_18_places_have_sourced_data_without_claiming_complete_history(self):
        coverage = self.bank("CAN", 2022)["data_coverage"]
        self.assertEqual(18, coverage["country_count"])
        self.assertGreater(coverage["record_count"], 1000)
        self.assertIn("不代表每國每年", coverage["note"])
        self.assertTrue(all(row["record_count"] > 0 for row in coverage["countries"]))

    def test_china_water_keeps_estimate_and_underlying_source_year(self):
        bank = self.bank("CHN", 2018)
        question = next(q for t in bank["topics"] for q in t["questions"] if q["id"] == "water-basic")
        self.assertEqual(90.5, question["observation"]["value"])
        self.assertEqual("official_estimate", question["observation"]["data_kind"])
        self.assertEqual(2018, question["observation"]["underlying_source_year"])
        self.assertIn("官方估計", question["sentence"])

    def test_prk_postnatal_survey_preserves_two_year_reference_period(self):
        bank = self.bank("PRK", 2017)
        question = next(q for t in bank["topics"] for q in t["questions"] if q["id"] == "postnatal-two-days")
        self.assertEqual("survey_period", question["status"])
        self.assertEqual(98.6, question["observation"]["value"])
        self.assertEqual("2015–2017", question["observation"]["reference_period"])

    def test_history_is_not_replaced_by_latest_observation(self):
        bank = self.bank("AUS", 2000)
        question = next(q for t in bank["topics"] for q in t["questions"] if q["id"] == "skilled-attendance")
        self.assertTrue(question["status"].startswith("same_year"))
        self.assertEqual(2000, question["observation"]["year"])

    def test_local_definition_and_known_denominators_stay_separate(self):
        taiwan = self.bank("TWN", 2025)["context_indicators"]
        attendant = next(row for row in taiwan if row["metric_id"] == "physician_midwife_attendance_pct")
        self.assertIn("職別分類", attendant["method_note"])
        self.assertGreater(attendant["denominator"], 0)
        macau = self.bank("MAC", 2024)["context_indicators"]
        self.assertTrue(any(row["metric_id"] == "low_birthweight_known_weight_pct" for row in macau))
        self.assertTrue(any(row["metric_id"] == "preterm_birth_known_gestation_pct" for row in macau))

    def test_hong_kong_skin_contact_title_keeps_alternative_first_feed_condition(self):
        row = next(row for row in self.bank("HKG", 2022)["context_indicators"] if row["metric_id"] == "immediate_skin_to_skin_pct")
        self.assertIn("或至首次哺乳", row["indicator_name"])

    def test_legacy_summary_does_not_claim_available_facility_data_is_missing(self):
        response = server.api_recommendations({"code": ["AUS"], "year": ["2021"]})
        first = response["recommendations"][0]
        self.assertNotIn("機構分娩的 WHO 國家指標待查", first["generated_sentence"])
        self.assertIn("官方條件資料", first["generated_sentence"])


if __name__ == "__main__":
    unittest.main()

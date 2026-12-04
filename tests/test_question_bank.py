import math
import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import recommendations
import server


class QuestionBankTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="bank-test-", dir=os.path.dirname(server.__file__))
        self.environment = patch.dict(os.environ, {"DATABASE_PATH": os.path.join(self.directory.name, "bank.sqlite3")})
        self.environment.start()
        recommendations.initialize_database()

    def tearDown(self):
        self.environment.stop()
        self.directory.cleanup()

    def bank(self, code=None, year=None):
        params = {} if code is None else {"code": [code], "year": [str(year)]}
        response = server.api_recommendations(params)
        self.assertTrue("question_bank" in response, "recommendations API must expose question_bank")
        return response["question_bank"]

    def test_unselected_keeps_all_questions_without_personalized_judgment(self):
        bank = self.bank()
        self.assertEqual(12, len(bank["topics"]))
        self.assertEqual(40, sum(len(topic["questions"]) for topic in bank["topics"]))
        self.assertIsNone(bank["band"])
        self.assertTrue(all(q["status"] == "unselected" for topic in bank["topics"] for q in topic["questions"]))

    def test_exact_year_observation_is_used_only_for_matching_question(self):
        bank = self.bank("AUS", 2023)
        questions = [q for topic in bank["topics"] for q in topic["questions"]]
        supported = [q for q in questions if q["status"] == "same_year_gap"]
        skilled = next(q for q in supported if q["id"] == "skilled-attendance")
        self.assertIn("98.5%", skilled["sentence"])
        self.assertIn("本站", skilled["sentence"])
        hygiene = next(topic for topic in bank["topics"] if topic["id"] == "hand-hygiene")
        self.assertTrue(all(q["status"] == "pending" for q in hygiene["questions"]))
        self.assertTrue(all("未收錄" in q["sentence"] for q in hygiene["questions"]))

    def test_cross_year_never_becomes_current_year_gap(self):
        questions = [q for topic in self.bank("AUS", 2025)["topics"] for q in topic["questions"]]
        question = next(q for q in questions if q["id"] == "skilled-attendance")
        self.assertEqual("reference_year", question["status"])
        self.assertIn("2023", question["sentence"])
        self.assertIn("不能判定", question["sentence"])
        self.assertNotIn("距本站", question["sentence"])

    def test_missing_country_does_not_borrow_another_country_observations(self):
        bank = self.bank("MAC", 2023)
        questions = [q for topic in bank["topics"] for q in topic["questions"]]
        skilled = next(q for q in questions if q["id"] == "skilled-attendance")
        self.assertEqual("pending", skilled["status"])
        self.assertIsNone(skilled["observation"])

    def test_rate_boundaries_zero_missing_and_invalid(self):
        import question_bank
        bands = question_bank.load_bank()["bands"]
        cases = [(0, "under5"), (4.999, "under5"), (5, "to12"), (12, "to12"), (12.0001, "to20"), (20, "to20"), (20.0001, "over20")]
        for value, expected in cases:
            with self.subTest(value=value):
                self.assertEqual(expected, question_bank.classify_rate(value, bands)["id"])
        for value in [None, -1, math.nan, math.inf, True]:
            self.assertIsNone(question_bank.classify_rate(value, bands))

    def test_interval_crossing_boundary_is_explicit(self):
        import question_bank
        bank = question_bank.build_question_bank("澳洲", "AUS", 1972, 12.067, (11.709, 12.423))
        self.assertTrue(bank["interval_crosses_band"])
        self.assertIn("不確定區間跨越", bank["range_context"])
        missing = question_bank.build_question_bank("香港", "HKG", 2023, None, None)
        self.assertIsNone(missing["band"])
        self.assertIn("待查", missing["range_context"])

    def test_reseeding_existing_database_keeps_bank_and_legacy_recommendations(self):
        recommendations.initialize_database()
        recommendations.initialize_database()
        self.assertEqual(6, len(recommendations.get_recommendations()))
        self.assertEqual(40, self.bank()["question_count"])

    def test_nonrepresentative_wrong_unit_or_invalid_source_observations_are_rejected(self):
        import question_bank
        bank = question_bank.load_bank()
        record = {"country_code": "AUS", "year": 2023, "metric_id": "skilled_birth_pct", "value": 99, "unit": "%", "scope": "national", "source_title": "Official survey", "source_url": "https://example.org/survey"}
        question_bank.validate_observations([record], bank)
        for changed in [{"scope": "single_facility"}, {"unit": "score"}, {"value": 101}, {"value": True}, {"value": math.nan}, {"year": "2023"}, {"source_url": "javascript:alert(1)"}, {"source_url": ""}, {"source_url": "https://bad host"}, {"source_url": "https://example.org:invalid"}]:
            with self.subTest(changed=changed):
                invalid = dict(record, **changed)
                with self.assertRaises(ValueError):
                    question_bank.validate_observations([invalid], bank)

    def test_boundary_precision_remains_visible_in_explanatory_text(self):
        import question_bank
        bank = question_bank.load_bank()
        question = next(q for t in bank["topics"] for q in t["questions"] if q["id"] == "skilled-attendance")
        observation = {"year": 2023, "value": 99.99999, "unit": "%"}
        result = question_bank.evaluate_question(question, [observation], "澳洲", 2023, "查核")
        self.assertIn("99.99999%", result["sentence"])
        context = question_bank.build_question_bank("澳洲", "AUS", 2023, 12.00001)["range_context"]
        self.assertIn("12.00001", context)

    def test_upgrade_from_legacy_database_without_question_bank_tables(self):
        with closing(sqlite3.connect(recommendations.database_path())) as connection:
            with connection:
                for table in ("question_bank_config", "question_bank_topics", "condition_observations"):
                    connection.execute("DROP TABLE " + table)
        recommendations.initialize_database()
        self.assertEqual(40, self.bank()["question_count"])
        self.assertEqual(6, len(recommendations.get_recommendations()))

    def test_conflicting_metric_definition_cannot_reuse_another_questions_data(self):
        import question_bank
        bank = question_bank.load_bank()
        bank["topics"][0]["questions"][1]["metric"]["id"] = bank["topics"][0]["questions"][0]["metric"]["id"]
        invalid_seed = Path(self.directory.name) / "conflicting-seed.json"
        invalid_seed.write_text(json.dumps(bank, ensure_ascii=False), encoding="utf-8")
        with patch.object(question_bank, "BANK_FILE", invalid_seed):
            with closing(sqlite3.connect(recommendations.database_path())) as connection:
                with self.assertRaises(ValueError):
                    question_bank.seed_question_bank(connection)

    def test_complete_coverage_requests_quality_follow_up_instead_of_guaranteeing_safety(self):
        import question_bank
        bank = question_bank.load_bank()
        question = next(q for t in bank["topics"] for q in t["questions"] if q["id"] == "skilled-attendance")
        observation = {"year": 2023, "value": 100, "unit": "%", "scope": "national", "source_title": "Official survey", "source_url": "https://example.org/survey"}
        result = question_bank.evaluate_question(question, [observation], "澳洲", 2023, "查核")
        self.assertEqual("same_year_met", result["status"])
        self.assertIn("持續", result["sentence"])
        self.assertNotIn("不需改善", result["sentence"])


if __name__ == "__main__":
    unittest.main()

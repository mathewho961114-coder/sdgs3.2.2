import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import recommendations
import server
import question_bank


class BinaryAnswerTests(unittest.TestCase):
    def test_verified_answers_and_unknown(self):
        with tempfile.TemporaryDirectory(prefix="binary-test-", dir=os.path.dirname(server.__file__)) as directory:
            seed = Path(directory) / "answers.json"
            answers = [{"country_code": "AUS", "question_id": "death-review", "year": 2023, "answer": True, "evidence": "具體來源明示有執行", "source_title": "官方資料", "source_url": "https://example.org/report"}, {"country_code": "AUS", "question_id": "data-completeness", "year": 2023, "answer": False, "evidence": "具體來源明示不符合", "source_title": "官方資料", "source_url": "https://example.org/report"}]
            # Resolve actual IDs from the seed to avoid testing a fabricated question mapping.
            bank = json.loads(question_bank.BANK_FILE.read_text(encoding="utf-8"))
            questions = next(topic for topic in bank["topics"] if topic["id"] == "quality-equity")["questions"]
            answers[0]["question_id"] = questions[0]["id"]
            answers[1]["question_id"] = questions[1]["id"]
            seed.write_text(json.dumps({"records": answers}, ensure_ascii=False), encoding="utf-8")
            with patch.dict(os.environ, {"DATABASE_PATH": str(Path(directory) / "test.sqlite3")}), patch.object(question_bank, "BINARY_ANSWERS_FILE", seed):
                recommendations.initialize_database()
                def status(year, code="AUS"):
                    data = server.api_recommendations({"code": [code], "year": [str(year)]})["question_bank"]
                    return next(topic for topic in data["topics"] if topic["id"] == "quality-equity")["questions"]
                current = status(2023)
                self.assertEqual(["是", "否", "待查"], [item["status_label"] for item in current])
                self.assertEqual("https://example.org/report", current[0]["binary_answer"]["source_url"])
                self.assertTrue(all(item["status_label"] == "待查" for item in status(2022)))
                self.assertTrue(all(item["status_label"] == "待查" for item in status(2023, "CAN")))

    def test_bad_answer_is_rejected_before_database_refresh(self):
        with tempfile.TemporaryDirectory(prefix="binary-test-", dir=os.path.dirname(server.__file__)) as directory:
            seed = Path(directory) / "answers.json"
            seed.write_text(json.dumps({"records": [{"country_code": "AUS", "question_id": "death-review", "year": 2023, "answer": "是", "evidence": "證據", "source_title": "來源", "source_url": "https://example.org"}]}), encoding="utf-8")
            with patch.dict(os.environ, {"DATABASE_PATH": str(Path(directory) / "test.sqlite3")}), patch.object(question_bank, "BINARY_ANSWERS_FILE", seed):
                with self.assertRaises(ValueError):
                    recommendations.initialize_database()

"""SQLite-backed, reusable newborn survival recommendations."""

import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path


BASE = Path(__file__).resolve().parent
SEED_FILE = BASE / "recommendations_seed.json"
COUNTRY_INDICATORS_SEED_FILE = BASE / "country_indicators_seed.json"


def database_path():
    """Use DATABASE_PATH when configured; otherwise keep SQLite beside server.py."""
    configured = os.environ.get("DATABASE_PATH", "").strip()
    if not configured:
        return BASE / "recommendations.sqlite3"

    path = Path(configured).expanduser()
    return path if path.is_absolute() else BASE / path


def initialize_database():
    """Create the schema and refresh its source-controlled, read-only snapshots."""
    records = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    if not isinstance(records, list) or not records:
        raise ValueError("recommendations_seed.json 必須包含建議清單")
    indicator_seed = json.loads(COUNTRY_INDICATORS_SEED_FILE.read_text(encoding="utf-8"))
    indicator_records = indicator_seed.get("records")
    if not isinstance(indicator_records, list):
        raise ValueError("country_indicators_seed.json 必須包含 records 清單")

    path = database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as connection:
        with connection:
            connection.execute(
                """CREATE TABLE IF NOT EXISTS recommendations (
                    id TEXT PRIMARY KEY,
                    display_order INTEGER NOT NULL,
                    category TEXT NOT NULL,
                    title TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    keywords_json TEXT NOT NULL,
                    sentence_template TEXT NOT NULL DEFAULT '',
                    evidence_dimensions_json TEXT NOT NULL DEFAULT '[]',
                    actions_json TEXT NOT NULL,
                    indicators_json TEXT NOT NULL,
                    sources_json TEXT NOT NULL
                )"""
            )
            # Existing local SQLite files may predate evidence-dimension mappings.
            recommendation_columns = {
                row[1] for row in connection.execute("PRAGMA table_info(recommendations)")
            }
            if "evidence_dimensions_json" not in recommendation_columns:
                connection.execute(
                    "ALTER TABLE recommendations ADD COLUMN evidence_dimensions_json TEXT NOT NULL DEFAULT '[]'"
                )
            if "sentence_template" not in recommendation_columns:
                connection.execute(
                    "ALTER TABLE recommendations ADD COLUMN sentence_template TEXT NOT NULL DEFAULT ''"
                )
            connection.execute(
                """CREATE TABLE IF NOT EXISTS country_indicators (
                    country_code TEXT NOT NULL,
                    country_name TEXT NOT NULL,
                    indicator_id TEXT NOT NULL,
                    indicator_code TEXT NOT NULL,
                    indicator_name TEXT NOT NULL,
                    value REAL NOT NULL,
                    unit TEXT NOT NULL,
                    observed_year INTEGER NOT NULL,
                    source_title TEXT NOT NULL,
                    source_url TEXT NOT NULL,
                    retrieved_at TEXT NOT NULL,
                    source_record_updated_at TEXT,
                    definition TEXT NOT NULL,
                    PRIMARY KEY (country_code, indicator_id, observed_year)
                )"""
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_country_indicators_lookup "
                "ON country_indicators (country_code, indicator_id, observed_year)"
            )
            # Recommendations are source-controlled content, not user-edited records.
            # Re-seeding makes a Render restart/deploy deterministic on its ephemeral disk.
            connection.execute("DELETE FROM recommendations")
            connection.execute("DELETE FROM country_indicators")
            connection.executemany(
                """INSERT INTO recommendations (
                    id, display_order, category, title, summary,
                    keywords_json, sentence_template, evidence_dimensions_json,
                    actions_json, indicators_json, sources_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                [
                    (
                        record["id"],
                        record["order"],
                        record["category"],
                        record["title"],
                        record["summary"],
                        json.dumps(record["keywords"], ensure_ascii=False),
                        record["sentence_template"],
                        json.dumps(record.get("evidence_dimensions", []), ensure_ascii=False),
                        json.dumps(record["actions"], ensure_ascii=False),
                        json.dumps(record["indicators"], ensure_ascii=False),
                        json.dumps(record["sources"], ensure_ascii=False),
                    )
                    for record in records
                ],
            )
            connection.executemany(
                """INSERT INTO country_indicators (
                    country_code, country_name, indicator_id, indicator_code, indicator_name,
                    value, unit, observed_year, source_title, source_url, retrieved_at,
                    source_record_updated_at, definition
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                [
                    (
                        record["country_code"],
                        record["country_name"],
                        indicator_seed["indicator_id"],
                        indicator_seed["indicator_code"],
                        indicator_seed["indicator_name"],
                        record["value"],
                        indicator_seed["unit"],
                        record["year"],
                        indicator_seed["source_title"],
                        indicator_seed["source_url"],
                        indicator_seed["snapshot_date"],
                        indicator_seed.get("source_record_updated_at"),
                        indicator_seed["definition"],
                    )
                    for record in indicator_records
                ],
            )
            from question_bank import seed_question_bank
            seed_question_bank(connection)
    return path


def get_recommendations():
    """Return the ordered recommendation records with their JSON fields decoded."""
    path = database_path()
    if not path.exists():
        initialize_database()

    with closing(sqlite3.connect(path)) as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            """SELECT id, display_order, category, title, summary,
                      keywords_json, sentence_template, evidence_dimensions_json,
                      actions_json, indicators_json, sources_json
               FROM recommendations
               ORDER BY display_order, id"""
        ).fetchall()

    return [
        {
            "id": row["id"],
            "order": row["display_order"],
            "category": row["category"],
            "title": row["title"],
            "summary": row["summary"],
            "keywords": json.loads(row["keywords_json"]),
            "sentence_template": row["sentence_template"],
            "evidence_dimensions": json.loads(row["evidence_dimensions_json"]),
            "actions": json.loads(row["actions_json"]),
            "indicators": json.loads(row["indicators_json"]),
            "sources": json.loads(row["sources_json"]),
        }
        for row in rows
    ]


def get_country_indicators(country_code):
    """Return the WHO country observations present in the checked-in snapshot."""
    path = database_path()
    if not path.exists():
        initialize_database()

    with closing(sqlite3.connect(path)) as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            """SELECT country_code, country_name, indicator_id, indicator_code,
                      indicator_name, value, unit, observed_year, source_title,
                      source_url, retrieved_at, source_record_updated_at, definition
               FROM country_indicators
               WHERE country_code = ?
               ORDER BY indicator_id, observed_year""",
            (country_code,),
        ).fetchall()
    return [dict(row) for row in rows]


def get_country_indicator_snapshot():
    """Expose reproducible provenance for the country-indicator seed snapshot."""
    seed = json.loads(COUNTRY_INDICATORS_SEED_FILE.read_text(encoding="utf-8"))
    return {
        "snapshot_date": seed["snapshot_date"],
        "source_title": seed["source_title"],
        "source_url": seed["source_url"],
        "indicator_name": seed["indicator_name"],
        "country_count": len({record["country_code"] for record in seed["records"]}),
        "record_count": len(seed["records"]),
        "notes": seed.get("notes", []),
    }

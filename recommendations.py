"""SQLite-backed, reusable newborn survival recommendations."""

import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path


BASE = Path(__file__).resolve().parent
SEED_FILE = BASE / "recommendations_seed.json"


def database_path():
    """Use DATABASE_PATH when configured; otherwise keep SQLite beside server.py."""
    configured = os.environ.get("DATABASE_PATH", "").strip()
    if not configured:
        return BASE / "recommendations.sqlite3"

    path = Path(configured).expanduser()
    return path if path.is_absolute() else BASE / path


def initialize_database():
    """Create the schema and refresh its read-only content from the checked-in seed."""
    records = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    if not isinstance(records, list) or not records:
        raise ValueError("recommendations_seed.json 必須包含建議清單")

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
                    actions_json TEXT NOT NULL,
                    indicators_json TEXT NOT NULL,
                    sources_json TEXT NOT NULL
                )"""
            )
            # Recommendations are source-controlled content, not user-edited records.
            # Re-seeding makes a Render restart/deploy deterministic on its ephemeral disk.
            connection.execute("DELETE FROM recommendations")
            connection.executemany(
                """INSERT INTO recommendations (
                    id, display_order, category, title, summary,
                    keywords_json, actions_json, indicators_json, sources_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                [
                    (
                        record["id"],
                        record["order"],
                        record["category"],
                        record["title"],
                        record["summary"],
                        json.dumps(record["keywords"], ensure_ascii=False),
                        json.dumps(record["actions"], ensure_ascii=False),
                        json.dumps(record["indicators"], ensure_ascii=False),
                        json.dumps(record["sources"], ensure_ascii=False),
                    )
                    for record in records
                ],
            )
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
                      keywords_json, actions_json, indicators_json, sources_json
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
            "actions": json.loads(row["actions_json"]),
            "indicators": json.loads(row["indicators_json"]),
            "sources": json.loads(row["sources_json"]),
        }
        for row in rows
    ]

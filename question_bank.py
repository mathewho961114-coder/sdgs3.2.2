"""Source-controlled improvement questions and conservative country-year matching."""

import json
import math
import sqlite3
from contextlib import closing
from pathlib import Path
from urllib.parse import urlparse

from recommendations import database_path, get_country_indicators

BASE = Path(__file__).resolve().parent
BANK_FILE = BASE / "keyword_bank_seed.json"
OBSERVATIONS_FILE = BASE / "condition_observations_seed.json"
BINARY_ANSWERS_FILE = BASE / "binary_answers_seed.json"


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _source_url(value):
    if not isinstance(value, str) or any(char.isspace() for char in value):
        return False
    try:
        parsed = urlparse(value)
        # Accessing .port also validates numeric syntax and its valid range.
        port = parsed.port
        return bool(parsed.scheme == "https" and parsed.hostname
                    and not parsed.username and not parsed.password
                    and (port is None or 0 < port <= 65535))
    except ValueError:
        return False


def validate_observations(records, bank):
    """Reject values that cannot support a national, year-specific comparison."""
    metrics = {q["metric"]["id"]: q["metric"] for t in bank["topics"] for q in t["questions"]}
    metrics.update(bank.get("context_metrics", {}))
    seen = set()
    for row in records:
        metric = metrics.get(row.get("metric_id"))
        code = row.get("country_code", "")
        year = row.get("year")
        value = row.get("value")
        valid = (
            metric is not None and isinstance(code, str) and len(code) == 3
            and code.isascii() and code.isalpha() and code.isupper()
            and type(year) is int and 1 <= year <= 9999
            and _number(value) and 0 <= value <= 100
            and row.get("unit") == metric["unit"]
            and row.get("scope") == "national"
            and row.get("data_kind", "official_series") in ("official_series", "administrative", "survey", "official_estimate")
            and row.get("year_type", "annual") in ("annual", "estimate_year", "survey_year", "multi_year_period")
            and isinstance(row.get("source_title"), str) and row["source_title"].strip()
            and _source_url(row.get("source_url"))
        )
        if not valid:
            raise ValueError("條件觀測必須具有正確指標、百分比、實際年份、國家範圍與 HTTPS 來源")
        key = (code, row["metric_id"], year)
        if key in seen:
            raise ValueError("同一國家／指標／年份不得有重複觀測")
        seen.add(key)


def seed_question_bank(connection):
    """Refresh the question tables in the caller's startup transaction."""
    bank = json.loads(BANK_FILE.read_text(encoding="utf-8"))
    records = json.loads(OBSERVATIONS_FILE.read_text(encoding="utf-8"))["records"]
    answers = json.loads(BINARY_ANSWERS_FILE.read_text(encoding="utf-8"))["records"]
    topic_ids, question_ids, metric_ids = set(), set(), set()
    for topic in bank["topics"]:
        if topic["id"] in topic_ids or not topic["questions"]:
            raise ValueError("題庫面向必須唯一且具有題目")
        topic_ids.add(topic["id"])
        if not all(source_id in bank["sources"] for source_id in topic["source_ids"]):
            raise ValueError("題庫來源識別碼無效")
        for question in topic["questions"]:
            if question["id"] in question_ids:
                raise ValueError("題庫題目識別碼不得重複")
            question_ids.add(question["id"])
            metric_id = question["metric"]["id"]
            if metric_id in metric_ids:
                raise ValueError("每題須有唯一的指標識別碼，避免不同定義誤用同一筆資料")
            metric_ids.add(metric_id)
            if question["metric"]["unit"] != "%" or question["metric"]["reference_value"] != 100:
                raise ValueError("本題庫只接受百分比完整覆蓋查核參考")
    if not all(_source_url(source["url"]) for source in bank["sources"].values()):
        raise ValueError("題庫指引來源必須為 HTTPS")
    validate_observations(records, bank)
    seen_answers = set()
    for answer in answers:
        key = (answer.get("country_code"), answer.get("question_id"), answer.get("year"))
        country, question_id, year = key
        if (not isinstance(country, str) or len(country) != 3 or not country.isascii()
                or not country.isalpha() or not country.isupper() or question_id not in question_ids
                or type(year) is not int or not 1 <= year <= 9999
                or type(answer.get("answer")) is not bool
                or not isinstance(answer.get("evidence"), str) or not answer["evidence"].strip()
                or not isinstance(answer.get("source_title"), str) or not answer["source_title"].strip()
                or not _source_url(answer.get("source_url")) or key in seen_answers):
            raise ValueError("是非答案須具有唯一國家、題目、年份、布林值、佐證與 HTTPS 來源")
        seen_answers.add(key)
    connection.execute("CREATE TABLE IF NOT EXISTS question_bank_config (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
    connection.execute("CREATE TABLE IF NOT EXISTS question_bank_topics (id TEXT PRIMARY KEY, display_order INTEGER NOT NULL, payload TEXT NOT NULL)")
    connection.execute("CREATE TABLE IF NOT EXISTS binary_answers (country_code TEXT NOT NULL, question_id TEXT NOT NULL, year INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (country_code, question_id, year))")
    connection.execute("""CREATE TABLE IF NOT EXISTS condition_observations (
        country_code TEXT NOT NULL, metric_id TEXT NOT NULL, observed_year INTEGER NOT NULL,
        payload TEXT NOT NULL, PRIMARY KEY (country_code, metric_id, observed_year))""")
    for table in ("question_bank_config", "question_bank_topics", "condition_observations", "binary_answers"):
        connection.execute("DELETE FROM " + table)
    metadata = {key: value for key, value in bank.items() if key != "topics"}
    connection.execute("INSERT INTO question_bank_config VALUES (1, ?)", (json.dumps(metadata, ensure_ascii=False),))
    connection.executemany("INSERT INTO question_bank_topics VALUES (?, ?, ?)", [
        (topic["id"], index, json.dumps(topic, ensure_ascii=False)) for index, topic in enumerate(bank["topics"])
    ])
    connection.executemany("INSERT INTO condition_observations VALUES (?, ?, ?, ?)", [
        (row["country_code"], row["metric_id"], row["year"], json.dumps(row, ensure_ascii=False)) for row in records
    ])
    connection.executemany("INSERT INTO binary_answers VALUES (?, ?, ?, ?)", [
        (row["country_code"], row["question_id"], row["year"], json.dumps(row, ensure_ascii=False)) for row in answers
    ])


def load_bank():
    path = database_path()
    ready = False
    if path.exists():
        with closing(sqlite3.connect(path)) as connection:
            ready = connection.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='question_bank_config'").fetchone()
    if not ready:
        from recommendations import initialize_database
        initialize_database()
    with closing(sqlite3.connect(path)) as connection:
        bank = json.loads(connection.execute("SELECT payload FROM question_bank_config WHERE id=1").fetchone()[0])
        bank["topics"] = [json.loads(row[0]) for row in connection.execute("SELECT payload FROM question_bank_topics ORDER BY display_order, id")]
    return bank


def classify_rate(rate, bands):
    """Use the unrounded point estimate; no classification for missing/invalid data."""
    if not _number(rate) or rate < 0:
        return None
    for band in bands:
        low, high = band["min"], band["max"]
        lower_matches = rate >= low if band["min_inclusive"] else rate > low
        upper_matches = high is None or (rate <= high if band["max_inclusive"] else rate < high)
        if lower_matches and upper_matches:
            return dict(band)
    return None


def evaluate_question(question, observations, country, year, lead, binary_answer=None):
    result = dict(question)
    result["observation"] = None
    if not country or year is None:
        result.update(status="unselected", status_label="未選擇", sentence="選擇國家與年份後配對本題；目前可先瀏覽查核內容。")
        return result
    prefix = f"{country}於{year}年，建議{lead}：{question['prompt']}"
    if binary_answer and binary_answer.get("year") == year and type(binary_answer.get("answer")) is bool:
        answer = binary_answer["answer"]
        result.update(status="answer_yes" if answer else "answer_no", status_label="是" if answer else "否", binary_answer=binary_answer, sentence=prefix + ("是。" if answer else "否。") + binary_answer["evidence"])
        return result
    if not observations:
        result.update(status="pending", status_label="待查", sentence=prefix + question["pending"])
        return result
    row = min(observations, key=lambda r: (abs(r["year"] - year), r["year"] > year))
    result["observation"] = row
    metric = question["metric"]
    estimate = row.get("data_kind") == "official_estimate"
    survey = row.get("data_kind") == "survey" or row.get("year_type") in ("survey_year", "multi_year_period")
    kind_label = "官方估計" if estimate else "調查期間資料" if survey else "資料"
    evidence = f"「{metric['name']}」的{row['year']}年{kind_label}為 {row['value']}{row['unit']}"
    if row["year"] != year:
        result.update(status="reference_year", status_label=f"跨年參考（{row['year']}）", sentence=prefix + evidence + "；僅作跨年參考，不能判定所選年份的條件缺口。")
    elif survey:
        result.update(status="survey_period", status_label="調查期間資料", sentence=prefix + evidence + "；這是調查或跨年參考期間的結果，非單年現況，不能判定所選年份的條件缺口。")
    elif row["value"] < metric["reference_value"]:
        result.update(status="same_year_gap", status_label=f"同年{'官方估計' if estimate else '資料'}：覆蓋差距", sentence=prefix + evidence + "，距本站100%完整覆蓋查核參考仍有差距。" + question["action"] + "此指標不能證明新生兒死亡原因。")
    else:
        result.update(status="same_year_met", status_label=f"同年{'官方估計' if estimate else '資料'}：持續追蹤", sentence=prefix + evidence + "，已達本站完整覆蓋查核參考。" + question["maintain"])
    return result


def build_question_bank(country=None, code=None, year=None, rate=None, interval=None):
    bank = load_bank()
    band = classify_rate(rate, bank["bands"]) if country and year is not None else None
    lead = band["lead"] if band else "查核同年條件資料"
    crossing = False
    if band and interval:
        crossing = any(classify_rate(endpoint, bank["bands"]) != band for endpoint in interval)
    if not country or year is None:
        context = "尚未選擇國家與年份；可先瀏覽全部查核題。"
    elif band:
        context = f"{country}於{year}年的新生兒死亡率為 {rate} / 1,000 名活產，配對本站「{band['label']}」區間，建議{lead}。"
        if crossing:
            context += "95% 不確定區間跨越分類邊界；此分類僅依點估計，不能視為確定分級。"
    else:
        context = f"{country}於{year}年的死亡率待查，尚不配對死亡率區間；各項條件仍按其實際資料年份查核。"
    observations = []
    answers_by_question = {}
    if code:
        with closing(sqlite3.connect(database_path())) as connection:
            observations = [json.loads(row[0]) for row in connection.execute("SELECT payload FROM condition_observations WHERE country_code=?", (code,))]
            answers_by_question = {row[0]: json.loads(row[1]) for row in connection.execute("SELECT question_id, payload FROM binary_answers WHERE country_code=? AND year=?", (code, year))}
        # Adapt only the existing, verified skilled-birth-attendance series.
        for row in get_country_indicators(code):
            if row["indicator_id"] != "1772666MDG_0000000025":
                continue
            if any(item["metric_id"] == "skilled_birth_pct" and item["year"] == row["observed_year"] for item in observations):
                continue
            observations.append({
                "country_code": code, "year": row["observed_year"], "metric_id": "skilled_birth_pct",
                "value": row["value"], "unit": row["unit"], "scope": "national",
                "source_title": row["source_title"], "source_url": row["source_url"],
                "definition": row["definition"],
                "data_kind": "official_series", "year_type": "annual",
                "period_note": "WHO 來源資料所列統計年；如來源為調查，其參考期間以原始資料說明為準。",
            })
        validate_observations(observations, bank)
    metrics = {q["metric"]["id"]: q["metric"] for t in bank["topics"] for q in t["questions"]}
    metrics.update(bank.get("context_metrics", {}))
    context_indicators = []
    if year is not None:
        for metric_id in sorted({row["metric_id"] for row in observations}):
            candidates = [row for row in observations if row["metric_id"] == metric_id]
            row = dict(min(candidates, key=lambda r: (abs(r["year"] - year), r["year"] > year)))
            row["indicator_name"] = metrics[metric_id]["name"]
            row["kind_label"] = "官方估計" if row.get("data_kind") == "official_estimate" else "調查期間資料" if row.get("data_kind") == "survey" else "官方統計資料"
            row["status_label"] = ("同資料年" if row["year"] == year else "跨年參考") + f"（{row['year']}）"
            if row.get("data_kind") == "survey":
                row["status_label"] = f"調查年（{row['year']}），非單年現況"
            context_indicators.append(row)
    topics = []
    for topic in bank["topics"]:
        evaluated = dict(topic)
        evaluated["sources"] = [bank["sources"][key] for key in topic["source_ids"]]
        evaluated["questions"] = [evaluate_question(
            question, [row for row in observations if row["metric_id"] == question["metric"]["id"]], country, year, lead, answers_by_question.get(question["id"])
        ) for question in topic["questions"]]
        topics.append(evaluated)
    if band:
        original_order = {topic["id"]: index for index, topic in enumerate(topics)}
        priority = {topic_id: index for index, topic_id in enumerate(band["order"])}
        topics.sort(key=lambda topic: (priority.get(topic["id"], len(priority)), original_order[topic["id"]]))
    return {
        "version": bank["version"], "question_count": sum(len(t["questions"]) for t in topics),
        "band": band, "bands": bank["bands"], "range_notice": bank["range_notice"],
        "coverage_notice": bank["coverage_notice"], "range_context": context,
        "interval_crosses_band": crossing, "topics": topics,
        "context_indicators": context_indicators,
        "data_coverage": bank.get("data_coverage", {}),
        "country_data_count": len(observations),
    }

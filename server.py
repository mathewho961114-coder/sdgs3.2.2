#!/usr/bin/env python3
"""新生兒死亡率管理系統（SDG 3.2.2）— Python 後端。

只用標準函式庫，不需安裝任何套件。
負責：資料載入、統計（總變化／年均降幅）、單年排名、CSV 匯出，
並把 static/ 裡的 HTML、CSS、JS 提供給瀏覽器。

執行：  python server.py [埠號]      （預設 8000）
開啟：  http://127.0.0.1:8000
"""
import csv
import io
import json
import mimetypes
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from recommendations import get_recommendations, initialize_database

BASE = Path(__file__).resolve().parent
STATIC = BASE / "static"

# (顯示名稱, ISO 代碼)；順序即畫面與 CSV 的順序
REGIONS = [
    ("澳洲", "AUS"), ("奧地利", "AUT"), ("比利時", "BEL"), ("加拿大", "CAN"),
    ("丹麥", "DNK"), ("法國", "FRA"), ("德國", "DEU"), ("希臘", "GRC"),
    ("義大利", "ITA"), ("日本", "JPN"), ("北韓", "PRK"), ("南韓", "KOR"),
    ("中國大陸", "CHN"), ("台灣地區", "TWN"), ("香港", "HKG"), ("澳門", "MAC"),
    ("英國", "GBR"), ("美國", "USA"),
]
NAME = dict((c, n) for n, c in REGIONS)
# 非 WHO 模型估計、而是官方統計的地區
SOURCES = {"TWN": "台灣官方統計", "MAC": "澳門官方統計"}

STATUS = (
    "資料：WHO 新生兒死亡率估計（1951–2023）；台灣（2011–2024，民國 100–113 年）"
    "與澳門（2000–2025）為自行提供的官方統計，非 WHO 模型估計，無不確定區間，"
    "與其他地區不完全可比。"
)


# ───────────────────────── 資料層 ─────────────────────────
def load_data():
    """data.json 格式：{代碼: {年份: [值, 95%下限, 95%上限]}} → 轉成數字年份。"""
    raw = json.loads((BASE / "data.json").read_text(encoding="utf-8"))
    values, ci = {}, {}
    for code, by_year in raw.items():
        values[code], ci[code] = {}, {}
        for year, (v, lo, hi) in by_year.items():
            y = int(year)
            values[code][y] = v
            if lo is not None:
                ci[code][y] = (lo, hi)
    return values, ci


VALUES, CI = load_data()
YEARS = sorted({y for by_year in VALUES.values() for y in by_year})


def has_data(code):
    return bool(VALUES.get(code))


def default_rank_year():
    """有資料的地區數最多的年份；同數量時取較新的年份。"""
    count = {y: sum(1 for _, c in REGIONS if VALUES.get(c, {}).get(y) is not None)
             for y in YEARS}
    return max(YEARS, key=lambda y: (count[y], y))


# ───────────────────────── 統計層 ─────────────────────────
def year_range(params):
    lo = int(params.get("from", [YEARS[0]])[0])
    hi = int(params.get("to", [YEARS[-1]])[0])
    return [y for y in YEARS if lo <= y <= hi]


def selected_codes(params):
    """依 REGIONS 順序回傳被選取的代碼（與畫面一致）。"""
    wanted = {c for c in params.get("codes", [""])[0].split(",") if c}
    return [c for _, c in REGIONS if c in wanted]


def summarize(code, years):
    """起始值、最新值、總變化(%)、年均降幅(%)。"""
    ys = [y for y in years if VALUES.get(code, {}).get(y) is not None]
    if not ys:
        return None
    f, l = ys[0], ys[-1]
    v0, v1 = VALUES[code][f], VALUES[code][l]
    change = (v1 - v0) / v0 * 100 if v0 else None
    cagr = 100 * (1 - (v1 / v0) ** (1 / (l - f))) if l > f and v0 > 0 else None
    return {"name": NAME[code], "code": code,
            "first_year": f, "first": v0, "last_year": l, "last": v1,
            "change_pct": change, "cagr_pct": cagr}


def api_meta():
    return {
        "regions": [{
            "name": n,
            "code": c,
            "has": has_data(c),
            "source": SOURCES.get(c),
            "data_years": sorted(y for y, value in VALUES.get(c, {}).items() if value is not None),
        }
                    for n, c in REGIONS],
        "years": YEARS,
        "rank_year": default_rank_year(),
        "status": STATUS,
    }


def api_series(params):
    years = year_range(params)
    codes = selected_codes(params)
    series, summary, missing = {}, [], []
    for code in codes:
        if not has_data(code):
            missing.append(NAME[code])
            continue
        series[code] = {
            "values": {str(y): VALUES[code][y] for y in years if y in VALUES[code]},
            "ci": {str(y): list(CI[code][y]) for y in years if y in CI[code]},
        }
        s = summarize(code, years)
        if s:
            summary.append(s)
    return {"years": years, "series": series, "summary": summary, "missing": missing}


def api_rank(params):
    year = int(params.get("year", [default_rank_year()])[0])
    rows = [{"name": n, "code": c, "value": VALUES[c][year]}
            for n, c in REGIONS if VALUES.get(c, {}).get(year) is not None]
    rows.sort(key=lambda r: r["value"])
    missing = [n for n, c in REGIONS if VALUES.get(c, {}).get(year) is None]
    return {"year": year, "rows": rows, "max": max([r["value"] for r in rows] + [1]),
            "missing": missing}


def api_recommendations(params):
    """Return a selected country-year metric beside reusable evidence-based actions."""
    code = params.get("code", [""])[0].strip().upper()
    if code not in NAME:
        raise ValueError("無效的國家／地區代碼")

    try:
        year = int(params.get("year", [""])[0])
    except (TypeError, ValueError):
        raise ValueError("年份必須是有效的西元年份")
    if year not in YEARS:
        raise ValueError("年份不在資料範圍內")

    value = VALUES.get(code, {}).get(year)
    interval = CI.get(code, {}).get(year)
    source = SOURCES.get(code, "WHO IGME 模型估計") if value is not None else None
    comparison = None if value is None else ("at_or_below" if value <= 12 else "above")
    source_note = (
        "此數值來自該地區官方統計，並非 WHO 模型估計；與其他地區資料不完全可比。"
        if value is not None and code in SOURCES
        else "此數值為 WHO IGME 模型估計。"
        if value is not None
        else "此地區在所選年份沒有可用的死亡率觀測值；仍可參考下方通用建議。"
    )

    return {
        "country": {"code": code, "name": NAME[code]},
        "year": year,
        "rate": value,
        "indicator": {
            "value": value,
            "ci": list(interval) if interval else None,
            "source": source,
            "source_note": source_note,
        },
        "target": {"value": 12, "year": 2030, "unit": "每 1,000 名活產"},
        "comparison": comparison,
        "notice": (
            "以下是依 WHO 指引整理的通用改善方向。死亡率是結果指標，單靠此數值無法判定當地死因；"
            "請搭配死因、胎齡、出生體重、服務覆蓋與在地品質資料，確認行動優先順序。"
        ),
        "recommendations": get_recommendations(),
    }


def export_csv(params):
    years = year_range(params)
    codes = selected_codes(params)
    out = io.StringIO(newline="")
    w = csv.writer(out, lineterminator="\r\n")
    head = ["年份"]
    for c in codes:
        head += [NAME[c], NAME[c] + " 下限", NAME[c] + " 上限"]
    w.writerow(head)
    for y in years:
        row = [y]
        for c in codes:
            v = VALUES.get(c, {}).get(y)
            lo, hi = CI.get(c, {}).get(y, ("", ""))
            row += ["" if v is None else v, lo, hi]
        w.writerow(row)
    return ("\ufeff" + out.getvalue()).encode("utf-8")  # BOM：Excel 開啟中文不亂碼


# ───────────────────────── HTTP 層 ─────────────────────────
class Handler(BaseHTTPRequestHandler):
    def _send(self, status, body, ctype, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send(status, body, "application/json; charset=utf-8")

    def do_GET(self):
        url = urlparse(self.path)
        params = parse_qs(url.query)
        try:
            if url.path == "/api/meta":
                return self._json(api_meta())
            if url.path == "/api/series":
                return self._json(api_series(params))
            if url.path == "/api/rank":
                return self._json(api_rank(params))
            if url.path == "/api/recommendations":
                return self._json(api_recommendations(params))
            if url.path == "/api/export.csv":
                return self._send(
                    200, export_csv(params), "text/csv; charset=utf-8",
                    {"Content-Disposition": 'attachment; filename="unicef-neonatal-mortality.csv"'})
        except (ValueError, KeyError) as e:
            return self._json({"error": str(e)}, 400)
        self._static(url.path)
    
    def do_HEAD(self):
            if self.command != "HEAD":
                self.wfile.write(body)

    def _static(self, path):
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        f = (STATIC / rel).resolve()
        if STATIC not in f.parents or not f.is_file():  # 防止跳出 static/
            return self._send(404, b"Not found", "text/plain; charset=utf-8")
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith("javascript"):
            ctype += "; charset=utf-8"
        self._send(200, f.read_bytes(), ctype)

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


if __name__ == "__main__":
    initialize_database()
    port = int(os.environ.get("PORT", sys.argv[1] if len(sys.argv) > 1 else 8000))
    host = os.environ.get("HOST", "0.0.0.0" if "PORT" in os.environ else "127.0.0.1")
    print(f"伺服器已啟動：http://{host}:{port}")
    ThreadingHTTPServer((host, port), Handler).serve_forever()

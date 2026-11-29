"""每週執行一次：補上變動慢的財務資料，存成 data/fund.json
  dyrs ：連續配息年數（證交所除權除息資料，最多統計近 7 年，僅上市）
  epsg ：連續 EPS 成長年數（yfinance 年報，最多統計 3 年，盡力而為，每次有時間上限，可分次累積）
"""
import json, os, re, time, datetime as dt
from pathlib import Path
import requests

D = Path("data")
F = D / "fund.json"
TODAY = dt.date.today()


def get(url, tries=3):
    for i in range(tries):
        try:
            r = requests.get(url, timeout=40, headers={"User-Agent": "Mozilla/5.0"})
            r.raise_for_status()
            return r.json()
        except requests.RequestException as e:
            print(f"請求失敗（{i + 1}/{tries}）：{url[-60:]} {type(e).__name__}")
            time.sleep(3)
    return None


def dividend_years():
    per, ok = {}, 0
    for y in range(TODAY.year - 6, TODAY.year + 1):
        j = get(f"https://www.twse.com.tw/rwd/zh/exRight/TWT49U?response=json&strDate={y}0101&endDate={y}1231")
        time.sleep(3)
        if not j or j.get("stat") != "OK" or not j.get("data"):
            print("該年度無資料：", y)
            continue
        f = j["fields"]
        ic = next(k for k, x in enumerate(f) if "代號" in x)
        ie = next((k for k, x in enumerate(f) if "權/息" in x or "權息" in x), None)
        if ie is None:
            print("找不到「權/息」欄位，欄位為：", f)
            continue
        ok += 1
        for r in j["data"]:
            c = str(r[ic]).strip()
            if re.fullmatch(r"\d{4}", c) and "息" in str(r[ie]):
                per.setdefault(c, set()).add(y)
    print(f"除權息資料：成功 {ok} 個年度")
    if ok < 5:
        print("成功年度太少，連續配息年數不可靠，略過")
        return {}
    out = {}
    for c, ys in per.items():
        y, n = (TODAY.year if TODAY.year in ys else TODAY.year - 1), 0
        while y in ys:
            n += 1
            y -= 1
        out[c] = n
    return out


def eps_growth(fund, budget_sec):
    try:
        import yfinance as yf
    except ImportError:
        print("沒有安裝 yfinance，略過 EPS 成長")
        return
    sp = D / "screener.json"
    if not sp.exists():
        print("找不到 screener.json，略過 EPS 成長")
        return
    stocks = [s for s in json.loads(sp.read_text("utf-8"))["stocks"] if not s["c"].startswith("00")]
    stocks.sort(key=lambda s: s["close"] * s["vol"], reverse=True)   # 成交值大的優先
    t0, done = time.time(), 0
    for s in stocks[:int(os.getenv("EPSG_TOP", "800"))]:
        if time.time() - t0 > budget_sec:
            print("已達時間上限，下週繼續")
            break
        ent = fund.setdefault(s["c"], {})
        ts = ent.get("eg_ts")
        if ts and (TODAY - dt.date.fromisoformat(ts)).days < 60:
            continue
        try:
            inc = yf.Ticker(f"{s['c']}.{'TW' if s['m'] == '上市' else 'TWO'}").income_stmt
            row = next((inc.loc[k] for k in ("Diluted EPS", "Basic EPS") if k in inc.index), None)
            if row is not None:
                v = [float(x) for x in row.sort_index().dropna().values]
                n = 0
                for i in range(len(v) - 1, 0, -1):
                    if v[i] > v[i - 1]:
                        n += 1
                    else:
                        break
                ent["epsg"] = n
            ent["eg_ts"] = TODAY.isoformat()
            done += 1
        except Exception as e:
            print("略過", s["c"], type(e).__name__)
        time.sleep(0.6)
        if done and done % 100 == 0:
            F.write_text(json.dumps(fund, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"EPS 成長：本次更新 {done} 檔")


def main():
    D.mkdir(exist_ok=True)
    fund = json.loads(F.read_text("utf-8")) if F.exists() else {}
    for c, n in dividend_years().items():
        fund.setdefault(c, {})["dyrs"] = n
    eps_growth(fund, float(os.getenv("EPSG_BUDGET_MIN", "25")) * 60)
    F.write_text(json.dumps(fund, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print("完成，共", len(fund), "檔")


if __name__ == "__main__":
    main()

"""每週執行：用 yfinance 抓近 2 年日線，存成精簡格式 data/hist_long.json
  c：原始收盤價 ×100（整數）　v：成交量（張）　r：還原權息比例（只記錄變動點）
還原價 ＝ 原始收盤價 × 當日的還原比例 r（最新一段 r = 1）。
每天更新的 history.json 維持原狀，網頁載入時會把兩者接起來。
"""
import json, os, time, datetime as dt
from pathlib import Path

D = Path("data")
OUT, META = D / "hist_long.json", D / "hist_long_meta.json"
PERIOD = os.getenv("LONG_PERIOD", "2y")


def runs(dates, close, adj):
    """還原比例（adj/close）的變動點：[[起始日, 比例], ...]；全程幾乎為 1 則回傳 []"""
    out, prev = [], None
    for d, c, a in zip(dates, close, adj):
        if c is None or a is None or c <= 0:
            continue
        r = round(a / c, 4)
        if prev is None or abs(r - prev) > 0.0005:
            out.append([d, r])
            prev = r
    return out if len(out) > 1 or (out and abs(out[0][1] - 1) > 0.0005) else []


def main():
    import yfinance as yf
    sp = D / "screener.json"
    if not sp.exists():
        raise SystemExit("找不到 data/screener.json，請先執行 fetch_data.py")
    stocks = [s for s in json.loads(sp.read_text("utf-8"))["stocks"] if not s["c"].startswith("00")]
    per, alld = {}, set()
    for i in range(0, len(stocks), 100):
        batch = stocks[i:i + 100]
        tk = {f"{s['c']}.{'TW' if s['m'] == '上市' else 'TWO'}": s for s in batch}
        try:
            df = yf.download(list(tk), period=PERIOD, auto_adjust=False, group_by="ticker", progress=False, threads=True)
        except Exception as e:
            print("下載失敗：", type(e).__name__, e)
            continue
        for t, s in tk.items():
            try:
                x = df[t][["Close", "Adj Close", "Volume"]].dropna(subset=["Close"])
            except KeyError:
                continue
            if x.empty:
                continue
            rows = [(ix.strftime("%Y-%m-%d"), float(r.Close), float(r["Adj Close"]) if r["Adj Close"] == r["Adj Close"] else None,
                     float(r.Volume) if r.Volume == r.Volume else 0.0) for ix, r in x.iterrows()]
            per[s["c"]] = (s, rows)
            alld.update(r[0] for r in rows)
        print(f"已下載 {min(i + 100, len(stocks))}/{len(stocks)}")
        time.sleep(1)
    dates = sorted(alld)
    pos = {d: k for k, d in enumerate(dates)}
    S = {}
    for c, (s, rows) in per.items():
        cl, vo = [None] * len(dates), [None] * len(dates)
        for d, close, a, v in rows:
            cl[pos[d]] = int(round(close * 100))
            vo[pos[d]] = int(round(v / 1000))
        e = dict(n=s["n"], m=s["m"], c=cl, v=vo)
        r = runs([x[0] for x in rows], [x[1] for x in rows], [x[2] for x in rows])
        if r:
            e["r"] = r
        S[c] = e
    if not dates:
        raise SystemExit("沒有下載到任何資料，保留舊檔案")
    OUT.write_text(json.dumps(dict(asof=dates[-1], dates=dates, s=S), ensure_ascii=False, separators=(",", ":")), "utf-8")
    META.write_text(json.dumps(dict(asof=dates[-1], first=dates[0], days=len(dates), stocks=len(S), adjusted=sum(1 for e in S.values() if "r" in e),
                                    built_utc=dt.datetime.utcnow().isoformat(timespec="seconds"))), "utf-8")
    print(f"完成：{len(S)} 檔，{dates[0]} ～ {dates[-1]}（{len(dates)} 個交易日），{sum(1 for e in S.values() if 'r' in e)} 檔有除權息還原")


if __name__ == "__main__":
    main()

"""每日抓取台股（上市+上櫃）行情，累積歷史，計算指標，輸出 data/screener.json
用法：python fetch_data.py            # 每日更新
      python fetch_data.py --backfill # 首次執行：用 yfinance 回補約 6 個月歷史
"""
import json, re, sys, datetime as dt
from pathlib import Path
import requests

LOG = []
_print = print


def print(*a, **k):  # 同時記錄到狀態頁
    LOG.append(" ".join(str(x) for x in a)[:300])
    _print(*a, **k)


D = Path("data"); D.mkdir(exist_ok=True)
HIST, OUT = D / "history.json", D / "screener.json"
KEEP = 130  # 保留最近 130 個交易日

TWSE_PRICE = "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL"
TWSE_PE = "https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL"
TPEX_PRICE = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes"
TPEX_PE = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis"


def get(url, tries=3, timeout=30):
    import time
    for i in range(tries):
        try:
            r = requests.get(url, timeout=timeout, headers={"User-Agent": "Mozilla/5.0"})
            r.raise_for_status()
            return r.json()
        except requests.RequestException as e:
            print(f"請求失敗（第 {i + 1}/{tries} 次）：{url[:60]} {type(e).__name__}")
            if i == tries - 1:
                raise
            time.sleep(3)


def num(x):
    try:
        return float(str(x).replace(",", "").replace("+", ""))
    except (ValueError, TypeError):
        return None


def iso(d):
    """民國日期 1141126 -> 2025-11-26；其他格式則退回今天（台北時間）"""
    s = re.sub(r"\D", "", str(d or ""))
    if len(s) in (6, 7):
        return f"{int(s[:-4]) + 1911}-{s[-4:-2]}-{s[-2:]}"
    if len(s) == 8:
        return f"{s[:4]}-{s[4:6]}-{s[6:]}"
    return (dt.datetime.utcnow() + dt.timedelta(hours=8)).strftime("%Y-%m-%d")


INST = D / "inst.json"
TW = "https://openapi.twse.com.tw/v1"
IND = {"01": "水泥工業", "02": "食品工業", "03": "塑膠工業", "04": "紡織纖維", "05": "電機機械", "06": "電器電纜", "08": "玻璃陶瓷",
       "09": "造紙工業", "10": "鋼鐵工業", "11": "橡膠工業", "12": "汽車工業", "14": "建材營造", "15": "航運業", "16": "觀光餐旅",
       "17": "金融保險", "18": "貿易百貨", "20": "其他", "21": "化學工業", "22": "生技醫療", "23": "油電燃氣", "24": "半導體業",
       "25": "電腦及週邊設備業", "26": "光電業", "27": "通信網路業", "28": "電子零組件業", "29": "電子通路業", "30": "資訊服務業",
       "31": "其他電子業", "35": "綠能環保", "36": "數位雲端", "37": "運動休閒", "38": "居家生活"}
OPEN = "https://openapi.twse.com.tw/v1/opendata"
TPEX_OPEN = "https://www.tpex.org.tw/openapi/v1"


def fld(r, *subs):
    """依欄位名稱關鍵字取值（容忍欄位名稱些微差異）"""
    for k, v in r.items():
        if all(x in k for x in subs):
            return v
    return None


def fetch_rev():
    """月營收：年增率、月增率。回傳 {code: dict(rv, rm, rym)}"""
    out = {}
    for url in (f"{OPEN}/t187ap05_L", f"{TPEX_OPEN}/mopsfin_t187ap05_O"):
        try:
            for r in get(url):
                c = str(fld(r, "公司代號") or "").strip()
                if c:
                    ind = str(fld(r, "產業別") or "").strip()
                    out[c] = dict(rv=num(fld(r, "去年同月增減")), rm=num(fld(r, "上月比較增減")),
                                  rym=str(fld(r, "資料年月") or ""), ind=IND.get(ind, ind))
        except Exception as e:
            print("警告：月營收抓取失敗：", url[-20:], e)
    print(f"月營收：{len(out)} 檔")
    return out


def fetch_eps():
    """最新一期財報的基本每股盈餘。回傳 {code: dict(eps, eq)}"""
    out = {}
    urls = [f"{OPEN}/t187ap06_L_{k}" for k in ("ci", "basi", "bd", "fh", "ins", "mim")]
    urls += [f"{TPEX_OPEN}/mopsfin_t187ap06_O_{k}" for k in ("ci", "basi", "bd", "fh", "ins", "mim")]
    for url in urls:
        try:
            for r in get(url, tries=2):
                c = str(fld(r, "公司代號") or "").strip()
                e = num(fld(r, "基本每股盈餘"))
                if c and e is not None:
                    rev_ = num(fld(r, "營業收入"))
                    gp = num(fld(r, "營業毛利", "淨額"))
                    if gp is None:
                        gp = num(fld(r, "營業毛利"))
                    op = num(fld(r, "營業利益"))
                    pct = lambda a: round(a / rev_ * 100, 1) if a is not None and rev_ else None
                    out[c] = dict(eps=e, eq=f"{fld(r, '年度')}Q{fld(r, '季別')}", gm=pct(gp), om=pct(op))
        except Exception as e:
            print("略過 EPS 來源：", url[-24:], type(e).__name__)
    print(f"EPS：{len(out)} 檔")
    return out


def codes_from(url):
    j = get(url, tries=2)
    out = set()
    if isinstance(j, dict) and "data" in j:
        f = j.get("fields", [])
        i = next((k for k, x in enumerate(f) if "代號" in x), 0)
        out = {str(r[i]).strip() for r in j["data"]}
    elif isinstance(j, list):
        for r in j:
            c = fld(r, "Code") or fld(r, "代號") or fld(r, "SecuritiesCompanyCode")
            if c:
                out.add(str(c).strip())
    return {c for c in out if re.fullmatch(r"\d{4}", c)}


def roc_dates(text):
    res = []
    for y, m, d in re.findall(r"(\d{2,4})[年/\-.](\d{1,2})[月/\-.](\d{1,2})", str(text)):
        y = int(y)
        try:
            res.append(dt.date(y + 1911 if y < 200 else y, int(m), int(d)))
        except ValueError:
            pass
    return res


def fetch_events(today):
    """事件標籤：處置股、注意股、近 30 天內除權息（官方），法說會等（events.json 手動維護）"""
    ev = {}

    def add(c, tag, flag):
        e = ev.setdefault(c, {"ev": []})
        e["ev"].append(tag)
        e[flag] = True
    for url, tag, flag in ((f"{TW}/announcement/punish", "處置", "evp"), (f"{TW}/announcement/notice", "注意", "evn"),
                           (f"{TPEX_OPEN}/tpex_disposal_information", "處置", "evp"),
                           (f"{TPEX_OPEN}/tpex_trading_warning_information", "注意", "evn")):
        try:
            for c in codes_from(url):
                add(c, tag, flag)
        except Exception as e:
            print("略過事件來源：", url[-34:], type(e).__name__)
    try:
        j = get("https://www.twse.com.tw/rwd/zh/exRight/TWT48U?response=json")
        f = j.get("fields", [])
        ic = next((k for k, x in enumerate(f) if "代號" in x), 1)
        dcols = [k for k, x in enumerate(f) if "日期" in x and "資料" not in x] or None
        for r in j.get("data", []):
            c = str(r[ic]).strip()
            ds = [d for k, cell in enumerate(r) if dcols is None or k in dcols for d in roc_dates(cell)]
            ds = [d for d in ds if today <= d <= today + dt.timedelta(days=30)]
            if ds and re.fullmatch(r"\d{4}", c):
                d0 = min(ds)
                add(c, f"除權息{d0.month}/{d0.day}", "evx")
    except Exception as e:
        print("略過除權息預告：", type(e).__name__)
    p = Path("events.json")
    if p.exists():
        try:
            for c, tags in json.loads(p.read_text("utf-8")).items():
                for t in tags:
                    add(c, t, "evc")
        except Exception as e:
            print("events.json 格式錯誤：", e)
    print(f"事件標籤：{len(ev)} 檔")
    return ev


def fetch_inst(ds):
    """證交所三大法人買賣超（上市），回傳 {code: (外資股數, 投信股數)}；無資料回傳 None"""
    j = get(f"https://www.twse.com.tw/rwd/zh/fund/T86?date={ds}&selectType=ALLBUT0999&response=json")
    if j.get("stat") != "OK" or not j.get("data"):
        return None
    f = j["fields"]
    ic = f.index("證券代號")
    fi = next(i for i, k in enumerate(f) if k.startswith("外") and "買賣超" in k)
    ti = next(i for i, k in enumerate(f) if k.startswith("投信") and "買賣超" in k)
    return {r[ic].strip(): (int(num(r[fi]) or 0), int(num(r[ti]) or 0)) for r in j["data"]}


def update_inst(date):
    """累積最近 20 個交易日的法人買賣超；首次執行回補約 3 週"""
    import time
    inst = json.loads(INST.read_text("utf-8")) if INST.exists() else {}
    d = dt.date.fromisoformat(date)
    days = [date]
    if not inst:
        days = [(d - dt.timedelta(days=k)).isoformat() for k in range(21, -1, -1)]
        days = [x for x in days if dt.date.fromisoformat(x).weekday() < 5]
    for day in days:
        try:
            m = fetch_inst(day.replace("-", ""))
        except Exception as e:
            print("法人資料失敗：", day, type(e).__name__)
            continue
        if m:
            for c, (a, b) in m.items():
                h = inst.setdefault(c, [])
                if not h or h[-1][0] < day:
                    h.append([day, a, b])
                    del h[:-20]
        if len(days) > 1:
            time.sleep(3)  # 回補時放慢，避免被證交所限流
    INST.write_text(json.dumps(inst, ensure_ascii=False, separators=(",", ":")), "utf-8")
    return inst


def streak(h, i):
    n = 0
    for x in reversed(h):
        if x[i] > 0:
            n += 1
        else:
            break
    return n


def twse_web():
    """證交所網站版盤後 API：可指定日期，收盤後即有資料。從今天往回找最近有資料的一天。"""
    base = "https://www.twse.com.tw/rwd/zh/afterTrading"
    tag = lambda s: re.sub(r"<[^>]*>", "", str(s))
    day = dt.datetime.utcnow() + dt.timedelta(hours=8)
    for _ in range(10):
        ds = day.strftime("%Y%m%d")
        day -= dt.timedelta(days=1)
        j = get(f"{base}/MI_INDEX?date={ds}&type=ALLBUT0999&response=json")
        if j.get("stat") != "OK":
            continue
        t = next((t for t in j.get("tables", [])
                  if "證券代號" in t.get("fields", []) and "收盤價" in t["fields"]), None)
        if not t or not t.get("data"):
            continue
        f = t["fields"]
        ic, inm, iv, ip, id_ = (f.index(k) for k in ("證券代號", "證券名稱", "成交股數", "收盤價", "漲跌價差"))
        isg = next(i for i, k in enumerate(f) if k.startswith("漲跌("))
        rows = {}
        for r in t["data"]:
            c, close = r[ic], num(r[ip])
            if re.fullmatch(r"\d{4}", c) and close:
                sign = -1 if "-" in tag(r[isg]) else 1
                rows[c] = dict(n=r[inm].strip(), m="上市", date=iso(ds), close=close,
                               chg=sign * abs(num(r[id_]) or 0), vol=int(num(r[iv]) or 0))
        val = {}
        try:
            p = get(f"{base}/BWIBBU_d?date={ds}&selectType=ALL&response=json")
            if p.get("stat") == "OK":
                pf = p["fields"]
                a, b, y, d = (pf.index(k) for k in ("證券代號", "本益比", "殖利率(%)", "股價淨值比"))
                for r in p["data"]:
                    val[r[a]] = (num(r[b]), num(r[y]), num(r[d]))
        except Exception as e:
            print("本益比資料抓取失敗：", e)
        print(f"證交所網站版：{ds}，{len(rows)} 檔")
        return rows, val
    raise RuntimeError("近 10 天找不到證交所資料")


def fetch_today():
    rows, val = {}, {}
    try:
        w_rows, w_val = twse_web()
        rows.update(w_rows); val.update(w_val)
    except Exception as e:
        print("證交所網站版失敗，改用 openapi：", e)
        for r in get(TWSE_PRICE):
            c = r.get("Code", "")
            if re.fullmatch(r"\d{4}", c) and num(r.get("ClosingPrice")):
                rows[c] = dict(n=r["Name"], m="上市", date=iso(r.get("Date")),
                               close=num(r["ClosingPrice"]), chg=num(r.get("Change")),
                               vol=int(num(r.get("TradingVolume") or r.get("TradeVolume")) or 0))
    try:
        for r in get(TPEX_PRICE):
            c = r.get("SecuritiesCompanyCode", "")
            if re.fullmatch(r"\d{4}", c) and num(r.get("Close")):
                rows[c] = dict(n=r["CompanyName"], m="上櫃", date=iso(r.get("Date")),
                               close=num(r["Close"]), chg=num(r.get("Change")),
                               vol=int(num(r.get("TradingShares")) or 0))
    except Exception as e:
        print("警告：櫃買中心行情抓取失敗，上櫃沿用上次資料：", e)
    try:
        for r in get(TWSE_PE):
            val.setdefault(r.get("Code"), (num(r.get("PEratio")), num(r.get("DividendYield")), num(r.get("PBratio"))))
    except Exception as e:
        print("警告：證交所本益比(openapi)抓取失敗：", e)
    try:
        for r in get(TPEX_PE):
            val[r.get("SecuritiesCompanyCode")] = (num(r.get("PriceEarningRatio")),
                                                    num(r.get("YieldRatio")), num(r.get("PriceBookRatio")))
    except Exception as e:
        print("警告：櫃買中心本益比抓取失敗：", e)
    return rows, val


def backfill(hist, rows):
    import yfinance as yf
    items = [(f"{c}.{'TW' if v['m'] == '上市' else 'TWO'}", c) for c, v in rows.items()]
    for i in range(0, len(items), 100):
        batch = items[i:i + 100]
        df = yf.download([t for t, _ in batch], period="6mo", auto_adjust=False,
                         group_by="ticker", progress=False, threads=True)
        for t, c in batch:
            try:
                s = df[t][["Close", "Volume"]].dropna()
            except KeyError:
                continue
            hist[c] = {"n": rows[c]["n"], "m": rows[c]["m"],
                       "d": [[ix.strftime("%Y-%m-%d"), round(float(a), 2), int(b)]
                             for ix, (a, b) in s.iterrows()]}
        print(f"回補 {min(i + 100, len(items))}/{len(items)}")


def ema(vals, n):
    k, e, out = 2 / (n + 1), None, []
    for v in vals:
        e = v if e is None else v * k + e * (1 - k)
        out.append(e)
    return out


def ind(cl):
    """MACD(12,26,9)、KD(9，以收盤價近似)、布林通道(20,2)"""
    o = {}
    if len(cl) >= 35:
        dif = [a - b for a, b in zip(ema(cl, 12), ema(cl, 26))]
        sig = ema(dif, 9)
        o.update(dif=round(dif[-1], 2), osc=round(dif[-1] - sig[-1], 2),
                 mx=bool(dif[-1] > sig[-1] and dif[-2] <= sig[-2]), mz=bool(dif[-1] > 0))
    if len(cl) >= 10:
        k = d = 50.0
        pk = pd_ = 50.0
        for i in range(8, len(cl)):
            w = cl[i - 8:i + 1]
            lo, hi = min(w), max(w)
            rsv = 50 if hi == lo else (cl[i] - lo) / (hi - lo) * 100
            pk, pd_ = k, d
            k = k * 2 / 3 + rsv / 3
            d = d * 2 / 3 + k / 3
        o.update(k=round(k, 1), d=round(d, 1), kx=bool(k > d and pk <= pd_))
    if len(cl) >= 20:
        w = cl[-20:]
        m = sum(w) / 20
        sd = (sum((x - m) ** 2 for x in w) / 20) ** 0.5
        if sd > 0:
            o.update(bp=round((cl[-1] - (m - 2 * sd)) / (4 * sd), 2), bw=round(4 * sd / m * 100, 1))
    return o


def rsi(cl, n=14):
    if len(cl) < n + 1:
        return None
    g = l = 0
    for a, b in zip(cl[-n - 1:-1], cl[-n:]):
        g += max(b - a, 0); l += max(a - b, 0)
    return 100.0 if l == 0 else round(100 - 100 / (1 + g / l), 1)


def build(code, h, today, v, ex=None):
    d = h["d"]; cl = [x[1] for x in d]; vo = [x[2] for x in d]
    ma = lambda n: round(sum(cl[-n:]) / n, 2) if len(cl) >= n else None
    vr = None
    if len(vo) >= 6 and sum(vo[-6:-1]) > 0:
        vr = round(vo[-1] / (sum(vo[-6:-1]) / 5), 2)
    hi = max(cl[-21:-1]) if len(cl) >= 21 else None
    stale = bool(today.get("stale", False))
    prev = today["close"] - (today["chg"] or 0) if today.get("chg") is not None else None
    pct = round((today["chg"] or 0) / prev * 100, 2) if not stale and prev else (0 if not stale else None)
    pe, dy, pb = v.get(code, (None, None, None))
    roe = round(pb / pe * 100, 1) if pe and pe > 0 and pb else None  # ROE ≈ 淨值比 ÷ 本益比
    return dict(c=code, n=h["n"], m=h["m"], close=today["close"], pct=pct,
                price_date=today.get("date", d[-1][0]), stale=stale,
                vol=0 if stale else today.get("vol", vo[-1]),
                pe=pe, dy=dy, pb=pb, ma5=ma(5), ma20=ma(20), ma60=ma(60), vr=vr,
                rsi=rsi(cl), brk=bool(hi and cl[-1] > hi), spark=cl[-30:], roe=roe, **ind(cl), **(ex or {}))


def write_status(stocks, date, hist, inst):
    keys = [("pe", "本益比"), ("dy", "殖利率"), ("pb", "股價淨值比"), ("ind", "產業別"), ("roe", "ROE（估算）"), ("gm", "毛利率"),
            ("om", "營業利益率"), ("eps", "最新 EPS"), ("rv", "月營收年增"), ("osc", "MACD"), ("ma60", "60 日均線（歷史足夠）"),
            ("fb", "三大法人（僅上市）"), ("dyrs", "連續配息年數"), ("epsg", "連續 EPS 成長年數")]
    n = len(stocks)
    days = [len(h["d"]) for h in hist.values() if h["d"]]
    ilast = max((h[-1][0] for h in inst.values() if h), default="") if isinstance(inst, dict) else ""
    stale = sum(1 for s in stocks if s.get("stale"))
    st = dict(updated=date, run_utc=dt.datetime.utcnow().isoformat(timespec="seconds"), stocks=n,
              fresh_stocks=n - stale, stale_stocks=stale,
              markets={m: sum(1 for s in stocks if s["m"] == m) for m in ("上市", "上櫃")},
              coverage=[dict(k=k, label=lb, n=sum(1 for s in stocks if s.get(k) is not None)) for k, lb in keys],
              events=sum(1 for s in stocks if s.get("ev")), history=dict(ge20=sum(d >= 20 for d in days), ge60=sum(d >= 60 for d in days),
                                                                         ge130=sum(d >= 130 for d in days), max=max(days or [0])),
              inst_last=ilast, log=LOG[-80:])
    lm = D / "hist_long_meta.json"
    if lm.exists():
        try:
            st["long"] = json.loads(lm.read_text("utf-8"))
        except ValueError:
            pass
    (D / "status.json").write_text(json.dumps(st, ensure_ascii=False, separators=(",", ":")), "utf-8")


def main():
    rows, val = fetch_today()
    if not rows:
        sys.exit("今日無資料")
    hist = json.loads(HIST.read_text("utf-8")) if HIST.exists() else {}
    if "--backfill" in sys.argv or not hist:
        backfill(hist, rows)
    date = max(r["date"] for r in rows.values())
    for c, r in rows.items():
        h = hist.setdefault(c, {"n": r["n"], "m": r["m"], "d": []})
        h["n"], h["m"] = r["n"], r["m"]
        if h["d"] and h["d"][-1][0] == r["date"]:
            h["d"][-1] = [r["date"], r["close"], r["vol"]]
        elif not h["d"] or h["d"][-1][0] < r["date"]:
            h["d"].append([r["date"], r["close"], r["vol"]])
        h["d"] = h["d"][-KEEP:]
    HIST.write_text(json.dumps(hist, ensure_ascii=False, separators=(",", ":")), "utf-8")
    def safe(fn, *a):
        try:
            return fn(*a)
        except Exception as e:
            print("警告：", fn.__name__, "失敗：", e)
            return {}
    rev, eps, inst = safe(fetch_rev), safe(fetch_eps), safe(update_inst, date)
    events = safe(fetch_events, dt.date.fromisoformat(date))
    FP = D / "fund.json"
    fund = json.loads(FP.read_text("utf-8")) if FP.exists() else {}

    def extra(c):
        ex = {}
        ex.update(rev.get(c, {}))
        ex.update(eps.get(c, {}))
        ex.update(events.get(c, {}))
        ex.update({k: v for k, v in fund.get(c, {}).items() if k in ("dyrs", "epsg")})
        h = inst.get(c)
        if h:
            ex.update(fb=round(h[-1][1] / 1000), tb=round(h[-1][2] / 1000),
                      f5=round(sum(x[1] for x in h[-5:]) / 1000),
                      fs=streak(h, 1), ts=streak(h, 2))
        return ex

    cutoff = (dt.date.fromisoformat(date) - dt.timedelta(days=5)).isoformat()
    stocks = []
    for c, h in hist.items():
        if not h["d"] or h["d"][-1][0] < cutoff:
            continue  # 已下市或久未更新
        if c in rows and rows[c]["date"] == date:
            t = dict(rows[c], stale=False)
        else:  # 行情缺漏或日期落後：保留最後收盤價，但標記延遲，不計算當日漲跌
            last = h["d"][-1]
            t = dict(close=last[1], chg=None, vol=0, date=last[0], stale=True)
        stocks.append(build(c, h, t, val, extra(c)))
    OUT.write_text(json.dumps({"updated": date, "stocks": stocks},
                              ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"完成：{date}，共 {len(stocks)} 檔")
    write_status(stocks, date, hist, inst)


if __name__ == "__main__":
    main()

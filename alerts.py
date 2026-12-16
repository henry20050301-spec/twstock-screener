"""讀取 data/screener.json 與 alerts.json：
  1. 產生每日盤後摘要 data/report.md
  2. 符合你設定條件的股票 → Telegram 通知
  3. 摘要 + 符合條件清單 → Email
沒有設定密鑰時只會產生 report.md。同一個資料日期只會發送一次（記錄在 data/last_alert.txt）。
用法：python alerts.py [--force] [--no-notify]
--no-notify：只產生 report.md，不發通知、不記錄已通知日期
（給 13:35 提早更新用：當時三大法人還是前一交易日的，完整通知等晚上版）
"""
import html, json, os, smtplib, ssl, sys
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
import requests

D = Path("data")
MIN_RULES = {"f_vr": "vr", "f_rmin": "rsi", "f_dy": "dy", "f_f5": "f5", "f_fs": "fs", "f_ts": "ts", "f_rv": "rv", "f_rm": "rm",
             "f_eps": "eps", "f_roe": "roe", "f_gm": "gm", "f_om": "om", "f_dyrs": "dyrs", "f_epsg": "epsg"}
MAX_RULES = {"f_rmax": "rsi", "f_pb": "pb", "f_bw": "bw"}
FLAGS = {"f_brk": "brk", "f_mx": "mx", "f_mz": "mz", "f_kx": "kx", "f_evx": "evx", "f_evn": "evn", "f_evp": "evp", "f_evc": "evc"}


def match(f, s):
    """和網頁 filt() 的判斷一致；延遲行情不觸發通知"""
    if s.get("stale"):
        return False
    if f.get("f_etf", 1) in (1, "1", True) and str(s["c"]).startswith("00"):
        return False
    if f.get("f_m") and s["m"] != f["f_m"]:
        return False
    if f.get("f_ind") and s.get("ind") != f["f_ind"]:
        return False
    g = s.get
    for k, v in f.items():
        if v in ("", None, 0, "0") and k not in MIN_RULES and k not in MAX_RULES:
            continue
        if k == "f_ma20" and not (g("ma20") and s["close"] > g("ma20")): return False
        if k == "f_ma60" and not (g("ma60") and s["close"] > g("ma60")): return False
        if k == "f_bull" and not (g("ma5") and g("ma20") and g("ma60") and g("ma5") > g("ma20") > g("ma60")): return False
        if k == "f_mo" and not ((g("osc") or 0) > 0): return False
        if k == "f_kl" and not (g("k") is not None and g("k") < 20): return False
        if k == "f_bu" and not (g("bp") is not None and g("bp") > 1): return False
        if k == "f_bl" and not (g("bp") is not None and g("bp") < 0): return False
        if k == "f_noev" and (g("evp") or g("evn")): return False
        if k in FLAGS and not g(FLAGS[k]): return False
        if k in MIN_RULES:
            x = g(MIN_RULES[k])
            if x is None or x < float(v): return False
        if k in MAX_RULES:
            x = g(MAX_RULES[k])
            if x is None or x > float(v): return False
        if k == "f_pe" and not (g("pe") and 0 < g("pe") <= float(v)): return False
        if k == "f_p" and s["close"] < float(v): return False
        if k == "f_v" and s["vol"] / 1000 < float(v): return False
    return True


def fmt(s):
    return f"{s['c']} {s['n']}　{s['close']:.2f}（{s['pct']:+.2f}%）"


def build_report(stocks, date, hits, note=None):
    stale_count = sum(1 for s in stocks if s.get("stale"))
    st = [s for s in stocks if not s.get("stale") and not s["c"].startswith("00")]
    up = sum(1 for s in st if s["pct"] > 0)
    dn = sum(1 for s in st if s["pct"] < 0)
    liquid = [s for s in st if s["vol"] >= 1_000_000]
    sec = {}
    for s in st:
        if s.get("ind"):
            g = sec.setdefault(s["ind"], [0, 0.0])
            g[0] += 1
            g[1] += s["pct"]
    secs = sorted(((k, v[1] / v[0]) for k, v in sec.items() if v[0] >= 3), key=lambda x: x[1], reverse=True)
    S = [("市場概況", [f"資料日期 {date}　有效個股 {len(st)} 檔：上漲 {up}、下跌 {dn}、平盤 {len(st) - up - dn}",
                         f"另有 {stale_count} 檔行情延遲，已排除於漲跌統計與通知之外"]),
         ("漲幅前 5（成交量 ≥ 1000 張）", [fmt(s) for s in sorted(liquid, key=lambda s: s["pct"], reverse=True)[:5]]),
         ("跌幅前 5（成交量 ≥ 1000 張）", [fmt(s) for s in sorted(liquid, key=lambda s: s["pct"])[:5]]),
         ("成交值前 5", [fmt(s) for s in sorted(st, key=lambda s: s["close"] * s["vol"], reverse=True)[:5]])]
    if secs:
        S.append(("產業強弱（平均漲跌幅）", [f"最強：" + "、".join(f"{k} {v:+.2f}%" for k, v in secs[:3]),
                                            f"最弱：" + "、".join(f"{k} {v:+.2f}%" for k, v in secs[-3:])]))
    fb = sorted((s for s in st if s.get("fb")), key=lambda s: s["fb"], reverse=True)[:5]
    if fb:
        S.append(("外資買超前 5（張，上市）", [f"{s['c']} {s['n']}　{s['fb']:,}" for s in fb]))
    for name, lst in hits:
        S.append((f"🔔 {name}：符合 {len(lst)} 檔", [fmt(s) for s in lst[:15]] + ([f"…另有 {len(lst) - 15} 檔"] if len(lst) > 15 else [])))
    md = "\n\n".join(f"## {t}\n" + "\n".join(f"- {x}" for x in (ls or ["（無）"])) for t, ls in S)
    if note:
        md = f"> {note}\n\n" + md
    body = "".join(f"<h3 style='margin:16px 0 6px'>{html.escape(t)}</h3><ul style='margin:0;padding-left:20px'>"
                   + "".join(f"<li>{html.escape(x)}</li>" for x in (ls or ["（無）"])) + "</ul>" for t, ls in S)
    page = f"<div style='font-family:sans-serif;max-width:640px'><h2>台股盤後摘要 {date}</h2>{body}" \
           f"<p style='color:#888;font-size:12px'>資料來源：證交所、櫃買中心。僅供研究參考，不構成投資建議。</p></div>"
    return f"# 台股盤後摘要 {date}\n\n{md}\n", page


def telegram(text):
    tok, chat = os.getenv("TG_TOKEN"), os.getenv("TG_CHAT")
    if not (tok and chat):
        return False
    for i in range(0, len(text), 3800):
        r = requests.post(f"https://api.telegram.org/bot{tok}/sendMessage",
                          json={"chat_id": chat, "text": text[i:i + 3800], "disable_web_page_preview": True}, timeout=30)
        if not r.ok:
            print("Telegram 失敗：", r.status_code, r.text[:200])
            return False
    return True


def email(subject, page, md):
    u, p, to = os.getenv("SMTP_USER"), os.getenv("SMTP_PASS"), os.getenv("MAIL_TO") or os.getenv("SMTP_USER")
    if not (u and p):
        return False
    m = MIMEMultipart("alternative")
    m["Subject"], m["From"], m["To"] = subject, u, to
    m.attach(MIMEText(md, "plain", "utf-8"))
    m.attach(MIMEText(page, "html", "utf-8"))
    with smtplib.SMTP_SSL(os.getenv("SMTP_HOST", "smtp.gmail.com"), 465, context=ssl.create_default_context(), timeout=30) as s:
        s.login(u, p)
        s.sendmail(u, [x.strip() for x in to.split(",")], m.as_string())
    return True


def main():
    j = json.loads((D / "screener.json").read_text("utf-8"))
    stocks, date = j["stocks"], j["updated"]
    cfg = {}
    if Path("alerts.json").exists():
        cfg = json.loads(Path("alerts.json").read_text("utf-8"))
    if isinstance(cfg, list):
        cfg = {"rules": cfg}
    hits = [(r.get("name", "未命名"), [s for s in stocks if match(r.get("f", {}), s)]) for r in cfg.get("rules", [])]
    no_notify = "--no-notify" in sys.argv
    note = "提早更新版：收盤價已更新，三大法人仍為前一交易日資料，完整版於晚間更新。" if no_notify else None
    md, page = build_report(stocks, date, hits, note=note)
    (D / "report.md").write_text(md, "utf-8")
    if no_notify:
        print("已產生 report.md（提早更新版，未發通知）")
        return
    mark = D / "last_alert.txt"
    if "--force" not in sys.argv and mark.exists() and mark.read_text().strip() == date:
        print("這個資料日期已經通知過，略過發送")
        return
    anyhit = any(l for _, l in hits)
    if cfg.get("only_when_hits") and not anyhit:
        print("沒有符合條件的股票，依設定不發送")
    else:
        sent = []
        if telegram(md.replace("## ", "▌").replace("# ", "")):
            sent.append("Telegram")
        try:
            if email(f"台股盤後摘要 {date}（{sum(len(l) for _, l in hits)} 檔符合條件）", page, md):
                sent.append("Email")
        except Exception as e:
            print("Email 失敗：", type(e).__name__, e)
        print("已發送：", "、".join(sent) if sent else "（未設定任何通知管道，只產生 report.md）")
    mark.write_text(date)


if __name__ == "__main__":
    main()

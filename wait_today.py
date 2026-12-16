"""等今天的官方盤後收盤價公布（給 13:35 的提早更新用）。

證交所 MI_INDEX 與櫃買中心每日收盤行情通常在收盤後一段時間才公布，
13:35 直接抓只會拿到前一交易日。這支程式每隔一段時間檢查一次，
今天的上市資料一出現就結束（exit 0），讓 workflow 接著跑 fetch_data.py。
逾時仍沒有今天的資料（例如國定假日）則 exit 2，workflow 會略過本次更新，
等晚上的完整版排程再處理。

用法：python wait_today.py [--timeout-min 90] [--interval-sec 180]
"""
import argparse
import datetime as dt
import sys
import time

import requests

HEADERS = {"User-Agent": "Mozilla/5.0"}


def taipei_today():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date()


def twse_ready(day):
    """證交所 MI_INDEX 是否已有指定日期的資料。"""
    url = ("https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX"
           f"?date={day:%Y%m%d}&type=ALLBUT0999&response=json")
    j = requests.get(url, headers=HEADERS, timeout=30).json()
    return j.get("stat") == "OK" and bool(j.get("tables"))


def tpex_ready(day):
    """櫃買中心每日收盤行情的資料日期是否已是指定日期（民國年格式）。"""
    url = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes"
    rows = requests.get(url, headers=HEADERS, timeout=30).json()
    if not rows:
        return False
    roc = f"{day.year - 1911}{day:%m%d}"
    return str(rows[0].get("Date", "")).strip() == roc


def check(fn, day):
    try:
        return fn(day)
    except Exception as e:  # 網路或格式問題就當作還沒公布，下一輪再試
        print(f"檢查失敗（{fn.__name__}）：{type(e).__name__}", flush=True)
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--timeout-min", type=float, default=90)
    ap.add_argument("--interval-sec", type=float, default=180)
    args = ap.parse_args()

    day = taipei_today()
    deadline = time.monotonic() + args.timeout_min * 60
    attempt = 0
    twse_since = None   # 上市資料首次出現的時間
    while True:
        attempt += 1
        twse = check(twse_ready, day)
        tpex = check(tpex_ready, day) if twse else False
        now = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
        print(f"[{now:%H:%M:%S}] 第 {attempt} 次檢查 {day}："
              f"上市={'有' if twse else '尚無'} 上櫃={'有' if tpex else '尚無'}", flush=True)
        if twse and twse_since is None:
            twse_since = time.monotonic()
        if twse and tpex:
            print("上市與上櫃的今日收盤價都公布了，開始更新。")
            return 0
        # 櫃買中心端點偶爾不穩（實測 2026-12-16 回 525 非 JSON，害輪詢跑滿 90 分鐘）：
        # 上市已公布滿 20 分鐘上櫃還沒好，就先更新，上櫃標記為延遲、晚間完整版再補。
        if twse and time.monotonic() - twse_since >= 20 * 60:
            print("上市已公布滿 20 分鐘、上櫃仍未公布，先更新（上櫃會標記為延遲）。")
            return 0
        if time.monotonic() >= deadline:
            if twse:
                print("上市已公布、上櫃逾時未公布，先更新（上櫃會標記為延遲）。")
                return 0
            print("逾時仍無今日資料（可能是假日），略過本次提早更新。")
            return 2
        time.sleep(min(args.interval_sec, max(0, deadline - time.monotonic())))


if __name__ == "__main__":
    sys.exit(main())

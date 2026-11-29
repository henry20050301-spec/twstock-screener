/* 訊號追蹤：每天記錄「符合你的通知規則」「評分前 20 名」「評分後 20 名」的股票，
   之後自動計算它們 5／10／20 個交易日後的實際報酬，並和全市場平均比較。
   輸出：data/signals.json（每日快照）、data/track.json（統計結果）
   執行：node track.js （需要 data/screener.json、data/history.json；規則來自 alerts.json） */
const fs = require("fs");
global.window = {};
global.document = { createElement: () => ({}), head: { appendChild() {} } };
eval(fs.readFileSync("judge.js", "utf8"));
eval(fs.readFileSync("adj.js", "utf8"));
const judge = window.judge;

const rd = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")) } catch (e) { return d } };
const MIN = { f_vr: "vr", f_rmin: "rsi", f_dy: "dy", f_f5: "f5", f_fs: "fs", f_ts: "ts", f_rv: "rv", f_rm: "rm", f_eps: "eps", f_roe: "roe", f_gm: "gm", f_om: "om", f_dyrs: "dyrs", f_epsg: "epsg" };
const MAX = { f_rmax: "rsi", f_pb: "pb", f_bw: "bw" };
const FLAGS = { f_brk: "brk", f_mx: "mx", f_mz: "mz", f_kx: "kx", f_evx: "evx", f_evn: "evn", f_evp: "evp", f_evc: "evc" };
const has = x => x !== undefined && x !== null;

/* 與 alerts.py 的 match() 相同的判斷 */
function match(f, s) {
  if ([1, "1", true, undefined].includes(f.f_etf) && String(s.c).startsWith("00")) return false;
  if (f.f_m && s.m !== f.f_m) return false;
  if (f.f_ind && s.ind !== f.f_ind) return false;
  for (const [k, v] of Object.entries(f)) {
    if ((v === "" || v == null || v === 0 || v === "0") && !(k in MIN) && !(k in MAX)) continue;
    if (k === "f_ma20" && !(s.ma20 && s.close > s.ma20)) return false;
    if (k === "f_ma60" && !(s.ma60 && s.close > s.ma60)) return false;
    if (k === "f_bull" && !(s.ma5 && s.ma20 && s.ma60 && s.ma5 > s.ma20 && s.ma20 > s.ma60)) return false;
    if (k === "f_mo" && !((s.osc || 0) > 0)) return false;
    if (k === "f_kl" && !(has(s.k) && s.k < 20)) return false;
    if (k === "f_bu" && !(has(s.bp) && s.bp > 1)) return false;
    if (k === "f_bl" && !(has(s.bp) && s.bp < 0)) return false;
    if (k === "f_noev" && (s.evp || s.evn)) return false;
    if (k in FLAGS && !s[FLAGS[k]]) return false;
    if (k in MIN) { const x = s[MIN[k]]; if (!has(x) || x < +v) return false }
    if (k in MAX) { const x = s[MAX[k]]; if (!has(x) || x > +v) return false }
    if (k === "f_pe" && !(s.pe > 0 && s.pe <= +v)) return false;
    if (k === "f_p" && s.close < +v) return false;
    if (k === "f_v" && s.vol / 1000 < +v) return false;
  }
  return true;
}

const scr = rd("data/screener.json", null), recent = rd("data/history.json", null);
if (!scr || !recent) { console.log("缺少 screener.json 或 history.json，略過"); process.exit(0) }
const M = window.mergeHistory(rd("data/hist_long.json", null), recent), hist = M.H;
window.applyAdj(hist, M.ADJ, true);   // 使用還原權息價計算後續報酬
console.log(`歷史資料：${M.hasLong ? "長期（含還原權息，" + Object.keys(M.ADJ).length + " 檔有調整）" : "僅近期（無還原）"}`);
const date = scr.updated, ALL = scr.stocks;
let cfg = rd("alerts.json", {}); if (Array.isArray(cfg)) cfg = { rules: cfg };
const signals = rd("data/signals.json", []);

/* A. 記錄今天的快照 */
if (!signals.some(x => x.date === date)) {
  const liquid = ALL.filter(s => !/^00/.test(s.c) && s.vol >= 1e6);
  const scored = liquid.map(s => [s, judge(s, ALL).score]).filter(x => x[1] != null).sort((a, b) => b[1] - a[1]);
  const groups = { "評分前 20 名": scored.slice(0, 20).map(x => x[0].c), "評分後 20 名": scored.slice(-20).map(x => x[0].c) };
  (cfg.rules || []).forEach(r => { groups["規則：" + (r.name || "未命名")] = ALL.filter(s => match(r.f || {}, s)).slice(0, 50).map(s => s.c) });
  signals.push({ date, groups });
  signals.splice(0, Math.max(0, signals.length - 100));
  console.log(`已記錄 ${date} 快照：` + Object.entries(groups).map(([k, v]) => `${k} ${v.length} 檔`).join("、"));
} else console.log(`${date} 已記錄過，略過新增`);
fs.writeFileSync("data/signals.json", JSON.stringify(signals));

/* B. 計算後續報酬 */
const idxC = {}, idx = c => idxC[c] || (idxC[c] = new Map(hist[c].d.map((x, i) => [x[0], i])));
const clip = r => Math.max(-0.5, Math.min(1, r));
const fwd = (c, dt, h) => { if (!hist[c]) return null; const i = idx(c).get(dt); if (i == null) return null; const d = hist[c].d; if (i + h >= d.length) return null; return clip(d[i + h][1] / d[i][1] - 1) };
const HS = [5, 10, 20], out = {}, names = [...new Set(signals.flatMap(s => Object.keys(s.groups)))];
const mkt = {};
for (const sn of signals) for (const h of HS) {
  let sum = 0, n = 0;
  for (const c in hist) { if (c.startsWith("00")) continue; const r = fwd(c, sn.date, h); if (r != null) { sum += r; n++ } }
  mkt[sn.date + "|" + h] = n >= Math.min(300, Math.floor(Object.keys(hist).length * 0.5)) ? sum / n : null;
}
for (const g of names) {
  out[g] = {};
  for (const h of HS) {
    let snaps = 0, n = 0, wins = 0, exs = 0, avgs = 0; const all = [];
    for (const sn of signals) {
      const codes = sn.groups[g]; if (!codes || mkt[sn.date + "|" + h] == null) continue;
      const rs = codes.map(c => fwd(c, sn.date, h)).filter(x => x != null);
      if (!rs.length) continue;
      const avg = rs.reduce((a, b) => a + b, 0) / rs.length;
      snaps++; n += rs.length; wins += rs.filter(x => x > 0).length; avgs += avg; exs += avg - mkt[sn.date + "|" + h]; all.push(...rs);
    }
    all.sort((a, b) => a - b);
    out[g]["h" + h] = snaps ? { snaps, n, avg: avgs / snaps * 100, excess: exs / snaps * 100, win: wins / n * 100, med: all[all.length >> 1] * 100 } : null;
  }
}
const last = signals[signals.length - 1], nm = Object.fromEntries(ALL.map(s => [s.c, s.n]));
const latest = { date: last.date, groups: Object.fromEntries(Object.entries(last.groups).map(([g, cs]) => [g, cs.slice(0, 20).map(c => ({ c, n: nm[c] || "" }))])) };
fs.writeFileSync("data/track.json", JSON.stringify({ updated: date, since: signals[0].date, snapshots: signals.length, groups: out, latest }));
console.log(`追蹤統計完成：${signals.length} 個快照、${names.length} 個群組`);

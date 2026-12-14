/* 個股綜合判斷：依規則評分、與同業／全市場比較、產出觀察重點。
   這是統計描述，不是預測，也不是買賣建議。
   用法：judge(s, ALL) 回傳結果物件；renderJudge(s, ALL) 回傳 HTML。 */
(function () {
  const st = document.createElement("style");
  st.textContent = `
.jbox{margin-top:14px;border:1px solid var(--bd);border-radius:14px;padding:14px;background:var(--bg)}
.jh{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
.jscore{width:74px;height:74px;border-radius:50%;display:grid;place-items:center;font-size:26px;font-weight:800;color:#fff;flex:none}
.jh b{font-size:17px}.jbox h5{margin:16px 0 6px;font-size:13px;color:var(--mu);font-weight:600;letter-spacing:.5px}
.jdet{border-top:1px solid var(--bd)}.jdet summary{list-style:none;cursor:pointer;display:grid;grid-template-columns:92px 1fr 54px;gap:10px;align-items:center;padding:8px 0}
.jdet summary::-webkit-details-marker{display:none}
.jbar{position:relative;height:8px;border-radius:4px;background:var(--bd)}.jbar:after{content:"";position:absolute;left:50%;top:-2px;width:1px;height:12px;background:var(--mu)}
.jbar i{position:absolute;top:0;height:100%;border-radius:4px}
.jdet ul{margin:0 0 8px;padding-left:20px;font-size:13px;line-height:1.7}.jdet li.p::marker{color:#ef4444}.jdet li.n::marker{color:#34d399}
.jsug{margin:0;padding-left:20px;line-height:1.75}.jsug li{margin:4px 0}
.jtbl{overflow-x:auto}.jtbl table{width:100%;min-width:520px;border-collapse:collapse;font-size:13px}
.jtbl th,.jtbl td{padding:6px 10px;border-bottom:1px solid var(--bd);text-align:right;white-space:nowrap}.jtbl th:first-child,.jtbl td:first-child{text-align:left}
.jnote{margin-top:12px;font-size:12px;color:var(--mu);line-height:1.6}`;
  document.head.appendChild(st);

  const num = x => typeof x === "number" && isFinite(x);
  const f = (x, d = 1) => num(x) ? x.toFixed(d) : "–";
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const med = a => { a = a.filter(num).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2 };
  const r20 = s => { const p = s.spark; return p && p.length >= 21 ? (p[p.length - 1] / p[p.length - 21] - 1) * 100 : null };
  const vol30 = s => { const p = s.spark; if (!p || p.length < 10) return null; const r = []; for (let i = 1; i < p.length; i++) r.push(p[i] / p[i - 1] - 1);
    const m = r.reduce((a, b) => a + b, 0) / r.length; return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)) * Math.sqrt(252) * 100 };
  const MET = [
    { k: "pe", n: "本益比", hi: false, g: s => s.pe > 0 ? s.pe : null, d: 1, w: ["估值偏低", "估值偏高"] },
    { k: "pb", n: "股價淨值比", hi: false, g: s => s.pb > 0 ? s.pb : null, d: 2, w: ["估值偏低", "估值偏高"] },
    { k: "dy", n: "殖利率 %", hi: true, g: s => s.dy, d: 2, w: ["領先", "落後"] },
    { k: "roe", n: "ROE %（估）", hi: true, g: s => s.roe, d: 1, w: ["領先", "落後"] },
    { k: "gm", n: "毛利率 %", hi: true, g: s => s.gm, d: 1, w: ["領先", "落後"] },
    { k: "om", n: "營業利益率 %", hi: true, g: s => s.om, d: 1, w: ["領先", "落後"] },
    { k: "rv", n: "月營收年增 %", hi: true, g: s => s.rv, d: 1, w: ["領先", "落後"] },
    { k: "r20", n: "近 20 日漲跌 %", hi: true, g: r20, d: 1, w: ["相對強勢", "相對弱勢"] },
    { k: "vol", n: "30 日年化波動 %", hi: false, g: vol30, d: 1, w: ["波動小", "波動大"] }];
  const CACHE = new WeakMap();
  function peers(ALL) {
    let c = CACHE.get(ALL); if (c) return c;
    const base = ALL.filter(s => !s.stale && s.pct != null && !/^00/.test(s.c)), by = {};
    c = { mkt: {}, ind: {} };
    MET.forEach(m => c.mkt[m.k] = base.map(m.g).filter(num).sort((a, b) => a - b));
    base.forEach(s => { if (s.ind) (by[s.ind] = by[s.ind] || []).push(s) });
    Object.keys(by).forEach(k => { if (by[k].length >= 5) { c.ind[k] = {}; MET.forEach(m => c.ind[k][m.k] = by[k].map(m.g).filter(num)) } });
    CACHE.set(ALL, c); return c;
  }
  const NAMES = { trend: "趨勢", momentum: "動能與過熱", volume: "量能", chips: "籌碼", valuation: "估值", growth: "獲利與成長" };
  const W = { trend: .25, momentum: .15, volume: .10, chips: .15, valuation: .15, growth: .20 };

  function judge(s, ALL) {
    const P = peers(ALL), D = {}, R = [];
    const im = k => { const a = s.ind && P.ind[s.ind]; return a ? med(a[k]) : null }, mm = k => med(P.mkt[k]);
    const ref = k => { const a = im(k); return a != null ? [a, "同業"] : [mm(k), "全市場"] };
    const add = (d, t, sc) => (D[d] = D[d] || []).push({ t, s: sc });
    // 趨勢
    if (num(s.ma20)) { const a = s.close > s.ma20; add("trend", `收盤 ${f(s.close, 2)} ${a ? "站上" : "跌破"} 20 日線（${f(s.ma20, 2)}）`, a ? 1 : -1) }
    if (num(s.ma60)) { const a = s.close > s.ma60; add("trend", `收盤 ${a ? "站上" : "跌破"} 60 日線（${f(s.ma60, 2)}）`, a ? 1 : -1) }
    if ([s.ma5, s.ma20, s.ma60].every(num)) {
      if (s.ma5 > s.ma20 && s.ma20 > s.ma60) add("trend", "均線多頭排列（5＞20＞60）", 1);
      else if (s.ma5 < s.ma20 && s.ma20 < s.ma60) add("trend", "均線空頭排列（5＜20＜60）", -1);
      else add("trend", "均線糾結，方向未明", 0);
    }
    if (num(s.dif)) add("trend", s.dif > 0 ? "MACD 的 DIF 在零軸之上（中期偏多）" : "MACD 的 DIF 在零軸之下（中期偏空）", s.dif > 0 ? 1 : -1);
    if (num(s.osc)) add("trend", s.osc > 0 ? "MACD 柱狀體為正（多方動能）" : "MACD 柱狀體為負（空方動能）", s.osc > 0 ? 1 : -1);
    if (s.mx) add("trend", "MACD 今日黃金交叉（DIF 上穿訊號線）", 1);
    // 動能
    if (num(s.rsi)) { const r = s.rsi;
      if (r >= 80) add("momentum", `RSI ${f(r)}，嚴重過熱，追價風險高`, -1);
      else if (r >= 70) add("momentum", `RSI ${f(r)}，進入偏熱區`, 0);
      else if (r >= 55) add("momentum", `RSI ${f(r)}，動能偏強`, 1);
      else if (r >= 40) add("momentum", `RSI ${f(r)}，動能中性`, 0);
      else if (r >= 30) add("momentum", `RSI ${f(r)}，動能偏弱`, -1);
      else add("momentum", `RSI ${f(r)}，處於超賣區，可能出現技術性反彈，但要觀察趨勢是否止跌`, 0) }
    if (num(s.k) && num(s.d)) {
      if (s.kx) add("momentum", "KD 今日黃金交叉", 1); else add("momentum", `K ${f(s.k, 0)} ${s.k >= s.d ? "＞" : "＜"} D ${f(s.d, 0)}`, s.k >= s.d ? 1 : -1);
      if (s.k >= 85) add("momentum", `K 值 ${f(s.k, 0)}，位於過熱區`, -1); else if (s.k <= 20) add("momentum", `K 值 ${f(s.k, 0)}，位於低檔區`, 0) }
    if (num(s.bp)) {
      if (s.bp > 1) add("momentum", "突破布林上軌：強勢，但短線容易過熱回檔", 0);
      else if (s.bp < 0) add("momentum", "跌破布林下軌：弱勢，留意是否止跌", -1);
      else add("momentum", `位於布林通道中軌${s.bp >= .5 ? "之上" : "之下"}（%B ${f(s.bp, 2)}）`, s.bp >= .5 ? 1 : -1) }
    if (num(s.bw) && s.bw <= 8) add("momentum", `布林帶寬僅 ${f(s.bw)}%，波動收斂，可能醞釀突破，方向要等確認`, null);
    // 量能
    if (num(s.vr)) { const up = s.pct > 0;
      if (s.vr >= 2) add("volume", `量比 ${f(s.vr, 2)}，爆量${up ? "上漲（買盤積極）" : "下跌（賣壓沉重）"}`, up ? 1 : -1);
      else if (s.vr >= 1.2) add("volume", `量比 ${f(s.vr, 2)}，量能放大且${up ? "收漲" : "收跌"}`, up ? 1 : -1);
      else if (s.vr < .6) add("volume", `量比 ${f(s.vr, 2)}，量能萎縮，市場關注度低`, 0);
      else add("volume", `量比 ${f(s.vr, 2)}，量能正常`, 0) }
    // 籌碼（上市）
    if (s.fs != null) {
      if (s.fs >= 3) add("chips", `外資連續買超 ${s.fs} 天`, 1); else if (num(s.fb) && s.fb < 0) add("chips", `外資今日賣超 ${Math.abs(s.fb).toLocaleString()} 張`, -1); else add("chips", `外資連買 ${s.fs} 天`, 0);
      if (num(s.f5)) add("chips", `外資近 5 日合計${s.f5 >= 0 ? "買超" : "賣超"} ${Math.abs(s.f5).toLocaleString()} 張`, s.f5 > 0 ? 1 : s.f5 < 0 ? -1 : 0);
      if (s.ts >= 2) add("chips", `投信連續買超 ${s.ts} 天（有法人認養跡象）`, 1) }
    // 估值
    if (num(s.pe) && s.pe > 0) { const [m, w] = ref("pe");
      if (m) { const r = s.pe / m; add("valuation", `本益比 ${f(s.pe)}，${r < .8 ? "低於" : r > 1.3 ? "高於" : "接近"}${w}中位數 ${f(m)}`, r < .8 ? 1 : r > 1.3 ? -1 : 0) } else add("valuation", `本益比 ${f(s.pe)}`, 0);
      if (s.pe > 40) add("valuation", "本益比超過 40，估值偏高，需要高成長支撐", -1);
    } else add("valuation", "沒有本益比（可能近四季虧損或資料缺漏）", num(s.pb) || num(s.dy) ? -1 : null);
    if (num(s.pb) && s.pb > 0) { const [m, w] = ref("pb");
      if (m) { const r = s.pb / m; add("valuation", `股價淨值比 ${f(s.pb, 2)}，${r < .8 ? "低於" : r > 1.3 ? "高於" : "接近"}${w}中位數 ${f(m, 2)}`, r < .8 ? 1 : r > 1.3 ? -1 : 0) } }
    if (num(s.dy)) {
      if (s.dy >= 4) add("valuation", `殖利率 ${f(s.dy, 2)}%，股息率偏高`, 1); else if (s.dy === 0) add("valuation", "殖利率為 0（無股利或資料缺漏）", 0); else add("valuation", `殖利率 ${f(s.dy, 2)}%`, 0);
      if (s.dy >= 8) add("valuation", "殖利率極高，請確認股利是否可持續（可能是股價大跌造成）", null) }
    // 獲利與成長
    if (num(s.eps)) add("growth", `最新一期 EPS ${f(s.eps, 2)}${s.eq ? `（${s.eq}）` : ""}`, s.eps > 0 ? 1 : -1);
    if (num(s.roe)) add("growth", `ROE（估算）${f(s.roe)}%`, s.roe >= 15 ? 1 : s.roe >= 8 ? 0 : -1);
    [["gm", "毛利率"], ["om", "營業利益率"]].forEach(([k, n]) => { if (num(s[k])) { const [m, w] = ref(k);
      if (m != null) add("growth", `${n} ${f(s[k])}%，${s[k] >= m ? "高於" : "低於"}${w}中位數 ${f(m)}%`, s[k] >= m ? 1 : -1); else add("growth", `${n} ${f(s[k])}%`, 0) } });
    if (num(s.rv)) add("growth", `月營收年增 ${f(s.rv)}%`, s.rv >= 20 ? 1 : s.rv < 0 ? -1 : 0);
    if (num(s.epsg)) add("growth", s.epsg >= 2 ? `連續 ${s.epsg} 年 EPS 成長` : s.epsg === 0 ? "最近一年 EPS 未成長" : `EPS 連續成長 ${s.epsg} 年`, s.epsg >= 2 ? 1 : s.epsg === 0 ? -1 : 0);
    if (num(s.dyrs)) add("growth", s.dyrs >= 5 ? `連續配息 ${s.dyrs} 年，配息穩定` : s.dyrs === 0 ? "近年沒有配息紀錄" : `連續配息 ${s.dyrs} 年`, s.dyrs >= 5 ? 1 : s.dyrs === 0 ? -1 : 0);
    // 風險標記
    let pen = 0;
    if (s.evp) { R.push("處置股：撮合時間拉長、可能需預收款券，流動性與波動風險高"); pen += 15 }
    if (s.evn) { R.push("注意股：近期交易出現異常，留意波動"); pen += 8 }
    if (num(s.vol) && s.vol / 1000 < 500) { R.push(`成交量僅約 ${Math.round(s.vol / 1000).toLocaleString()} 張，流動性偏低`); pen += 5 }
    const v30 = vol30(s); if (num(v30) && v30 > 60) { R.push(`近 30 日年化波動約 ${f(v30, 0)}%，價格起伏大`); pen += 5 }
    if (num(s.rsi) && (s.rsi >= 80 || (num(s.bp) && s.bp > 1 && num(s.k) && s.k >= 85))) R.push("短線過熱：多項指標同時處於高檔，追高風險升高");
    (s.ev || []).filter(t => /除權息|法說/.test(t)).forEach(t => R.push(`事件提醒：${t}`));
    // 各面向分數
    const dims = Object.keys(NAMES).map(k => { const it = D[k] || [], v = it.filter(x => x.s != null).map(x => x.s);
      return { k, name: NAMES[k], w: W[k], items: it, score: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null } });
    const wavg = ks => { let a = 0, b = 0; dims.filter(d => ks.includes(d.k) && d.score != null).forEach(d => { a += d.score * d.w; b += d.w }); return b ? a / b : null };
    const tech = wavg(["trend", "momentum", "volume", "chips"]), fund = wavg(["valuation", "growth"]), all = wavg(Object.keys(NAMES));
    const have = dims.filter(d => d.score != null).length;
    const score = have < 3 ? null : Math.max(0, Math.min(100, Math.round(50 + 50 * (all || 0) - pen)));
    const tone = score == null ? ["資料不足", "#64748b"] : score >= 68 ? ["偏多", "#ef4444"] : score >= 56 ? ["中性偏多", "#f59e0b"] : score >= 44 ? ["中性", "#64748b"] : score >= 32 ? ["中性偏空", "#14b8a6"] : ["偏弱", "#10b981"];
    const lab = x => x == null ? "資料不足" : x >= .25 ? "偏強" : x <= -.25 ? "偏弱" : "中性";
    // 對比表
    const cmp = MET.map(m => { const v = m.g(s), a = P.mkt[m.k]; if (!num(v) || !a.length) return null;
      const p = a.filter(x => x <= v).length / a.length * 100, good = m.hi ? p : 100 - p;
      return { n: m.n, v: f(v, m.d), im: (() => { const x = im(m.k); return x == null ? "–" : f(x, m.d) })(), mm: f(mm(m.k), m.d), p: Math.round(p), good,
        j: good >= 75 ? m.w[0] : good <= 25 ? m.w[1] : "中等", up: good >= 75, dn: good <= 25 };
    }).filter(Boolean);
    // 建議
    const sug = [], T = tech, F = fund;
    if (T != null && F != null) {
      if (T >= .25 && F >= .25) sug.push("技術面與基本面都偏強，可列入重點觀察名單。進場節奏要看是否過熱，可留意回測均線時的量價表現。");
      else if (T >= .25 && F < .25) sug.push("走勢與資金面偏強，但估值或獲利的支撐一般，屬於「動能型」。若參與，要有明確的停損點，並留意趨勢轉弱訊號。");
      else if (T < .25 && T > -.25 && F >= .25) sug.push("基本面條件不錯，但技術面尚未轉強。可等股價站回 20 日線、MACD 或 KD 轉強後再評估。");
      else if (T <= -.25 && F >= .25) sug.push("體質條件尚可，但目前趨勢偏弱，逆勢承接的風險高，建議等止跌訊號再觀察。");
      else if (T <= -.25 && F <= -.25) sug.push("技術面與基本面都偏弱，多數條件不支持現在介入，以觀望為主。");
      else sug.push("多空訊號互有高低，沒有明顯優勢，建議再搭配產業趨勢與自己的投資期間判斷。");
    } else if (T != null) sug.push("缺少基本面資料，只能從技術面判斷：" + (T >= .25 ? "技術面偏強。" : T <= -.25 ? "技術面偏弱。" : "技術面中性。"));
    if (s.evp) sug.push("這檔是處置股，波動與流動性風險明顯，一般不建議以短線追價的方式操作。");
    if (R.some(x => /短線過熱/.test(x))) sug.push("短線指標過熱，追高風險較高，可等拉回均線或量縮整理後再評估。");
    const adv = cmp.filter(c => c.up).map(c => c.n), dis = cmp.filter(c => c.dn).map(c => c.n);
    if (adv.length) sug.push(`相對優勢：${adv.slice(0, 4).join("、")}（在全市場排名前 25%）。`);
    if (dis.length) sug.push(`相對弱點：${dis.slice(0, 4).join("、")}（在全市場排名後 25%）。`);
    const lv = []; if (num(s.ma20)) lv.push(`20 日線 ${f(s.ma20, 2)}（短線支撐／壓力）`); if (num(s.ma60)) lv.push(`60 日線 ${f(s.ma60, 2)}（中期趨勢線）`);
    if (num(s.bw) && num(s.ma20)) { const sd = s.bw * s.ma20 / 400; lv.push(`布林上軌約 ${f(s.ma20 + 2 * sd, 2)}、下軌約 ${f(s.ma20 - 2 * sd, 2)}`) }
    if (lv.length) sug.push("可關注的價位：" + lv.join("；") + "。");
    if (num(s.ma60) && s.close > s.ma60) sug.push("若收盤跌破 60 日線且 MACD 柱狀體轉負，代表趨勢轉弱的訊號增加。");
    if (s.fs == null) sug.push("這檔沒有三大法人資料（法人資料目前僅含上市股票），籌碼面未納入評分。");
    return { score, tone, dims, R, tech: lab(T), fund: lab(F), cmp, sug, base: s.ind && P.ind[s.ind] ? `同業（${s.ind}）` : "全市場" };
  }

  function renderJudge(s, ALL) {
    let J; try { J = judge(s, ALL) } catch (e) { return `<div class="jnote">診斷失敗：${esc(e.message)}</div>` }
    const bar = d => { const v = d.score, w = Math.abs(v) * 50; return `<div class="jbar"><i style="left:${v >= 0 ? 50 : 50 - w}%;width:${w}%;background:${v >= 0 ? "var(--up)" : "var(--dn)"}"></i></div>` };
    const dimH = J.dims.map(d => `<details class="jdet"><summary><span>${d.name}</span>${d.score == null ? '<span class="meta">資料不足</span>' : bar(d)}<span style="text-align:right">${d.score == null ? "–" : (d.score > 0 ? "+" : "") + d.score.toFixed(2)}</span></summary>
      <ul>${d.items.map(x => `<li class="${x.s > 0 ? "p" : x.s < 0 ? "n" : ""}">${esc(x.t)}</li>`).join("") || "<li>沒有可用資料</li>"}</ul></details>`).join("");
    const rows = J.cmp.map(c => `<tr><td>${c.n}</td><td><b>${c.v}</b></td><td>${c.im}</td><td>${c.mm}</td><td>前 ${100 - c.p < 1 ? 1 : 100 - c.p}%</td><td class="${c.up ? "up" : c.dn ? "dn" : ""}">${c.j}</td></tr>`).join("");
    return `<div class="jbox"><div class="jh"><div class="jscore" style="background:${J.tone[1]}">${J.score == null ? "–" : J.score}</div>
      <div><b>綜合判斷：${J.tone[0]}${J.score == null ? "（可用的資料面向不足 3 個，不評分）" : ""}</b><div class="meta">技術與資金面 ${J.tech}・基本面 ${J.fund}・風險標記 ${J.R.length} 項・比較基準：${esc(J.base)}</div></div></div>
      <h5>各面向評分（點開看依據；紅＝偏多、綠＝偏空）</h5>${dimH}
      ${J.R.length ? `<h5>風險與事件提醒</h5><ul class="jsug">${J.R.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      <h5>觀察重點與建議</h5><ul class="jsug">${J.sug.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <h5>與同業、全市場對比</h5><div class="jtbl"><table><tr><th>指標</th><th>本檔</th><th>同業中位數</th><th>全市場中位數</th><th>市場排名</th><th>判讀</th></tr>${rows}</table></div>
      <div class="jnote">⚠ 以上是依固定規則對目前資料做的統計描述與比較，不是對未來漲跌的預測，也不構成買賣建議。評分權重和門檻是簡化設定，資料可能有延遲或缺漏（例如 KD 以收盤價近似、ROE 為估算），請搭配自己的研究與風險承受度判斷。</div></div>`;
  }
  window.judge = judge; window.renderJudge = renderJudge;
})();

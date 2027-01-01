/* 線圖技術訊號（2027-01-01 依技術分析影片學習筆記新增）
   輸入 rows = [[日期, 收盤, 成交股數], ...]（舊→新），只有收盤+量、沒有 OHLC，
   所以影線/蠟燭型態/真跳空/真 ATR 做不了；KD、支撐壓力、型態一律是收盤價近似，判讀時已標明。
   techSignals(rows) 回傳 {signals:[{cat,name,bias,detail}], support, resistance, score}
   bias: +1 偏多 / 0 中性或警戒 / -1 偏空。renderTech(rows) 回傳 HTML 面板。
   規則來源見學習筆記：位置+確認才算訊號、背離只是預警、鈍化不逆勢、突破要量與回測守住。 */
(function (root) {
  const num = x => typeof x === "number" && isFinite(x);
  const f = (x, d = 1) => num(x) ? x.toFixed(d) : "–";
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const maArr = (cl, n) => cl.map((_, i) => i + 1 < n ? null : avg(cl.slice(i + 1 - n, i + 1)));
  const emaArr = (a, n) => { const k = 2 / (n + 1); let e = null; return a.map(v => e = e == null ? v : v * k + e * (1 - k)) };
  function rsiArr(cl, n = 14) { // Wilder 平滑（影片：自算須用指數平滑+暖機期；與 fetch_data 簡單版略有出入）
    const out = new Array(cl.length).fill(null); if (cl.length <= n) return out;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = cl[i] - cl[i - 1]; if (d > 0) g += d; else l -= d }
    g /= n; l /= n; out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < cl.length; i++) { const d = cl[i] - cl[i - 1];
      g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l) }
    return out;
  }
  function kdArr(cl) { // 收盤價近似 RSV（無高低價），與圖表副圖同一算法
    let k = 50, d = 50; const K = [], D = [];
    for (let i = 0; i < cl.length; i++) {
      if (i >= 8) { const w = cl.slice(i - 8, i + 1), lo = Math.min(...w), hi = Math.max(...w),
        r = hi === lo ? 50 : (cl[i] - lo) / (hi - lo) * 100; k = k * 2 / 3 + r / 3; d = d * 2 / 3 + k / 3 }
      K.push(k); D.push(d) }
    return [K, D];
  }
  function bollArr(cl) { const U = [], L = [], BW = [], BP = [];
    cl.forEach((_, i) => { if (i < 19) { U.push(null); L.push(null); BW.push(null); BP.push(null); return }
      const w = cl.slice(i - 19, i + 1), m = avg(w), sd = Math.sqrt(avg(w.map(v => (v - m) ** 2)));
      U.push(m + 2 * sd); L.push(m - 2 * sd); BW.push(m ? 4 * sd / m * 100 : null);
      BP.push(sd ? (cl[i] - (m - 2 * sd)) / (4 * sd) : .5) });
    return { U, L, BW, BP };
  }
  // 波段轉折點：左右各 w 根內為最高/最低收盤（收盤基準近似）
  function swings(cl, w = 5) { const H = [], L = [];
    for (let i = w; i < cl.length - w; i++) { const seg = cl.slice(i - w, i + w + 1);
      if (cl[i] === Math.max(...seg)) H.push(i); if (cl[i] === Math.min(...seg)) L.push(i) }
    return { H, L };
  }
  const pctile = (arr, v) => { const a = arr.filter(num); return a.length ? a.filter(x => x <= v).length / a.length * 100 : null };

  function techSignals(rows) {
    const S = [], add = (cat, name, bias, detail) => S.push({ cat, name, bias, detail });
    if (!rows || rows.length < 25) return { signals: S, support: null, resistance: null, score: null };
    const cl = rows.map(r => r[1]), vo = rows.map(r => r[2] || 0), n = cl.length, last = n - 1, px = cl[last];
    const ma5 = maArr(cl, 5), ma20 = maArr(cl, 20), ma60 = maArr(cl, 60);
    const pct1 = last > 0 ? (px / cl[last - 1] - 1) * 100 : 0;

    /* ── 均線（影片共識：均線=平均成本；上揚均線回測是支撐、下彎反彈是壓力；乖離過大如橡皮筋） ── */
    if (num(ma20[last])) { const dev = (px / ma20[last] - 1) * 100;
      if (dev > 12) add("均線", "月線乖離過大", -1, `乖離 +${f(dev)}%（>12%），橡皮筋拉滿、追高風險高，等拉回月線附近`);
      else if (dev > 8) add("均線", "月線乖離偏大", 0, `乖離 +${f(dev)}%（8–12%），位置偏熱、不追`);
      else if (dev >= 5) add("均線", "站上月線但乖離偏大", 0, `乖離 +${f(dev)}%（5–8%），趨勢偏多但位置不便宜、等拉回再看`);
      else if (dev >= 0) add("均線", "站上月線且乖離溫和", 1, `乖離 +${f(dev)}%，在月線上方且未過熱`);
      else if (dev >= -8) add("均線", "月線下方", -1, `乖離 ${f(dev)}%，月線下多數人套牢、反彈遇解套賣壓`);
      else add("均線", "月線乖離過大（下）", 0, `乖離 ${f(dev)}%（<-8%），跌深可能反彈但趨勢未轉、勿接刀`); }
    if ([ma5[last], ma20[last], ma60[last]].every(num)) {
      const spread = (Math.max(ma5[last], ma20[last], ma60[last]) - Math.min(ma5[last], ma20[last], ma60[last])) / px * 100;
      if (spread < 2) add("均線", "均線糾結", 0, `5/20/60 日線最大差距僅 ${f(spread, 2)}%（<2%），方向未明、等帶量表態，糾結處突破方向才算數`); }
    if (num(ma20[last]) && num(ma20[last - 5])) { const sl = (ma20[last] / ma20[last - 5] - 1) * 100;
      add("均線", "月線斜率", sl > .3 ? 1 : sl < -.3 ? -1 : 0,
        `月線近 5 日 ${sl >= 0 ? "+" : ""}${f(sl, 2)}%，${sl > .3 ? "上揚、回測月線偏支撐" : sl < -.3 ? "下彎、反彈觸月線偏壓力" : "走平、方向未明"}`); }
    for (let i = last; i > Math.max(0, last - 5); i--) {
      if (num(ma5[i]) && num(ma20[i]) && num(ma5[i - 1]) && num(ma20[i - 1])) {
        if (ma5[i - 1] <= ma20[i - 1] && ma5[i] > ma20[i]) { add("均線", "5日線上穿月線", 1, `${last - i === 0 ? "今日" : (last - i) + " 日前"}黃金交叉，短線轉強（須量配合、盤整盤易被巴）`); break }
        if (ma5[i - 1] >= ma20[i - 1] && ma5[i] < ma20[i]) { add("均線", "5日線下穿月線", -1, `${last - i === 0 ? "今日" : (last - i) + " 日前"}死亡交叉，短線轉弱`); break } } }

    /* ── 量價（影片共識：量相對判讀、無固定門檻；價漲量縮雙面不可單獨當保證） ── */
    const v5 = avg(vo.slice(-5)), v20 = avg(vo.slice(-20)), vr = vo.length > 5 && avg(vo.slice(-6, -1)) > 0 ? vo[last] / avg(vo.slice(-6, -1)) : null;
    const hi20 = Math.max(...cl.slice(-20)), lo20 = Math.min(...cl.slice(-20));
    if (num(vr)) {
      if (vr >= 2 && pct1 <= -3) add("量價", "爆量下跌", -1, `量比 ${f(vr)} 倍且收跌 ${f(pct1)}%，賣壓湧出（恐慌拋售或出貨），等量縮止穩`);
      else if (vr >= 2 && pct1 >= 3) add("量價", "爆量上漲", 1, `量比 ${f(vr)} 倍且收漲 +${f(pct1)}%，買盤積極；但爆量後隔日量縮價穩才算延續`);
      else if (vr < .6) add("量價", "量縮", 0, `量比 ${f(vr)} 倍，交投清淡、方向訊號可信度低`); }
    if (px >= hi20 * .999 && num(v5) && num(v20) && v5 < v20 * .8)
      add("量價", "價創20日高但量縮", 0, `收盤創 20 日新高，近 5 日均量卻只有 20 日均量的 ${f(v5 / v20 * 100, 0)}%：惜售續漲或後繼無力雙面解讀，不可單獨當買訊、等放量確認`);
    if (num(v5) && num(v20) && v5 < v20 * .6 && (hi20 - lo20) / px < .06)
      add("量價", "量縮整理", 0, `近 5 日均量 < 20 日均量 6 成且 20 日振幅 <6%，低波動整理中、等方向表態`);
    { // OBV 趨勢 vs 價格（量價背離近似）
      const obv = [0]; for (let i = 1; i < n; i++) obv.push(obv[i - 1] + (cl[i] > cl[i - 1] ? vo[i] : cl[i] < cl[i - 1] ? -vo[i] : 0));
      const w = Math.min(20, n - 1), dp = px / cl[last - w] - 1, dobv = obv[last] - obv[last - w];
      const scale = avg(vo.slice(-w)) * w || 1;
      if (dp > .03 && dobv < -scale * .2) add("量價", "OBV 背離", -1, `近 ${w} 日價格 +${f(dp * 100)}% 但 OBV 下降，漲勢量能未跟上、留意轉弱`);
      else if (dp < -.03 && dobv > scale * .2) add("量價", "OBV 背離（底）", 1, `近 ${w} 日價格 ${f(dp * 100)}% 但 OBV 上升，跌勢中有人承接、留意止跌`); }

    /* ── 突破/回測/假突破（影片共識：帶量破頸線才算完成；回測守住才進；2B 假突破+結構破壞判反轉） ── */
    { let brkI = -1, brkLv = null;
      for (let i = last; i > Math.max(20, last - 15); i--) {
        const prevHi = Math.max(...cl.slice(i - 20, i));
        if (cl[i] > prevHi) { brkI = i; brkLv = prevHi; break } }
      const hi60 = Math.max(...cl.slice(-Math.min(60, n)));
      if (brkI >= 0) { const ago = last - brkI, vAvg = avg(vo.slice(Math.max(0, brkI - 5), brkI)) || 1, vBrk = vo[brkI] / vAvg;
        const fellBack = cl.slice(brkI + 1, Math.min(n, brkI + 4)).some(v => v < brkLv);
        if (fellBack && px < brkLv) add("突破", "假突破（2B 前段）", -1,
          `${ago} 日前突破 20 日高 ${f(brkLv, 2)} 後 3 日內跌回下方，假突破成立；再跌破近期低點才算結構破壞、反轉確認`);
        else if (ago >= 2 && px >= brkLv && px <= brkLv * 1.03) add("突破", "突破後回測守住", 1,
          `${ago} 日前突破 ${f(brkLv, 2)}（突破量比 ${f(vBrk)} 倍），回測至突破位上方 ${f((px / brkLv - 1) * 100)}% 守住，角色互換支撐成立`);
        else add("突破", "突破20日新高", vBrk >= 1.5 ? 1 : 0,
          `${ago === 0 ? "今日" : ago + " 日前"}收盤突破前 20 日高 ${f(brkLv, 2)}，突破日量比 ${f(vBrk)} 倍${vBrk >= 1.5 ? "、量能確認" : "、量能未明顯放大，假突破風險較高、等回測"}`); }
      else if (px < hi60) add("突破", "距60日高點", 0,
        `距近 60 日收盤高點 ${f(hi60, 2)} 還差 ${f((1 - px / hi60) * 100)}%${px >= hi60 * .97 ? "，貼近壓力、突破須帶量" : px <= hi60 * .85 ? "，回撤較深" : ""}`); }

    /* ── MACD（影片共識：先看零軸方向、柱縮短是動能衰減先行訊號、盤整盤忽略交叉） ── */
    const e12 = emaArr(cl, 12), e26 = emaArr(cl, 26), dif = e12.map((v, i) => v - e26[i]), sig = emaArr(dif, 9), osc = dif.map((v, i) => v - sig[i]);
    { let shrink = 0; for (let i = last; i > 0 && Math.abs(osc[i]) < Math.abs(osc[i - 1]) && Math.sign(osc[i]) === Math.sign(osc[last]); i--) shrink++;
      add("MACD", "零軸位置", dif[last] > 0 ? 1 : -1, `DIF ${f(dif[last], 2)} 在零軸${dif[last] > 0 ? "上方、偏強勢" : "下方、偏弱勢"}（比單一交叉更重要）`);
      if (shrink >= 3) add("MACD", "柱連續縮短", osc[last] > 0 ? 0 : 1,
        `柱已連續 ${shrink} 日縮短，${osc[last] > 0 ? "多方力道洩氣、可能轉彎（早於死叉）" : "空方力道減弱、留意止跌"}`); }
    const sw = swings(cl.slice(-Math.min(90, n)), 5), off90 = n - Math.min(90, n);
    const divCheck = (ind, label) => { // 頂背離：價格波段高更高、指標高點更低；底背離鏡像
      const H = sw.H.map(i => i + off90), L = sw.L.map(i => i + off90);
      if (H.length >= 2) { const [a, b] = H.slice(-2);
        if (cl[b] > cl[a] * 1.015 && num(ind[a]) && num(ind[b]) && ind[b] < ind[a] - Math.abs(ind[a]) * .1 && last - b <= 15)
          add(label, "頂背離預警", 0, `價格波段高 ${f(cl[a], 2)}→${f(cl[b], 2)} 墊高，${label} 高點卻降低；背離只是預警，等跌破關鍵位/均線確認才算轉弱`) }
      if (L.length >= 2) { const [a, b] = L.slice(-2);
        if (cl[b] < cl[a] * .985 && num(ind[a]) && num(ind[b]) && ind[b] > ind[a] + Math.abs(ind[a]) * .1 && last - b <= 15)
          add(label, "底背離預警", 0, `價格波段低 ${f(cl[a], 2)}→${f(cl[b], 2)} 破底，${label} 低點卻墊高；賣壓減弱，等站回關鍵位確認`) } };
    divCheck(dif, "MACD");

    /* ── RSI（影片共識：70/30、50 多空分界、訊號在穿越回門檻時、鈍化不機械逆勢） ── */
    const rsi = rsiArr(cl);
    if (num(rsi[last])) { const r = rsi[last];
      let cross = null;
      for (let i = last; i > Math.max(0, last - 3); i--) if (num(rsi[i]) && num(rsi[i - 1])) {
        if (rsi[i - 1] >= 70 && rsi[i] < 70) cross = ["RSI 跌回 70 下方", -1, `RSI ${f(r)} 剛下穿 70，過熱轉弱確認（出場訊號在穿越回來時、不是進入超買時）`];
        if (rsi[i - 1] <= 30 && rsi[i] > 30) cross = ["RSI 站回 30 上方", 1, `RSI ${f(r)} 剛上穿 30，超賣反彈確認`]; }
      if (cross) add("RSI", cross[0], cross[1], cross[2]);
      else add("RSI", "RSI 位置", r >= 70 ? 0 : r <= 30 ? 0 : r > 50 ? 1 : -1,
        `RSI(14) ${f(r)}，${r >= 70 ? "超買區、可能鈍化續強，不機械摸頭，等跌回 70 下方" : r <= 30 ? "超賣區、可能鈍化續弱，不機械接刀，等站回 30 上方" : r > 50 ? "在 50 上方、多方占優" : "在 50 下方、空方占優"}`);
      divCheck(rsi, "RSI"); }

    /* ── KD 近似（影片關鍵規則：高檔鈍化抱緊等跌破 80、低檔鈍化不接刀） ── */
    const [K, D] = kdArr(cl);
    { let hi = 0; for (let i = last; i >= 0 && K[i] >= 80; i--) hi++;
      let lo = 0; for (let i = last; i >= 0 && K[i] <= 20; i--) lo++;
      if (hi >= 3) add("KD", "高檔鈍化", 1, `K=${f(K[last], 0)} 連續 ${hi} 日 ≥80，超強勢鈍化：不因超買賣出，等 K 明確跌破 80 再評估（收盤近似 KD）`);
      else if (lo >= 3) add("KD", "低檔鈍化", -1, `K=${f(K[last], 0)} 連續 ${lo} 日 ≤20，超弱勢鈍化：不因超賣接刀，可能續破底（收盤近似 KD）`);
      else if (K[last - 1] >= 80 && K[last] < 80) add("KD", "K 跌破 80", -1, `K 由高檔跌破 80（現 ${f(K[last], 0)}），強勢鈍化結束、轉弱警戒`);
      else add("KD", "KD 位置", K[last] >= D[last] ? 1 : -1, `K=${f(K[last], 0)}／D=${f(D[last], 0)}，K 在 D ${K[last] >= D[last] ? "上方" : "下方"}（收盤近似 KD，交叉時點可能差 1–2 日）`); }

    /* ── 布林（影片共識：擠壓只預示波動放大不預示方向；沿軌≠反轉；均值回歸等收回軌內） ── */
    const bb = bollArr(cl);
    if (num(bb.BW[last])) { const pc = pctile(bb.BW.slice(-120), bb.BW[last]);
      const expanding = num(bb.BW[last - 3]) && bb.BW[last] > bb.BW[last - 3] * 1.15;
      if (pc != null && pc <= 20 && !expanding) add("布林", "布林擠壓", 0,
        `帶寬 ${f(bb.BW[last])}% 位於近 120 日第 ${f(pc, 0)} 百分位（低波動擠壓），預示波動將放大但不預示方向，等帶量突破表態`);
      else if (expanding) add("布林", "布林擴張", px > ma20[last] ? 1 : -1,
        `帶寬 3 日內放大至 ${f(bb.BW[last])}%，價格在中軌${px > ma20[last] ? "上方、向上擴張" : "下方、向下擴張"}`);
      let walk = 0; for (let i = last; i >= 0 && num(bb.BP[i]) && bb.BP[i] > .9; i--) walk++;
      if (walk >= 3) add("布林", "沿上軌行走", 0, `%B 連續 ${walk} 日 >0.9 貼上軌，強勢但過熱；觸軌不等於反轉，等收盤跌回軌內或量縮再評估`); }

    /* ── 支撐壓力（影片共識：區域非單一價、觸及 3–4 次才重要、突破後角色互換） ── */
    let support = null, resistance = null;
    { const w130 = cl.slice(-Math.min(130, n)), s2 = swings(w130, 5), pts = [];
      s2.H.forEach(i => pts.push(w130[i])); s2.L.forEach(i => pts.push(w130[i]));
      const clusters = [];
      pts.sort((a, b) => a - b).forEach(p => { const c = clusters.find(c => Math.abs(p / c.lv - 1) <= .02);
        if (c) { c.lv = (c.lv * c.t + p) / (c.t + 1); c.t++ } else clusters.push({ lv: p, t: 1 }) });
      const strong = clusters.filter(c => c.t >= 2);
      const below = strong.filter(c => c.lv < px * .995).sort((a, b) => b.lv - a.lv)[0];
      const above = strong.filter(c => c.lv > px * 1.005).sort((a, b) => a.lv - b.lv)[0];
      if (below) { support = below; add("支撐壓力", "下方支撐區", 0,
        `約 ${f(below.lv, 2)}（±2% 區域，近 130 日波段點觸及 ${below.t} 次），距現價 ${f((1 - below.lv / px) * 100)}%${below.t >= 3 ? "，觸及 ≥3 次屬重要支撐" : ""}；收盤基準近似`) }
      if (above) { resistance = above; add("支撐壓力", "上方壓力區", 0,
        `約 ${f(above.lv, 2)}（±2% 區域，觸及 ${above.t} 次），距現價 ${f((above.lv / px - 1) * 100)}%${above.t >= 3 ? "，觸及 ≥3 次屬重要壓力" : ""}；帶量突破後角色互換為支撐`); } }

    /* ── 結構（HH/HL 多頭、LH/LL 空頭；頭頭高未底底高不算完整多頭） ── */
    { const H = sw.H.map(i => cl[i + off90]), L = sw.L.map(i => cl[i + off90]);
      if (H.length >= 2 && L.length >= 2) { const hh = H[H.length - 1] > H[H.length - 2], hl = L[L.length - 1] > L[L.length - 2];
        add("結構", hh && hl ? "頭頭高、底底高" : !hh && !hl ? "頭頭低、底底低" : "結構未明",
          hh && hl ? 1 : !hh && !hl ? -1 : 0,
          hh && hl ? "波段高低點同步墊高，多頭結構完整" : !hh && !hl ? "波段高低點同步下移，空頭結構" :
          `${hh ? "頭頭高但底未墊高" : "底底高但頭未過高"}，不算完整${hh ? "多" : "空"}頭，等另一邊確認`); }
      let streak = 0; const dir = Math.sign(pct1);
      for (let i = last; i > 0 && Math.sign(cl[i] - cl[i - 1]) === dir && dir !== 0; i--) streak++;
      if (streak >= 4) add("結構", dir > 0 ? "連漲" : "連跌", 0, `已連${dir > 0 ? "漲" : "跌"} ${streak} 日，短線${dir > 0 ? "過熱、追高風險" : "跌深、反彈可能但勿猜底"}`); }

    const scored = S.filter(s => s.bias !== 0);
    const score = scored.length ? scored.reduce((a, s) => a + s.bias, 0) / scored.length : 0;
    return { signals: S, support, resistance, score };
  }

  function renderTech(rows) {
    let T; try { T = techSignals(rows) } catch (e) { return "" }
    if (!T.signals.length) return "";
    const tone = T.score > .25 ? "偏多" : T.score < -.25 ? "偏空" : "中性";
    const li = s => `<li class="${s.bias > 0 ? "p" : s.bias < 0 ? "n" : ""}"><b>[${s.cat}] ${s.name}</b>：${s.detail}</li>`;
    return `<div class="jbox"><div class="jh"><div><b>線圖技術訊號：${tone}</b>
      <div class="meta">依技術分析影片學習規則、以收盤＋成交量序列判斷（無 OHLC，KD／支撐壓力為收盤近似）；不計入上方綜合評分；未開「還原權息」時，除權息前後的訊號會失真</div></div></div>
      <ul class="jsug">${T.signals.map(li).join("")}</ul>
      <div class="jnote">判讀原則：型態與指標單獨不算訊號，要「位置＋確認」；背離只是預警、等價格確認；鈍化不逆勢；突破要帶量且回測守住。停損與部位：單筆風險控制在帳戶 0.5–1%（上限 2%），股數＝（帳戶×風險%）÷（進場−停損），風險報酬比至少 1:2。</div></div>`;
  }
  root.techSignals = techSignals; root.renderTech = renderTech;
})(typeof window !== "undefined" ? window : globalThis);

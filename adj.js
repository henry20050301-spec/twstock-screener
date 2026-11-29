/* 歷史資料接合與還原權息（網頁與 Node 共用）
   mergeHistory(long, recent)：把每週更新的長期歷史（hist_long.json）和每天更新的 history.json 接成同一份
   applyAdj(H, ADJ, on)：on=true 把收盤價換成還原權息價，false 換回原始收盤價（原始值保存在 d[i][3]） */
(function (root) {
  function mergeHistory(long, recent) {
    const H = {}, ADJ = {};
    const dates = long && long.dates ? long.dates : [], lastLong = dates.length ? dates[dates.length - 1] : "";
    if (long && long.s) for (const c in long.s) {
      const s = long.s[c], d = [];
      for (let i = 0; i < dates.length; i++) if (s.c[i] != null) d.push([dates[i], s.c[i] / 100, (s.v[i] || 0) * 1000]);
      H[c] = { n: s.n, m: s.m, d };
      if (s.r && s.r.length) ADJ[c] = s.r;
    }
    for (const c in recent || {}) {
      const rd = recent[c], inLong = !!H[c];
      if (!inLong) H[c] = { n: rd.n, m: rd.m, d: [] }; else { H[c].n = rd.n; H[c].m = rd.m }
      const d = H[c].d, last = d.length ? d[d.length - 1][0] : "";
      for (const row of rd.d) if (row[0] > (inLong ? lastLong : "") && row[0] > last) d.push(row.slice(0, 3));
    }
    return { H, ADJ, asof: lastLong, hasLong: dates.length > 0 };
  }
  function applyAdj(H, ADJ, on) {
    for (const c in ADJ) {
      const h = H[c]; if (!h) continue;
      const ev = ADJ[c], d = h.d; let k = 0;
      for (let i = 0; i < d.length; i++) {
        if (d[i][3] == null) d[i][3] = d[i][1];
        while (k + 1 < ev.length && ev[k + 1][0] <= d[i][0]) k++;
        d[i][1] = on ? +(d[i][3] * ev[k][1]).toFixed(4) : d[i][3];
      }
    }
  }
  root.mergeHistory = mergeHistory; root.applyAdj = applyAdj;
})(typeof window !== "undefined" ? window : globalThis);

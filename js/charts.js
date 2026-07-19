/* ============================================================
   DealDex — charts.js
   Tiny dependency-free canvas charts (line + bar) for market
   dashboards. Handles retina scaling and dark theme.
   ============================================================ */

const Charts = (() => {
  const COLORS = ['#2dd4bf', '#818cf8', '#fbbf24', '#f87171', '#4ade80', '#f472b6', '#38bdf8', '#fb923c'];

  function prep(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 600;
    const h = rect.height || 220;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    return { ctx, w, h };
  }

  function niceScale(min, max) {
    if (min === max) { min -= 1; max += 1; }
    const pad = (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  }

  function fmt(n) {
    if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'k';
    return Math.abs(n) < 10 && n % 1 !== 0 ? n.toFixed(2) : String(Math.round(n * 100) / 100);
  }

  /**
   * Multi-series time line chart.
   * series: [{ label, points: [{x: Date|string, y: number}] }]
   */
  function line(canvas, series) {
    const { ctx, w, h } = prep(canvas);
    const padL = 46, padR = 12, padT = 26, padB = 26;
    ctx.clearRect(0, 0, w, h);

    const all = series.flatMap((s) => s.points);
    if (!all.length) return empty(ctx, w, h);

    const xs = all.map((p) => +new Date(p.x));
    const ys = all.map((p) => p.y);
    let xMin = Math.min(...xs), xMax = Math.max(...xs);
    if (xMin === xMax) { xMin -= 86400000; xMax += 86400000; }
    const { min: yMin, max: yMax } = niceScale(Math.min(...ys), Math.max(...ys));

    const X = (v) => padL + ((v - xMin) / (xMax - xMin)) * (w - padL - padR);
    const Y = (v) => h - padB - ((v - yMin) / (yMax - yMin)) * (h - padT - padB);

    // grid + y labels
    ctx.strokeStyle = 'rgba(51,65,85,0.6)';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px sans-serif';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const v = yMin + (i / 4) * (yMax - yMin);
      const y = Y(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillText(fmt(v), 4, y + 4);
    }
    // x labels (first / mid / last)
    const dateLbl = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
    ctx.textAlign = 'center';
    ctx.fillText(dateLbl(xMin), padL + 20, h - 8);
    ctx.fillText(dateLbl((xMin + xMax) / 2), (padL + w - padR) / 2, h - 8);
    ctx.fillText(dateLbl(xMax), w - padR - 24, h - 8);
    ctx.textAlign = 'left';

    // series
    series.forEach((s, si) => {
      const pts = [...s.points].sort((a, b) => +new Date(a.x) - +new Date(b.x));
      const c = COLORS[si % COLORS.length];
      ctx.strokeStyle = c;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = X(+new Date(p.x)), y = Y(p.y);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
      ctx.fillStyle = c;
      pts.forEach((p) => {
        ctx.beginPath();
        ctx.arc(X(+new Date(p.x)), Y(p.y), 3, 0, Math.PI * 2);
        ctx.fill();
      });
    });

    // legend
    let lx = padL;
    series.forEach((s, si) => {
      const c = COLORS[si % COLORS.length];
      ctx.fillStyle = c;
      ctx.fillRect(lx, 8, 10, 10);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11.5px sans-serif';
      ctx.fillText(s.label, lx + 14, 17);
      lx += 20 + ctx.measureText(s.label).width + 14;
    });
  }

  /** Simple bar chart. items: [{label, value}] */
  function bar(canvas, items) {
    const { ctx, w, h } = prep(canvas);
    const padL = 46, padR = 12, padT = 14, padB = 40;
    ctx.clearRect(0, 0, w, h);
    if (!items.length) return empty(ctx, w, h);

    const { min: yMin, max: yMax } = niceScale(Math.min(0, ...items.map((i) => i.value)), Math.max(...items.map((i) => i.value)));
    const Y = (v) => h - padB - ((v - yMin) / (yMax - yMin)) * (h - padT - padB);

    ctx.strokeStyle = 'rgba(51,65,85,0.6)';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px sans-serif';
    for (let i = 0; i <= 4; i++) {
      const v = yMin + (i / 4) * (yMax - yMin);
      const y = Y(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillText(fmt(v), 4, y + 4);
    }

    const bw = Math.min(56, ((w - padL - padR) / items.length) * 0.62);
    items.forEach((it, i) => {
      const cx = padL + ((i + 0.5) / items.length) * (w - padL - padR);
      ctx.fillStyle = COLORS[i % COLORS.length];
      const y0 = Y(Math.max(0, yMin)), y1 = Y(it.value);
      ctx.beginPath();
      ctx.roundRect(cx - bw / 2, Math.min(y0, y1), bw, Math.abs(y0 - y1) || 2, 4);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      const lbl = it.label.length > 12 ? it.label.slice(0, 11) + '…' : it.label;
      ctx.fillText(lbl, cx, h - 22);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(fmt(it.value), cx, Math.min(y0, y1) - 5);
      ctx.textAlign = 'left';
    });
  }

  function empty(ctx, w, h) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No data yet — add time-stamped stats to see charts.', w / 2, h / 2);
    ctx.textAlign = 'left';
  }

  return { line, bar, COLORS };
})();

{
// ============================================================ datos y utilidades
const M = window.MACRO, S = M.series;
const L = d3.formatLocale({decimal: ",", thousands: ".", grouping: [3], currency: ["$", ""]});
const FMT = {0: L.format(",.0f"), 1: L.format(",.1f"), 2: L.format(",.2f")};
const num = (v, n = 1) => v == null || isNaN(v) ? "–" : FMT[n](v);
const sgn = (v, n = 1) => v == null || isNaN(v) ? "–" : (v > 0 ? "+" : "") + num(v, n);
const P = d3.utcParse("%Y-%m-%d");
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const STEP = {D: 1, M: 30.4, Q: 91.3, S: 182.6, A: 365};
const DAY = 864e5;
function fd(d, f) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (f === "Q") return ["I", "II", "III", "IV"][(m / 3) | 0] + "-T " + y;
  if (f === "D") return d.getUTCDate() + " " + MES[m] + " " + y;
  if (f === "A") return "" + y;
  if (f === "S") return (m < 6 ? "1er" : "2do") + " sem. " + y;
  return MES[m] + "-" + y;
}
const C = i => `var(--s${i + 1})`;
function ser(k) { const s = S[k]; if (!s.p) s.p = s.data.map(([d, v]) => [P(d), v]); return s; }
// etiquetas de deuda (anuales y trimestrales) -> fecha de cierre
function debtDate(lab) {
  if (/^\d{4}$/.test(lab)) return new Date(Date.UTC(+lab, 11, 31));
  const y = +lab.slice(-4), q = {"1er": 2, "2do": 5, "3er": 8, "4to": 11}[lab.split(".")[0]];
  return new Date(Date.UTC(y, q + 1, 0));
}
const debtLab = lab => /^\d{4}$/.test(lab) ? lab : ({"1er": "I", "2do": "II", "3er": "III", "4to": "IV"}[lab.split(".")[0]] + "-T " + lab.slice(-4));
const el = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

const FX = M.fx_band.map(r => [P(r[0]), r[1], r[2], r[3]]);
const CONTRIB = M.contrib.map(r => ({...r, d: P(r.d)}));
const IBIF = M.ibif.map(r => ({...r, d: P(r.d)}));
const BOP = M.bop.map(r => ({...r, d: P(r.d)}));
const ROLL = M.fis_roll.map(r => ({...r, d: P(r.d)}));
const FIS = M.fis_annual;
const DMIN = P("2016-01-01");
const DMAX = d3.max([...Object.values(S).filter(s => /^\d{4}-/.test(s.last)).map(s => P(s.last)), FX.at(-1)[0]]);

// ============================================================ estado
const PRESETS = [["2017–hoy", "2017-01-01"], ["2020–hoy", "2020-01-01"], ["2023–hoy", "2023-01-01"], ["Último año", null]];
const SECTORS = [["all", "Todos"], ["real", "Sector real"], ["social", "Empleo y pobreza"], ["precios", "Precios y moneda"], ["fiscal", "Sector público"], ["externo", "Sector externo"], ["riesgos", "Riesgos"]];
const st = {from: null, to: DMAX, preset: 1, sector: "all", focus: null, drill: {contrib: false, fis: null, bop: false}, off: {tcr: new Set(["itcr_cn", "itcr_eu"])}};
function presetFrom(i) { const p = PRESETS[i][1]; return p ? P(p) : new Date(DMAX - 365 * DAY); }
st.from = presetFrom(st.preset);
try { const sv = JSON.parse(localStorage.getItem("macro-ar-view") || "null"); if (sv && sv.sector) st.sector = sv.sector; if (sv && sv.preset != null && PRESETS[sv.preset]) { st.preset = sv.preset; st.from = presetFrom(sv.preset); } } catch (e) {}
const save = () => { try { localStorage.setItem("macro-ar-view", JSON.stringify({sector: st.sector, preset: st.preset})); } catch (e) {} };

// ============================================================ tooltip
const tip = document.getElementById("tip");
function showTip(ev, title, rows, src) {
  tip.replaceChildren(el("div", "t", title));
  for (const [c, l, v] of rows) {
    const r = el("div", "r"), a = el("span"), i = el("i");
    i.style.background = c; a.append(i, document.createTextNode(l)); r.append(a, el("b", null, v)); tip.append(r);
  }
  if (src) tip.append(el("div", "s", src));
  tip.style.opacity = 1;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + 16, y = ev.clientY + 16;
  if (x + w > innerWidth - 8) x = ev.clientX - w - 16;
  if (y + h > innerHeight - 8) y = ev.clientY - h - 12;
  tip.style.left = Math.max(8, x) + "px"; tip.style.top = Math.max(8, y) + "px";
}
const hideTip = () => { tip.style.opacity = 0; };

// ============================================================ pie de tarjeta: fuente, último dato y tabla
function foot(id, keys, table, extra) {
  const f = document.getElementById("ft-" + id); if (!f) return;
  const srcs = new Map();
  let last = "";
  for (const k of keys) {
    const s = S[k]; if (!s) continue;
    srcs.set(s.source, s.url);
    const d = /^\d{4}-/.test(s.last) ? fd(P(s.last), s.freq) : debtLab(s.last);
    last = d;
  }
  const left = el("div");
  left.append(document.createTextNode("Fuente: "));
  if (Array.isArray(extra)) { const a = el("a", null, extra[0]); a.href = extra[1]; a.target = "_blank"; a.rel = "noopener"; left.append(a); if (extra[2]) left.append(document.createTextNode(" · " + extra[2])); extra = null; }
  if (!srcs.size && extra) { left.append(document.createTextNode(extra)); extra = null; }
  [...srcs].forEach(([s, u], i) => { if (i) left.append(document.createTextNode(" · ")); const a = el("a", null, s); a.href = u; a.target = "_blank"; a.rel = "noopener"; left.append(a); });
  if (extra) left.append(document.createTextNode(" · " + extra));
  if (last) left.append(document.createTextNode(" · Último dato: " + last));
  const b = el("button", null, "Ver datos"); b.type = "button"; b.setAttribute("aria-expanded", "false");
  const box = el("div", "tbl"); box.hidden = true;
  b.onclick = () => { box.hidden = !box.hidden; b.setAttribute("aria-expanded", String(!box.hidden)); b.textContent = box.hidden ? "Ver datos" : "Ocultar datos"; if (!box.hidden) fill(); };
  function fill() {
    const {head, rows} = table();
    const t = el("table"), th = el("thead"), tr = el("tr"); head.forEach(h => tr.append(el("th", null, h))); th.append(tr);
    const tb = el("tbody"); rows.forEach(r => { const x = el("tr"); r.forEach(c => x.append(el("td", null, c))); tb.append(x); });
    t.append(th, tb); box.replaceChildren(t);
  }
  f.replaceChildren(left, b); f.after(box);
  tables.push(() => { if (!box.hidden) fill(); });
  // notas metodológicas de cálculo propio
  const calcs = [...new Set(keys.map(k => S[k] && S[k].calc).filter(Boolean))];
  if (calcs.length) f.title = "Cálculo: " + calcs.join(" | ");
}
const tables = [];

// ============================================================ gráfico de series de tiempo (líneas, barras, apiladas)
const charts = [];
function inR(d) { return d >= st.from && d <= st.to; }
function tchart(cfg) {
  const host = document.getElementById(cfg.id);
  const svg = d3.select(host).append("svg").attr("role", "img").attr("aria-label", cfg.aria || "");
  const o = {cfg, host, svg, x: null, dates: [], freq: cfg.freq || "M"};
  const xp = (d, f) => o.x(d) + (f === "D" ? 0 : (o.x(new Date(+d + STEP[f] * DAY)) - o.x(d)) / 2);
  o.xp = xp;
  o.draw = () => {
    if (host.closest("section[hidden]")) return;
    const W = host.clientWidth || 600, H = cfg.h || 220, m = {t: 10, r: 10, b: cfg.noX ? 8 : 24, l: 50};
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("height", H).selectAll("*").remove();
    o.x = d3.scaleUtc([st.from, st.to], [m.l, W - m.r]);
    const series = (cfg.series ? cfg.series() : []).filter(s => !s.off).map(s => ({...s, pts: s.data.filter(p => p[1] != null && inR(p[0]))}));
    const stack = cfg.stack ? cfg.stack() : null;
    const rows = stack ? stack.rows.filter(r => inR(r.d)) : [];
    const vals = [];
    series.forEach(s => s.pts.forEach(p => { vals.push(p[1]); if (s.band) { vals.push(p[2], p[3]); } }));
    rows.forEach(r => { let a = 0, b = 0; stack.keys.forEach(k => { const v = r[k] || 0; v > 0 ? a += v : b += v; }); vals.push(a, b); if (stack.total) vals.push(r[stack.total]); });
    o.dates = [...new Set([...series.flatMap(s => s.pts.map(p => +p[0])), ...rows.map(r => +r.d)])].sort((a, b) => a - b).map(t => new Date(t));
    o.series = series; o.rows = rows; o.stack = stack;
    if (vals.length && cfg.ref != null) vals.push(cfg.ref);
    if (!vals.length) { svg.append("text").attr("x", W / 2).attr("y", H / 2).attr("text-anchor", "middle").attr("class", "ax").style("fill", "var(--ink2)").text("Sin datos en el período elegido"); o.x = null; return; }
    let [lo, hi] = d3.extent(vals);
    if (cfg.zero || stack || series.some(s => s.kind === "bar")) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
    const pad = (hi - lo) * 0.06 || 1;
    const y = d3.scaleLinear([lo === 0 ? 0 : lo - pad, hi === 0 ? 0 : hi + pad], [H - m.b, m.t]).nice(cfg.ticks || 5);
    o.y = y;
    const nd = cfg.nd ?? 1;
    svg.append("g").attr("class", "gridl").selectAll("line").data(y.ticks(cfg.ticks || 5)).join("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
    svg.append("g").attr("class", "ax").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(cfg.ticks || 5).tickSize(0).tickPadding(6).tickFormat(v => num(v, Math.abs(v) >= 100 || cfg.int ? 0 : (y.ticks(5)[1] - y.ticks(5)[0]) < 1 ? 1 : 0))).call(g => g.select(".domain").remove());
    if (!cfg.noX) svg.append("g").attr("class", "ax").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(o.x).ticks(Math.max(2, Math.floor(W / 95))).tickSizeOuter(0).tickFormat(d => d.getUTCMonth() === 0 ? "" + d.getUTCFullYear() : MES[d.getUTCMonth()] + "-" + String(d.getUTCFullYear()).slice(2)));
    if (y.domain()[0] < 0 && y.domain()[1] > 0) svg.append("line").attr("class", "zero").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(0)).attr("y2", y(0));
    if (cfg.ref != null && cfg.ref > y.domain()[0] && cfg.ref < y.domain()[1]) {
      svg.append("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(cfg.ref)).attr("y2", y(cfg.ref)).attr("stroke", "var(--mid)").attr("stroke-width", 1.5).attr("stroke-dasharray", "6 4");
      svg.append("text").attr("x", W - m.r).attr("y", y(cfg.ref) - 5).attr("text-anchor", "end").attr("class", "dlab").style("fill", "var(--ink2)").text(cfg.refLabel || "");
    }
    const plot = svg.append("g");
    // barras simples
    series.filter(s => s.kind === "bar").forEach(s => {
      const f = s.freq || o.freq;
      const bw = Math.max(1, (o.x(new Date(+st.from + STEP[f] * DAY)) - o.x(st.from)) * 0.72 - 1);
      plot.append("g").selectAll("rect").data(s.pts).join("rect")
        .attr("x", p => xp(p[0], f) - bw / 2).attr("width", bw)
        .attr("y", p => y(Math.max(0, p[1]))).attr("height", p => Math.max(1, Math.abs(y(p[1]) - y(0))))
        .attr("rx", Math.min(2, bw / 3)).attr("fill", p => s.diverge ? (p[1] >= 0 ? "var(--pos)" : "var(--neg)") : s.color);
    });
    // apiladas
    if (stack) {
      const f = stack.freq || o.freq;
      const bw = Math.max(2, (o.x(new Date(+st.from + STEP[f] * DAY)) - o.x(st.from)) * 0.72 - 1);
      const g = plot.append("g");
      rows.forEach(r => {
        let a = 0, b = 0;
        stack.keys.forEach((k, i) => {
          const v = r[k] || 0; if (!v) return;
          const y0 = v > 0 ? a : b, y1 = y0 + v; v > 0 ? a = y1 : b = y1;
          const yt = y(Math.max(y0, y1)), hh = Math.max(0.5, Math.abs(y(y0) - y(y1)) - 1);
          const rect = g.append("rect").attr("x", xp(r.d, f) - bw / 2).attr("width", bw).attr("y", yt + 0.5).attr("height", hh)
            .attr("fill", stack.colors[k]).attr("data-k", k);
          if (stack.onSeg) rect.style("cursor", "pointer").on("click", () => { if (!o.dragged) stack.onSeg(k, r); });
          if (stack.hi && stack.hi(r)) rect.attr("stroke", "var(--ink)").attr("stroke-width", 1.5);
        });
      });
      if (stack.total) g.append("g").selectAll("circle").data(rows).join("circle").attr("cx", r => xp(r.d, f)).attr("cy", r => y(r[stack.total])).attr("r", Math.min(4.5, Math.max(2.5, bw / 3)))
        .attr("fill", "var(--ink)").attr("stroke", "var(--panel)").attr("stroke-width", 1.5).style("pointer-events", "none");
    }
    // líneas (y bandas)
    series.filter(s => s.kind !== "bar").forEach(s => {
      const f = s.freq || o.freq;
      if (s.band) {
        ["2", "3"].forEach(j => plot.append("path").datum(s.pts).attr("fill", "none").attr("stroke", "var(--mid)").attr("stroke-width", 1.5).attr("stroke-dasharray", "5 4")
          .attr("d", d3.line().x(p => xp(p[0], f)).y(p => y(p[+j]))));
      }
      plot.append("path").datum(s.pts).attr("fill", "none").attr("stroke", s.color).attr("stroke-width", s.w || 2).attr("stroke-linejoin", "round").attr("stroke-linecap", "round")
        .attr("stroke-dasharray", s.dash || null).attr("d", d3.line().defined(p => p[1] != null).x(p => xp(p[0], f)).y(p => y(p[1])));
    });
    // capa de interacción
    o.hair = svg.append("line").attr("class", "xh").attr("y1", m.t).attr("y2", H - m.b).style("display", "none");
    o.dots = svg.append("g").style("pointer-events", "none");
    o.selr = svg.append("rect").attr("class", "sel").attr("y", m.t).attr("height", H - m.b - m.t).style("display", "none");
    o.m = m; o.H = H; o.W = W;
    if (st.focus) o.focus(st.focus);
  };
  o.nearest = t => {
    if (!o.dates.length) return null;
    let best = null, bd = Infinity;
    for (const d of o.dates) { const dd = Math.abs(xp(d, o.freqOf(d)) - t); if (dd < bd) { bd = dd; best = d; } }
    return best;
  };
  o.freqOf = () => (o.series && o.series[0] && o.series[0].freq) || (o.stack && o.stack.freq) || o.freq;
  o.focus = date => {
    if (!o.x || !o.hair) return;
    if (!date) { o.hair.style("display", "none"); o.dots.selectAll("*").remove(); return; }
    let best = null, bd = Infinity;
    for (const d of o.dates) { const dd = Math.abs(d - date); if (dd < bd) { bd = dd; best = d; } }
    if (!best || bd > STEP[o.freqOf()] * DAY * 0.75 + 16 * DAY) { o.hair.style("display", "none"); o.dots.selectAll("*").remove(); return; }
    const xx = xp(best, o.freqOf());
    o.hair.attr("x1", xx).attr("x2", xx).style("display", null);
    o.dots.selectAll("*").remove();
    o.series.filter(s => s.kind !== "bar").forEach(s => {
      const p = s.pts.find(q => +q[0] === +best); if (!p) return;
      o.dots.append("circle").attr("cx", xx).attr("cy", o.y(p[1])).attr("r", 4.5).attr("fill", s.color).attr("stroke", "var(--panel)").attr("stroke-width", 2);
    });
    o.cur = best;
  };
  o.tipFor = (ev, d) => {
    const f = o.freqOf();
    const rows = [];
    o.series.forEach(s => { const p = s.pts.find(q => +q[0] === +d); if (p) { rows.push([s.kind === "bar" && s.diverge ? (p[1] >= 0 ? "var(--pos)" : "var(--neg)") : s.color, s.label, num(p[1], cfg.nd ?? 1) + (cfg.unitShort ? " " + cfg.unitShort : "")]); if (s.band) { rows.push(["var(--mid)", "Banda inferior", num(p[2], 1)], ["var(--mid)", "Banda superior", num(p[3], 1)]); } } });
    if (o.stack) { const r = o.rows.find(q => +q.d === +d); if (r) { o.stack.keys.forEach(k => rows.push([o.stack.colors[k], o.stack.labels[k], sgn(r[k], 1) + " " + (cfg.unitShort || "")])); if (o.stack.total) rows.unshift(["var(--ink)", o.stack.totalLabel, sgn(r[o.stack.total], 1) + " " + (cfg.unitShort || "")]); } }
    if (!rows.length) { hideTip(); return; }
    const srcs = [...new Set((cfg.src || []).map(k => S[k] && S[k].source).filter(Boolean))].join(" · ") || cfg.srcText || "";
    showTip(ev, fd(d, f), rows, srcs + (cfg.tipNote ? " — " + cfg.tipNote : ""));
  };
  // eventos: crosshair sincronizado + arrastrar para filtrar el período
  let x0 = null;
  const node = svg.node();
  const loc = ev => { const r = node.getBoundingClientRect(); return (ev.clientX - r.left) * (o.W / r.width); };
  node.addEventListener("pointerdown", ev => { if (!o.x || ev.button !== 0) return; x0 = loc(ev); o.dragged = false; });
  node.addEventListener("pointermove", ev => {
    if (!o.x) return;
    const t = loc(ev);
    if (x0 != null && Math.abs(t - x0) > 8) {
      o.dragged = true; hideTip();
      const a = Math.max(o.m.l, Math.min(x0, t)), b = Math.min(o.W - o.m.r, Math.max(x0, t));
      o.selr.attr("x", a).attr("width", b - a).style("display", null);
      return;
    }
    const d = o.nearest(t); if (!d) return;
    st.focus = d; charts.forEach(c => c.focus && c.focus(d));
    o.tipFor(ev, d);
  });
  const end = ev => {
    if (x0 != null && o.dragged) {
      const t = loc(ev);
      const a = o.x.invert(Math.min(x0, t)), b = o.x.invert(Math.max(x0, t));
      if (b - a > 20 * DAY) setRange(a < DMIN ? DMIN : a, b > DMAX ? DMAX : b, null);
    }
    x0 = null; if (o.selr) o.selr.style("display", "none");
    setTimeout(() => { o.dragged = false; }, 0);
  };
  node.addEventListener("pointerup", end);
  node.addEventListener("pointerleave", ev => { if (x0 != null) end(ev); st.focus = null; charts.forEach(c => c.focus && c.focus(null)); hideTip(); });
  node.addEventListener("dblclick", () => applyPreset(st.preset ?? 1));
  charts.push(o);
  // tabla por defecto
  if (!cfg.noTable && cfg.footId) foot(cfg.footId, cfg.src || [], cfg.table || (() => {
    const ss = (cfg.series ? cfg.series() : []).filter(s => !s.off);
    const ds = [...new Set(ss.flatMap(s => s.data.filter(p => inR(p[0])).map(p => +p[0])))].sort((a, b) => b - a);
    const f = (ss[0] && ss[0].freq) || o.freq;
    return {head: ["Período", ...ss.map(s => s.label)], rows: ds.map(t => [fd(new Date(t), f), ...ss.map(s => { const p = s.data.find(q => +q[0] === t); return p ? num(p[1], cfg.nd ?? 1) : "–"; })])};
  }), cfg.footExtra);
  return o;
}
const line = (k, i, extra) => ({k, label: S[k].label.replace(/ – variación (real )?interanual| \(.*\)$/g, ""), data: ser(k).p, color: C(i), freq: S[k].freq, ...extra});

// ============================================================ gráfico por categorías (años)
function cchart(cfg) {
  const host = document.getElementById(cfg.id);
  const svg = d3.select(host).append("svg").attr("role", "img").attr("aria-label", cfg.aria || "");
  const o = {cfg};
  o.draw = () => {
    if (host.closest("section[hidden]")) return;
    const W = host.clientWidth || 600, H = cfg.h || 220, m = {t: 10, r: 10, b: 26, l: 46};
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("height", H).selectAll("*").remove();
    const cats = cfg.cats(), keys = cfg.keys();
    const x = d3.scaleBand(cats.map(c => c.c), [m.l, W - m.r]).paddingInner(0.25).paddingOuter(0.1);
    const vals = cfg.stack ? cats.flatMap(c => { let a = 0, b = 0; keys.forEach(k => { const v = c.v[k.k] || 0; v > 0 ? a += v : b += v; }); return [a, b]; }) : cats.flatMap(c => keys.map(k => c.v[k.k])).filter(v => v != null);
    let [lo, hi] = d3.extent(vals); lo = Math.min(0, lo); hi = Math.max(0, hi);
    const y = d3.scaleLinear([lo, hi + (hi - lo) * 0.06], [H - m.b, m.t]).nice(5);
    svg.append("g").attr("class", "gridl").selectAll("line").data(y.ticks(5)).join("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
    svg.append("g").attr("class", "ax").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(6).tickFormat(v => num(v, (y.ticks(5)[1] - y.ticks(5)[0]) < 1 ? 1 : 0))).call(g => g.select(".domain").remove());
    const every = Math.ceil(cats.length / Math.max(1, Math.floor((W - m.l) / 66)));
    svg.append("g").attr("class", "ax").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickSizeOuter(0).tickFormat((c, i) => (cats.length - 1 - i) % every === 0 ? c : ""));
    if (lo < 0) svg.append("line").attr("class", "zero").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(0)).attr("y2", y(0));
    const sub = d3.scaleBand(keys.map(k => k.k), [0, x.bandwidth()]).padding(0.08);
    const sel = cfg.sel ? cfg.sel() : null;
    if (cfg.kind === "line") {
      keys.forEach(k => svg.append("path").datum(cats.filter(c => c.v[k.k] != null)).attr("fill", "none").attr("stroke", k.color).attr("stroke-width", 2).attr("stroke-dasharray", k.dash || null)
        .attr("d", d3.line().x(c => x(c.c) + x.bandwidth() / 2).y(c => y(c.v[k.k]))));
      keys.forEach(k => svg.append("g").selectAll("circle").data(cats.filter(c => c.v[k.k] != null)).join("circle").attr("cx", c => x(c.c) + x.bandwidth() / 2).attr("cy", c => y(c.v[k.k])).attr("r", 3.5).attr("fill", k.color));
    }
    cats.forEach(c => {
      const g = svg.append("g").style("cursor", cfg.onClick ? "pointer" : null);
      const active = c.date ? (c.date >= st.from && c.date - 365 * DAY <= st.to) : true;
      let up = 0, dn = 0;
      if (cfg.kind !== "line") keys.forEach(k => {
        const v = c.v[k.k]; if (v == null) return;
        let bx = x(c.c) + sub(k.k), bw = sub.bandwidth(), yt = y(Math.max(0, v)), bh = Math.max(1, Math.abs(y(v) - y(0)));
        if (cfg.stack) { const y0 = v > 0 ? up : dn, y1 = y0 + v; v > 0 ? up = y1 : dn = y1; bx = x(c.c); bw = x.bandwidth(); yt = y(Math.max(y0, y1)) + 0.5; bh = Math.max(0.5, Math.abs(y(y0) - y(y1)) - 1); }
        g.append("rect").attr("x", bx).attr("width", bw).attr("y", yt).attr("height", bh)
          .attr("rx", cfg.stack ? 1.5 : Math.min(3, sub.bandwidth() / 3)).attr("fill", k.colorOf ? k.colorOf(v) : k.color).attr("opacity", active ? 1 : 0.32)
          .attr("stroke", sel === c.c ? "var(--ink)" : null).attr("stroke-width", sel === c.c ? 2 : null);
      });
      g.append("rect").attr("x", x(c.c) - x.step() * x.paddingInner() / 2).attr("width", x.step()).attr("y", m.t).attr("height", H - m.b - m.t).attr("fill", "transparent")
        .attr("tabindex", cfg.onClick ? 0 : null).attr("role", cfg.onClick ? "button" : null).attr("aria-label", c.c)
        .on("pointermove", ev => showTip(ev, cfg.tipTitle ? cfg.tipTitle(c) : c.c, keys.filter(k => c.v[k.k] != null).map(k => [k.color, k.label, (cfg.signed ? sgn : num)(c.v[k.k], cfg.nd ?? 1) + (cfg.unitShort ? " " + cfg.unitShort : "")]).concat(cfg.tipExtra ? cfg.tipExtra(c) : []), cfg.srcText))
        .on("pointerleave", hideTip)
        .on("click", () => cfg.onClick && cfg.onClick(c))
        .on("keydown", ev => { if ((ev.key === "Enter" || ev.key === " ") && cfg.onClick) { ev.preventDefault(); cfg.onClick(c); } });
    });
  };
  charts.push(o);
  return o;
}

// ============================================================ leyendas
function legend(id, items, toggle) {
  const box = document.getElementById("lg-" + id); if (!box) return;
  box.replaceChildren();
  items.forEach(it => {
    const b = el("button"); b.type = "button";
    const i = el("i", it.box ? "box" : null); i.style.background = it.color;
    if (it.dash) i.style.background = `repeating-linear-gradient(90deg,${it.color} 0 5px,transparent 5px 8px)`;
    b.append(i, document.createTextNode(it.label));
    if (toggle) { b.setAttribute("aria-pressed", String(!it.off)); b.onclick = () => toggle(it); } else { b.disabled = true; b.style.cursor = "default"; }
    box.append(b);
  });
}

// ============================================================ SECTOR REAL
const gapS = () => [line("emae", 0, {label: "EMAE desestacionalizado"}), line("emae_trend", 1, {label: "Tendencia HP (potencial)", dash: "6 4"})];
legend("gap", [{label: "EMAE desestacionalizado", color: C(0)}, {label: "Tendencia HP (potencial)", color: C(1), dash: 1}, {label: "Brecha (barras): sobre / bajo el potencial", color: "var(--pos)", box: 1}]);
tchart({id: "ch-gap", h: 190, nd: 1, series: gapS, src: ["emae", "emae_trend"], footId: "gap", aria: "EMAE y tendencia", table: () => {
  const e = ser("emae").p.filter(p => inR(p[0])).reverse();
  const T = new Map(ser("emae_trend").p.map(p => [+p[0], p[1]])), G = new Map(ser("gap").p.map(p => [+p[0], p[1]]));
  return {head: ["Mes", "EMAE s.e.", "Tendencia HP", "Brecha %"], rows: e.map(p => [fd(p[0], "M"), num(p[1], 1), num(T.get(+p[0]), 1), sgn(G.get(+p[0]), 2)])};
}});
tchart({id: "ch-gap2", h: 110, nd: 2, unitShort: "%", noX: false, series: () => [{label: "Brecha de producto", data: ser("gap").p, kind: "bar", diverge: true, freq: "M", color: C(0)}], src: ["gap"], tipNote: "sesgo de punta del filtro HP"});
document.getElementById("nt-gap").textContent = S.gap.note + " Cálculo: " + S.gap.calc + ".";

const CK = ["c", "g", "i", "x", "m", "o"];
const CCOL = {c: C(0), g: C(1), i: C(2), x: C(3), m: C(4), o: "var(--mid)"};
const IK = ["constr", "eq_nac", "eq_imp"];
const ICOL = {constr: C(0), eq_nac: C(1), eq_imp: C(2)};
const contrib = tchart({id: "ch-contrib", h: 240, freq: "Q", unitShort: "pp", src: ["pib_yoy"], footId: "contrib", aria: "Contribuciones al crecimiento",
  stack: () => st.drill.contrib
    ? {rows: IBIF, keys: IK, labels: {...M.ibif_labels}, colors: ICOL, total: "tot", totalLabel: "Inversión, var. i.a. %", freq: "Q"}
    : {rows: CONTRIB, keys: CK, labels: M.contrib_labels, colors: CCOL, total: "pib", totalLabel: "PIB, var. i.a. %", freq: "Q", onSeg: k => { if (k === "i") { st.drill.contrib = true; drawContribChrome(); contrib.draw(); } }},
  table: () => {
    const sd = st.drill.contrib; const rows = (sd ? IBIF : CONTRIB).filter(r => inR(r.d)).slice().reverse(); const keys = sd ? IK : CK; const labs = sd ? M.ibif_labels : M.contrib_labels;
    return {head: ["Trimestre", sd ? "IBIF i.a. %" : "PIB i.a. %", ...keys.map(k => labs[k])], rows: rows.map(r => [fd(r.d, "Q"), sgn(r[sd ? "tot" : "pib"], 2), ...keys.map(k => sgn(r[k], 2))])};
  }});
function drawContribChrome() {
  const cr = document.getElementById("cr-contrib"); cr.replaceChildren();
  if (st.drill.contrib) {
    const b = el("button", null, "Contribuciones al PIB"); b.type = "button"; b.onclick = () => { st.drill.contrib = false; drawContribChrome(); contrib.draw(); };
    cr.append(b, document.createTextNode(" › Inversión (IBIF)"));
    document.getElementById("h-contrib").textContent = "Inversión: contribuciones por tipo de activo";
    document.getElementById("sb-contrib").textContent = "Puntos porcentuales del crecimiento interanual de la inversión bruta interna fija.";
    legend("contrib", [...IK.map(k => ({label: M.ibif_labels[k], color: ICOL[k], box: 1})), {label: "Inversión total, var. i.a. (punto)", color: "var(--ink)", box: 1}]);
  } else {
    document.getElementById("h-contrib").textContent = "Contribuciones al crecimiento interanual del PIB";
    const sb = document.getElementById("sb-contrib"); sb.replaceChildren(document.createTextNode("Puntos porcentuales. Toque un segmento de "), el("b", null, "Inversión"), document.createTextNode(" para abrir su composición."));
    legend("contrib", [...CK.map(k => ({label: M.contrib_labels[k], color: CCOL[k], box: 1})), {label: "PIB, var. i.a. (punto)", color: "var(--ink)", box: 1}]);
  }
}
drawContribChrome();

legend("inv", [{label: "Tasa de inversión, % del PIB (precios 2004)", color: C(0)}, {label: "Crecimiento potencial HP, % i.a.", color: C(1)}]);
tchart({id: "ch-inv", h: 150, nd: 1, unitShort: "% PIB", series: () => [line("inv_rate", 0, {label: "Tasa de inversión"})], src: ["inv_rate", "pot_g"], footId: "inv", freq: "Q", table: () => {
  const a = ser("inv_rate").p.filter(p => inR(p[0])).reverse(); const g = new Map(ser("pot_g").p.map(p => [+p[0], p[1]]));
  return {head: ["Trimestre", "Tasa de inversión % PIB", "Crec. potencial % (mes inicial)"], rows: a.map(p => [fd(p[0], "Q"), num(p[1], 1), num(g.get(+p[0]), 2)])};
}});
tchart({id: "ch-inv2", h: 120, nd: 2, unitShort: "%", series: () => [line("pot_g", 1, {label: "Crecimiento potencial"})], src: ["pot_g"]});

// ============================================================ PRECIOS Y MONEDA
const infS = () => [line("ipc_a", 0, {label: "IPC nivel general"}), line("nucleo_a", 1, {label: "IPC núcleo"}), line("regul_a", 2, {label: "IPC regulados"}), line("rem12", 3, {label: "Expectativa REM 12 meses", dash: "6 4"})];
legend("inf", infS().map((s, i) => ({label: s.label, color: s.color, dash: s.dash})));
tchart({id: "ch-inf", h: 240, nd: 1, unitShort: "%", series: infS, src: ["ipc_a", "nucleo_a", "rem12"], footId: "inf"});
tchart({id: "ch-infm", h: 200, nd: 1, unitShort: "%", series: () => [{label: "IPC, var. mensual", data: ser("ipc_m").p, kind: "bar", color: C(0), freq: "M"}], src: ["ipc_m"], footId: "infm"});

const rateS = () => [line("tamar", 0, {label: "TAMAR (TNA)"}), line("badlar", 1, {label: "BADLAR (TNA)"}), line("real_rate", 2, {label: "Tasa real ex ante"})];
legend("rate", rateS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-rate", h: 230, nd: 1, unitShort: "%", series: rateS, src: ["tamar", "real_rate"], footId: "rate"});

legend("fx", [{label: "A3500 mayorista", color: C(0)}, {label: "Límites de la banda", color: "var(--mid)", dash: 1}]);
tchart({id: "ch-fx", h: 230, nd: 1, freq: "D", unitShort: "$/US$", series: () => [{label: "A3500", data: FX, color: C(0), freq: "D", band: true}], srcText: "BCRA – API de Estadísticas v4 (A3500 y régimen de bandas)", footId: "fx", src: ["tc_m"],
  table: () => ({head: ["Fecha", "A3500", "Banda inferior", "Banda superior"], rows: FX.filter(r => inR(r[0])).slice().reverse().map(r => [fd(r[0], "D"), num(r[1], 2), num(r[2], 2), num(r[3], 2)])})});

const aggS = () => [line("bm_real", 0, {label: "Base monetaria"}), line("m2_real", 1, {label: "M2 privado"}), line("prest_real", 2, {label: "Préstamos al sector privado"}), line("dep_real", 3, {label: "Depósitos privados en pesos"})];
legend("agg", aggS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-agg", h: 240, nd: 1, unitShort: "%", series: aggS, src: ["bm_real", "prest_real"], footId: "agg"});

// ---- Módulo 6: solidez del sistema financiero
const fsiS = () => [line("fsi_irreg", 7, {label: "Irregularidad de la cartera privada"}), line("fsi_capital", 0, {label: "Capital / activos de riesgo"}), line("fsi_liq", 2, {label: "Liquidez / depósitos"})];
legend("fsi", fsiS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-fsi", h: 240, nd: 1, unitShort: "%", zero: true, series: fsiS, src: ["fsi_irreg", "fsi_capital", "fsi_liq", "fsi_cap_exc"], footId: "fsi", aria: "Irregularidad, capital y liquidez del sistema financiero"});

// ---- Módulo 4: traspaso del dólar a precios (estimación en ventanas móviles, build_data.py)
const ptS = () => [line("pt_sr", 0, {label: "A 3 meses"}), line("pt_lr", 1, {label: "Largo plazo"})];
legend("pt", ptS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-pt", h: 220, nd: 0, int: true, unitShort: "%", series: ptS, src: ["pt_sr", "pt_lr"], footId: "pt", tipNote: "de cada 100% de suba del dólar"});
document.getElementById("nt-pt").textContent = S.pt_lr.note + " Cálculo: " + S.pt_lr.calc;

// ---- Módulo 4: curva de Phillips con expectativas (dispersión)
const PHIL = M.phil.map(r => ({...r, d: P(r.d)}));
const PER = [["2017–2019", 2017, 2019], ["2020–2023", 2020, 2023], ["2024 en adelante", 2024, 9999]];
const perOf = r => PER.findIndex(([, a, b]) => r.d.getUTCFullYear() >= a && r.d.getUTCFullYear() <= b);
legend("phil", [...PER.map(([l], i) => ({label: l, color: C(i)})), {label: "Recta de ajuste (período elegido)", color: "var(--ink2)", dash: 1}]);
function philFit() {
  const r = PHIL.filter(x => inR(x.d));
  if (r.length < 12) return null;
  const mx = d3.mean(r, x => x.gap), my = d3.mean(r, x => x.sur);
  const sxy = d3.sum(r, x => (x.gap - mx) * (x.sur - my)), sxx = d3.sum(r, x => (x.gap - mx) ** 2), syy = d3.sum(r, x => (x.sur - my) ** 2);
  return {b: sxy / sxx, a: my - sxy / sxx * mx, r: sxy / Math.sqrt(sxx * syy), n: r.length, from: r[0].d, to: r.at(-1).d};
}
const philRef = {};
{
  const host = document.getElementById("ch-phil");
  const svg = d3.select(host).append("svg").attr("role", "img").attr("aria-label", "Dispersión entre la brecha de producto y la sorpresa inflacionaria, un punto por mes");
  philRef.draw = () => {
    if (host.closest("section[hidden]")) return;
    const W = host.clientWidth || 600, H = 260, m = {t: 18, r: 12, b: 34, l: 46};
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("height", H).selectAll("*").remove();
    const x = d3.scaleLinear(d3.extent([0, ...PHIL.map(r => r.gap)]), [m.l, W - m.r]).nice();
    const y = d3.scaleLinear(d3.extent([0, ...PHIL.map(r => r.sur)]), [H - m.b, m.t]).nice();
    svg.append("g").attr("class", "gridl").selectAll("line").data(y.ticks(5)).join("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
    svg.append("g").attr("class", "ax").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(6).tickFormat(v => num(v, 0))).call(g => g.select(".domain").remove());
    svg.append("g").attr("class", "ax").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(W / 80))).tickSizeOuter(0).tickFormat(v => num(v, 0)));
    svg.append("line").attr("class", "zero").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(0)).attr("y2", y(0));
    svg.append("line").attr("class", "zero").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t).attr("y2", H - m.b);
    svg.append("text").attr("class", "dlab").attr("x", W - m.r).attr("y", H - 4).attr("text-anchor", "end").style("fill", "var(--ink2)").text("Brecha de producto, % →");
    svg.append("text").attr("class", "dlab").attr("x", m.l + 4).attr("y", m.t - 6).style("fill", "var(--ink2)").text("↑ Inflación por encima de lo esperado, puntos");
    const f = philFit();
    if (f) { const [x0, x1] = x.domain(); svg.append("line").attr("x1", x(x0)).attr("x2", x(x1)).attr("y1", y(f.a + f.b * x0)).attr("y2", y(f.a + f.b * x1)).attr("stroke", "var(--ink2)").attr("stroke-width", 1.5).attr("stroke-dasharray", "6 4"); }
    const pts = PHIL.map(r => ({r, cx: x(r.gap), cy: y(r.sur), on: inR(r.d)}));
    svg.append("g").selectAll("circle").data(pts.filter(p => !p.on).concat(pts.filter(p => p.on))).join("circle").attr("cx", p => p.cx).attr("cy", p => p.cy).attr("r", 4.5)
      .attr("fill", p => C(perOf(p.r))).attr("opacity", p => p.on ? 0.9 : 0.15).attr("stroke", "var(--panel)").attr("stroke-width", 1);
    const last = pts.filter(p => p.on).at(-1);
    if (last) {
      svg.append("circle").attr("cx", last.cx).attr("cy", last.cy).attr("r", 8).attr("fill", "none").attr("stroke", "var(--ink)").attr("stroke-width", 1.5);
      svg.append("text").attr("class", "dlab").attr("x", last.cx + (last.cx > W - 110 ? -12 : 12)).attr("y", last.cy + 4).attr("text-anchor", last.cx > W - 110 ? "end" : "start").style("fill", "var(--ink)").text(fd(last.r.d, "M"));
    }
    const dl = d3.Delaunay.from(pts, p => p.cx, p => p.cy);
    svg.append("rect").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b).attr("fill", "transparent")
      .on("pointermove", ev => { const [mx, my] = d3.pointer(ev); const p = pts[dl.find(mx, my)]; if (Math.hypot(p.cx - mx, p.cy - my) > 30) return hideTip();
        showTip(ev, fd(p.r.d, "M"), [[C(perOf(p.r)), "Inflación de los últimos 12 meses", num(p.r.pi, 1) + "%"], ["var(--ink2)", "Esperada un año antes (REM)", num(p.r.ex, 1) + "%"], [C(perOf(p.r)), "Sorpresa", sgn(p.r.sur, 1) + " puntos"], ["var(--ink2)", "Brecha de producto (prom. 12 meses)", sgn(p.r.gap, 1) + "%"]], "IPC (INDEC), REM (BCRA), brecha HP sobre EMAE: cálculo propio"); })
      .on("pointerleave", hideTip);
  };
  charts.push(philRef);
}
foot("phil", [], () => ({head: ["Mes", "Inflación 12 m (%)", "Esperada un año antes (%)", "Sorpresa (puntos)", "Brecha de producto (%)"], rows: PHIL.filter(r => inR(r.d)).slice().reverse().map(r => [fd(r.d, "M"), num(r.pi, 1), num(r.ex, 1), sgn(r.sur, 1), sgn(r.gap, 1)])}),
  "Cálculo propio: IPC (INDEC), expectativas REM (BCRA) y brecha de producto HP sobre EMAE (INDEC) · Último dato: " + fd(PHIL.at(-1).d, "M"));

// ---- Módulo 5: regla de Taylor (supuestos ajustables)
const TY = {r: 2, p: 2};
const tea = k => ser(k).p.map(([d, v]) => [d, (Math.pow(1 + v / 100 * 30 / 365, 365 / 30) - 1) * 100]);
const tamarTEA = tea("tamar"), badlarTEA = tea("badlar");
function taylorPath() {
  const gp = new Map(ser("gap").p.map(p => [+p[0], p[1]]));
  return ser("ipc_a").p.filter(([d]) => gp.has(+d)).map(([d, pi]) => [d, TY.r + pi + 0.5 * (pi - TY.p) + 0.5 * gp.get(+d)]);
}
const tyS = () => [{label: "Tasa sugerida por la regla", data: taylorPath(), color: C(1), freq: "M", dash: "6 4"}, {label: "TAMAR (tasa efectiva anual)", data: tamarTEA, color: C(0), freq: "M"}, {label: "BADLAR (tasa efectiva anual)", data: badlarTEA, color: C(2), freq: "M"}];
legend("taylor", tyS().map(s => ({label: s.label, color: s.color, dash: s.dash ? 1 : 0})));
const tyChart = tchart({id: "ch-taylor", h: 230, nd: 1, unitShort: "%", series: tyS, src: ["tamar", "badlar", "ipc_a", "gap"], footId: "taylor", tipNote: "regla con r* = " + TY.r + "% y meta = " + TY.p + "% al cargar"});
[["tyR", "r", "oTyR"], ["tyP", "p", "oTyP"]].forEach(([id, k, o]) => {
  const i = document.getElementById(id); i.value = TY[k]; document.getElementById(o).textContent = num(TY[k], k === "r" ? 1 : 0) + "%";
  i.addEventListener("input", () => { TY[k] = +i.value; document.getElementById(o).textContent = num(TY[k], k === "r" ? 1 : 0) + "%"; tyChart.cfg.tipNote = "regla con r* = " + num(TY.r, 1) + "% y meta = " + TY.p + "%"; tyChart.draw(); drawCourseNarr(); });
});

// ============================================================ Módulos 1–2: contabilidad del crecimiento y potencial por función de producción
const GR = M.growth, GA = {a: 0.4, d: 5};
function hpA(y, lam = 100) { // filtro HP para datos anuales: resuelve (I + λ·D'D)·τ = y
  const n = y.length, A = Array.from({length: n}, (_, i) => Array.from({length: n}, (_, j) => +(i === j)));
  for (let t = 0; t < n - 2; t++) { const c = [1, -2, 1]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[t + i][t + j] += lam * c[i] * c[j]; }
  const b = y.slice();
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; if (!f) continue; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
  const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; } return x;
}
function gaCalc() {
  const a = GA.a, d = GA.d / 100, n = GR.length;
  const g = Math.pow(GR[n - 1].Y / GR[0].Y, 1 / (n - 1)) - 1;
  const K = [GR[0].I / (g + d)]; // capital inicial: estado estacionario (inversión / (crecimiento + desgaste))
  for (let t = 1; t < n; t++) K.push((1 - d) * K[t - 1] + GR[t - 1].I);
  const lnA = GR.map((r, t) => Math.log(r.Y) - a * Math.log(K[t]) - (1 - a) * Math.log(r.L));
  const tA = hpA(lnA), tL = hpA(GR.map(r => Math.log(r.L))), tY = hpA(GR.map(r => Math.log(r.Y)));
  const lnYp = GR.map((r, t) => tA[t] + a * Math.log(K[t]) + (1 - a) * tL[t]);
  return GR.map((r, t) => t === 0 ? null : {y: r.y, interp: r.interp || GR[t - 1].interp, gy: (r.Y / GR[t - 1].Y - 1) * 100,
    k: a * Math.log(K[t] / K[t - 1]) * 100, l: (1 - a) * Math.log(r.L / GR[t - 1].L) * 100, ptf: (lnA[t] - lnA[t - 1]) * 100,
    pf: (lnYp[t] - lnYp[t - 1]) * 100, hp: (tY[t] - tY[t - 1]) * 100, gapPF: (Math.log(r.Y) - lnYp[t]) * 100, ky: K[t] / r.Y}).filter(Boolean);
}
const gaKeys = [{k: "k", label: "Capital", color: C(0)}, {k: "l", label: "Trabajo", color: C(1)}, {k: "ptf", label: "Productividad (PTF)", color: C(2)}];
legend("ga", gaKeys.map(k => ({label: k.label, color: k.color, box: 1})));
const gaChart = cchart({id: "ch-ga", h: 240, nd: 1, stack: true, signed: true, unitShort: "pp", keys: () => gaKeys, aria: "Aportes del capital, el trabajo y la productividad al crecimiento del PIB",
  cats: () => gaCalc().map(r => ({c: r.y, date: new Date(Date.UTC(+r.y, 11, 31)), v: {k: r.k, l: r.l, ptf: r.ptf}, r})), sel: () => st.drill.fis,
  tipExtra: c => [["var(--ink)", "Crecimiento del PIB", sgn(c.r.gy, 1) + "%"]].concat(c.r.interp ? [["var(--ink2)", "Empleo interpolado (faltan trimestres de la EPH)", ""]] : []),
  srcText: "Cálculo propio: PIB e inversión a precios de 2004 y ocupados EPH (INDEC)",
  onClick: c => { st.drill.fis = c.c; setRange(new Date(Date.UTC(+c.c, 0, 1)), new Date(Date.UTC(+c.c, 11, 31)), null); }});
const KAL = M.kalman, KS = {k: KAL.default};
const pfKeys = [{k: "gy", label: "PIB observado", color: C(0)}, {k: "pf", label: "Potencial: función de producción", color: C(1)}, {k: "hp", label: "Potencial: filtro estadístico (HP)", color: C(2), dash: "6 4"}, {k: "kal", label: "Potencial: filtro de Kalman", color: C(6)}];
legend("pf", pfKeys.map(k => ({label: k.label, color: k.color, dash: k.dash ? 1 : 0})));
const pfChart = cchart({id: "ch-pf", h: 230, nd: 1, kind: "line", signed: true, unitShort: "%", keys: () => pfKeys, aria: "Crecimiento del PIB y del producto potencial por dos métodos",
  cats: () => gaCalc().map(r => ({c: r.y, date: new Date(Date.UTC(+r.y, 11, 31)), v: {gy: r.gy, pf: r.pf, hp: r.hp, kal: KAL.sets[KS.k].growth[r.y]}, r})),
  tipExtra: c => [["var(--ink2)", "Brecha de producto (función de producción)", sgn(c.r.gapPF, 1) + "%"], ["var(--ink2)", "Brecha de producto (Kalman, promedio del año)", sgn(kalGapY(c.c), 1) + "%"]], srcText: "Cálculo propio sobre datos de INDEC"});
function kalGapY(y) { const g = KAL.sets[KS.k].gap.filter(([d]) => d.startsWith(y)).map(x => x[1]); return g.length ? d3.mean(g) : null; }
seg("sw-kal", KAL.order.map(k => [k, KAL.labels[k] + (k === KAL.default ? " (por defecto)" : "")]), () => KS.k, k => { KS.k = k; pfChart.draw(); drawGaNarr(); kalNote(); });
function kalNote() { const z = KAL.sets[KS.k]; document.getElementById("nt-pf").textContent = `Filtro de Kalman: log del PIB trimestral (EMAE desestacionalizado, INDEC) = tendencia + ciclo. La pendiente de la tendencia puede cambiar (desvío trimestral ${num(z.sd_pendiente, 2)} puntos) y el ciclo sigue un proceso AR(2) (coeficientes ${num(z.ar1, 2)} y ${num(z.ar2, 2)}), estimado por máxima verosimilitud. Los datos no permiten distinguir cuánto cambia la tendencia: las tres opciones ajustan casi igual (log-verosimilitud ${KAL.order.map(k => num(KAL.sets[k].loglik, 1)).join(" / ")}). El 2.º y 3.er trimestre de 2020 se tratan como faltantes por la pandemia.`; }
kalNote();
const gaRows = () => gaCalc().slice().reverse().map(r => [r.y + (r.interp ? "*" : ""), sgn(r.gy, 1), sgn(r.k, 2), sgn(r.l, 2), sgn(r.ptf, 2), sgn(r.pf, 1), sgn(r.hp, 1), sgn(KAL.sets[KS.k].growth[r.y], 1), sgn(r.gapPF, 1), sgn(kalGapY(r.y), 1), num(r.ky, 2)]);
const gaHead = ["Año", "PIB (%)", "Capital (pp)", "Trabajo (pp)", "PTF (pp)", "Potencial FP (%)", "Potencial HP (%)", "Potencial Kalman (%)", "Brecha FP (%)", "Brecha Kalman (%)", "Capital / PIB"];
const GA_SRC = ["INDEC – Oferta y demanda globales (precios de 2004) y EPH (ocupados, total aglomerados)", "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-9-47", "cálculo propio; * empleo interpolado · Último dato: " + GR.at(-1).y];
foot("ga", [], () => ({head: gaHead, rows: gaRows()}), GA_SRC);
foot("pf", [], () => ({head: gaHead, rows: gaRows()}), GA_SRC);
document.getElementById("nt-ga").textContent = "Supuestos: función Cobb-Douglas; capital armado con la inversión anual (método de inventario permanente) desde un valor inicial de equilibrio en 2004; trabajo = personas ocupadas de la EPH (31 aglomerados urbanos), sin ajustar por horas ni educación. En 2007, 2015 y 2016 la EPH no tiene los 4 trimestres y el empleo se interpola.";
function drawGa() { gaChart.draw(); pfChart.draw(); drawGaNarr(); }
[["gaA", "a", "oGaA", v => num(v, 2)], ["gaD", "d", "oGaD", v => num(v, 1) + "%"]].forEach(([id, k, o, f]) => {
  const i = document.getElementById(id); i.value = GA[k]; document.getElementById(o).textContent = f(GA[k]);
  i.addEventListener("input", () => { GA[k] = +i.value; document.getElementById(o).textContent = f(GA[k]); drawGa(); });
});
function drawGaNarr() {
  const Y = st.to.getUTCFullYear(), Y0 = st.from.getUTCFullYear(), r = gaCalc().filter(x => +x.y >= Y0 && +x.y <= Y);
  if (!r.length) { rd("ga", "No hay años completos en el período elegido."); rd("pf", ""); return; }
  const m = k => d3.mean(r, x => x[k]), a = r[0].y, b = r.at(-1).y;
  rd("ga", `${a === b ? "En " + a : "Entre " + a + " y " + b + ", en promedio por año"}, el PIB ${m("gy") >= 0 ? "creció" : "cayó"} **${num(Math.abs(m("gy")), 1)}%**: el capital aportó **${sgn(m("k"), 1)} pp**, el trabajo **${sgn(m("l"), 1)} pp** y la productividad **${sgn(m("ptf"), 1)} pp**. ` +
    (m("ptf") < -0.2 ? "La productividad **restó**: se sumaron trabajadores y máquinas, pero se produjo menos por cada uno." : m("ptf") > 0.2 ? "La productividad **sumó**: se produjo más con los mismos recursos." : "La productividad casi no cambió."));
  const l = r.at(-1);
  const lk = KAL.sets[KS.k].growth[l.y];
  rd("pf", `En ${l.y}, el potencial creció **${sgn(l.pf, 1)}%** con la función de producción, **${sgn(l.hp, 1)}%** con el filtro HP y **${sgn(lk, 1)}%** con el filtro de Kalman; el PIB creció ${sgn(l.gy, 1)}%. Según la función de producción, la economía estaba **${num(Math.abs(l.gapPF), 1)}% ${l.gapPF >= 0 ? "por encima" : "por debajo"}** de su potencial.` +
    (r.length > 1 ? ` Promedio ${a}–${b}: potencial ${sgn(m("pf"), 1)}% (función de producción), ${sgn(m("hp"), 1)}% (HP) y ${sgn(d3.mean(r, x => KAL.sets[KS.k].growth[x.y]), 1)}% (Kalman).` : ""));
}

// ============================================================ SECTOR PÚBLICO
const fisKeys = [{k: "rp", label: "Resultado primario", color: C(0)}, {k: "rf", label: "Resultado financiero", color: C(1)}];
const fisCats = () => FIS.map(f => ({c: f.y, date: new Date(Date.UTC(+f.y, 11, 31)), v: {rp: f.rp, rf: f.rf}, f}));
legend("fis", fisKeys.map(k => ({label: k.label + " (% PIB)", color: k.color, box: 1})));
const fisChart = cchart({id: "ch-fis", h: 220, nd: 2, signed: true, unitShort: "% PIB", keys: () => fisKeys, cats: fisCats, sel: () => st.drill.fis,
  srcText: "Sec. de Hacienda (IMIG, base caja) y PIB nominal INDEC; ratios: cálculo propio",
  tipExtra: c => [["var(--ink2)", "Ingresos", num(c.f.ing, 1) + " % PIB"], ["var(--ink2)", "Gasto primario", num(c.f.gp, 1) + " % PIB"], ["var(--ink2)", "Intereses", num(c.f.int, 2) + " % PIB"]].concat(c.f.imp != null ? [["var(--ink2)", "Impulso fiscal (−Δ primario)", sgn(c.f.imp, 2) + " pp"]] : []),
  onClick: c => { st.drill.fis = c.c; setRange(new Date(Date.UTC(+c.c, 0, 1)), new Date(Date.UTC(+c.c, 11, 31)), null); }});
function drawFisDrill() {
  const box = document.getElementById("dd-fis"), cr = document.getElementById("cr-fis");
  box.replaceChildren(); cr.replaceChildren();
  const y = st.drill.fis; if (!y) return;
  const f = FIS.find(a => a.y === y), prev = FIS.find(a => +a.y === +y - 1);
  const b = el("button", null, "Todos los años"); b.type = "button"; b.onclick = () => { st.drill.fis = null; drawFisDrill(); fisChart.draw(); };
  cr.append(b, document.createTextNode(" › " + y));
  const blocks = [["Ingresos por concepto", f.tax, prev && prev.tax, "var(--s1)"], ["Gasto primario por destino", f.sp, prev && prev.sp, "var(--s2)"]];
  blocks.forEach(([title, o, po, col]) => {
    const h = el("p", "mod", `${title} · ${y} · % del PIB (entre paréntesis, cambio vs. ${+y - 1} en pp)`); h.style.marginTop = "12px";
    const g = el("div", "hb");
    const mx = d3.max(Object.values(o));
    Object.entries(o).sort((a, b2) => b2[1] - a[1]).forEach(([k, v]) => {
      const tr = el("div", "tr"), fi = el("div", "fi"); fi.style.width = Math.max(0, v / mx * 100) + "%"; fi.style.background = col; tr.append(fi);
      const dlt = po ? " (" + sgn(v - po[k], 2) + ")" : "";
      g.append(el("span", null, k), tr, el("span", "vv", num(v, 2)));
      tr.title = k + ": " + num(v, 2) + " % PIB" + dlt;
      tr.addEventListener("pointermove", ev => showTip(ev, k + " · " + y, [[col, "% del PIB", num(v, 2)], ["var(--ink2)", "Cambio vs. " + (+y - 1), po ? sgn(v - po[k], 2) + " pp" : "–"]], "IMIG – Secretaría de Hacienda; cálculo propio sobre PIB INDEC"));
      tr.addEventListener("pointerleave", hideTip);
    });
    box.append(h, g);
  });
}
foot("fis", [], () => ({head: ["Año", "Ingresos", "Gasto primario", "Resultado primario", "Intereses", "Resultado financiero", "Impulso fiscal (pp)"], rows: FIS.slice().reverse().map(f => [f.y, num(f.ing, 2), num(f.gp, 2), sgn(f.rp, 2), num(f.int, 2), sgn(f.rf, 2), f.imp != null ? sgn(f.imp, 2) : "–"])}), "Secretaría de Hacienda (IMIG) y PIB nominal INDEC; ratios e impulso fiscal: cálculo propio");

// ---- Módulo 7: resultado primario ajustado por el ciclo
const capbKeys = [{k: "rp", label: "Resultado primario observado", color: C(0)}, {k: "capb", label: "Ajustado por el ciclo", color: C(1)}];
legend("capb", capbKeys.map(k => ({label: k.label, color: k.color, box: 1})));
cchart({id: "ch-capb", h: 220, nd: 2, signed: true, unitShort: "% PIB", keys: () => capbKeys,
  cats: () => FIS.filter(f => f.capb != null).map(f => ({c: f.y, date: new Date(Date.UTC(+f.y, 11, 31)), v: {rp: f.rp, capb: f.capb}, f})), sel: () => st.drill.fis,
  srcText: "Cálculo propio: Sec. de Hacienda (IMIG), PIB INDEC y brecha HP sobre EMAE",
  tipExtra: c => [["var(--ink2)", "Brecha de producto (promedio del año)", sgn(c.f.gap, 1) + "%"]].concat(c.f.imp_aj != null ? [["var(--ink2)", "Impulso fiscal ajustado (−Δ ajustado)", sgn(c.f.imp_aj, 2) + " pp"]] : []),
  onClick: c => { st.drill.fis = c.c; setRange(new Date(Date.UTC(+c.c, 0, 1)), new Date(Date.UTC(+c.c, 11, 31)), null); }});
foot("capb", [], () => ({head: ["Año", "Resultado primario", "Brecha de producto (%)", "Ajustado por el ciclo", "Impulso ajustado (pp)"], rows: FIS.filter(f => f.capb != null).slice().reverse().map(f => [f.y, sgn(f.rp, 2), sgn(f.gap, 1), sgn(f.capb, 2), f.imp_aj != null ? sgn(f.imp_aj, 2) : "–"])}), "Cálculo propio: Sec. de Hacienda (IMIG), PIB nominal INDEC y brecha de producto HP sobre EMAE (INDEC)");

// ---- Módulo 7: multiplicadores fiscales (rangos de referencia del FMI aplicados al impulso ajustado)
const VM = M.var_mult, VM12 = Math.max(0, Math.min(1, Math.round(VM.m[12] * 20) / 20));
const MULB = [["arg", "Estimado para Argentina (" + num(VM12, 2) + ")", VM12], ["bajo", "Bajo (0,1–0,3)", 0.2], ["medio", "Medio (0,4–0,6)", 0.5], ["alto", "Alto (0,7–1,0)", 0.85]];
const MUL = {v: VM12};
const multKeys = [{k: "imp", label: "Impulso fiscal (% del PIB)", color: C(1)}, {k: "ef", label: "Efecto en el crecimiento (pp)", color: C(0)}];
legend("mult", multKeys.map(k => ({label: k.label, color: k.color, box: 1})));
const multRows = () => FIS.filter(f => f.imp_aj != null).map(f => ({c: f.y, date: new Date(Date.UTC(+f.y, 11, 31)), v: {imp: f.imp_aj, ef: f.imp_aj * MUL.v}, f}));
const multChart = cchart({id: "ch-mult", h: 220, nd: 2, signed: true, unitShort: "", keys: () => multKeys, cats: multRows, sel: () => st.drill.fis, aria: "Impulso fiscal y efecto estimado sobre el crecimiento",
  tipExtra: c => [["var(--ink2)", "Multiplicador usado", num(MUL.v, 2)]], srcText: "Cálculo propio: impulso con datos de Hacienda e INDEC; multiplicador de referencia del FMI",
  onClick: c => { st.drill.fis = c.c; setRange(new Date(Date.UTC(+c.c, 0, 1)), new Date(Date.UTC(+c.c, 11, 31)), null); }});
foot("mult", [], () => ({head: ["Año", "Impulso fiscal (% PIB)", "Efecto, multiplicador bajo 0,1–0,3 (pp)", "Medio 0,4–0,6 (pp)", "Alto 0,7–1,0 (pp)", "Con el valor elegido (pp)"],
  rows: FIS.filter(f => f.imp_aj != null).slice().reverse().map(f => [f.y, sgn(f.imp_aj, 2), sgn(f.imp_aj * 0.1, 2) + " a " + sgn(f.imp_aj * 0.3, 2), sgn(f.imp_aj * 0.4, 2) + " a " + sgn(f.imp_aj * 0.6, 2), sgn(f.imp_aj * 0.7, 2) + " a " + sgn(f.imp_aj, 2), sgn(f.imp_aj * MUL.v, 2)])}),
  ["FMI – Batini, Eyraud y Weber (2014), WP/14/93, cuadro 6", "https://www.imf.org/external/pubs/ft/wp/2014/wp1493.pdf", "impulso: cálculo propio con Sec. de Hacienda (IMIG), PIB INDEC y brecha HP"]);
function setMul(v) { MUL.v = v; const i = document.getElementById("mulV"); i.value = v; document.getElementById("oMulV").textContent = num(v, 2); drawMultSeg(); multChart.draw(); drawMultNarr(); tables.forEach(t => t()); }
function drawMultSeg() { seg("sw-mult", MULB.map(([k, l]) => [k, l]), () => (MULB.find(b => Math.abs(b[2] - MUL.v) < 1e-9) || [""])[0], k => setMul(MULB.find(b => b[0] === k)[2])); }
document.getElementById("mulV").addEventListener("input", e => setMul(+e.target.value));
function drawMultNarr() {
  const Y = st.to.getUTCFullYear(), f = FIS.filter(x => x.imp_aj != null && +x.y <= Y).at(-1);
  if (!f) return rd("mult", "");
  const dir = f.imp_aj > 0 ? "sumó" : "restó", a = Math.abs(f.imp_aj);
  rd("mult", `En ${f.y} el impulso fiscal fue **${sgn(f.imp_aj, 2)}% del PIB** (${f.imp_aj > 0 ? "expansivo" : "contractivo"}). Con un multiplicador de ${num(MUL.v, 2)}, la política fiscal ${dir} unos **${num(a * MUL.v, 2)} puntos** al crecimiento de ese año. Con todo el rango del FMI (0,1 a 1,0), el efecto va de ${num(a * 0.1, 2)} a ${num(a, 2)} puntos.`);
}
{ const i = document.getElementById("mulV"); i.value = MUL.v; document.getElementById("oMulV").textContent = num(MUL.v, 2); drawMultSeg(); } // el gráfico y el texto se dibujan en renderAll

// ---- Módulo 7: multiplicador estimado con un VAR mensual (gasto primario real y EMAE)
legend("var", [{label: "Estimación central", color: C(0)}, {label: "Rango probable (68%)", color: C(0), box: 1}, {label: "Rango amplio (90%)", color: "color-mix(in srgb, var(--s1) 30%, transparent)", box: 1}]);
const varRef = {};
{
  const host = document.getElementById("ch-var");
  const svg = d3.select(host).append("svg").attr("role", "img").attr("aria-label", "Multiplicador acumulado del gasto según meses transcurridos, con bandas de confianza");
  const R = VM.h.map(h => ({h, m: VM.m[h], lo: VM.lo[h], hi: VM.hi[h], lo90: VM.lo90[h], hi90: VM.hi90[h]}));
  varRef.draw = () => {
    if (host.closest("section[hidden]")) return;
    const W = host.clientWidth || 600, H = 210, m = {t: 10, r: 12, b: 30, l: 46};
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("height", H).selectAll("*").remove();
    const x = d3.scaleLinear([0, 24], [m.l, W - m.r]);
    const y = d3.scaleLinear(d3.extent([0, 1, ...R.flatMap(r => [r.lo90, r.hi90])]), [H - m.b, m.t]).nice(5);
    svg.append("g").attr("class", "gridl").selectAll("line").data(y.ticks(5)).join("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
    svg.append("g").attr("class", "ax").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(6).tickFormat(v => num(v, 1))).call(g => g.select(".domain").remove());
    svg.append("g").attr("class", "ax").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues([0, 6, 12, 18, 24]).tickSizeOuter(0).tickFormat(v => v + " m"));
    svg.append("line").attr("class", "zero").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(0)).attr("y2", y(0));
    const ar = (a, b) => d3.area().x(r => x(r.h)).y0(r => y(r[a])).y1(r => y(r[b]));
    svg.append("path").datum(R).attr("fill", "var(--s1)").attr("opacity", 0.18).attr("d", ar("lo90", "hi90"));
    svg.append("path").datum(R).attr("fill", "var(--s1)").attr("opacity", 0.4).attr("d", ar("lo", "hi"));
    svg.append("path").datum(R).attr("fill", "none").attr("stroke", "var(--s1)").attr("stroke-width", 2).attr("d", d3.line().x(r => x(r.h)).y(r => y(r.m)));
    svg.append("g").selectAll("rect").data(R).join("rect").attr("x", r => x(r.h) - (x(1) - x(0)) / 2).attr("width", x(1) - x(0)).attr("y", m.t).attr("height", H - m.b - m.t).attr("fill", "transparent")
      .on("pointermove", (ev, r) => showTip(ev, r.h === 0 ? "Mismo mes" : r.h + (r.h === 1 ? " mes después" : " meses después"), [[C(0), "Multiplicador acumulado", num(r.m, 2)], [C(0), "Rango probable (68%)", num(r.lo, 2) + " a " + num(r.hi, 2)], [C(0), "Rango amplio (90%)", num(r.lo90, 2) + " a " + num(r.hi90, 2)]], "VAR mensual: gasto primario real (Hacienda/IPC) y EMAE (INDEC)"))
      .on("pointerleave", hideTip);
  };
  charts.push(varRef);
}
document.getElementById("nt-var").textContent = `Estimación propia: modelo de vectores autorregresivos (VAR) con ${VM.p} rezagos y ${VM.n} meses (${fd(P(VM.from), "M")} a ${fd(P(VM.to), "M")}), con el gasto primario real (Sec. de Hacienda, deflactado por IPC) y el EMAE desestacionalizado (INDEC). Supone que el gasto no reacciona a la actividad dentro del mismo mes (método de Blanchard y Perotti). Controla por estacionalidad y por los meses de pandemia (marzo a agosto de 2020). Para pasar a pesos se usa un gasto primario promedio de ${num(VM.gp_share, 1)}% del PIB. Bandas por remuestreo (1.000 repeticiones).`;
function drawVarNarr() {
  const a = VM.m[12], lo = VM.lo[12], hi = VM.hi[12], l24 = VM.m[24];
  rd("var", `Un año después, cada peso adicional de gasto primario se asocia con **${num(a, 2)} pesos** más de actividad (rango probable: ${num(lo, 2)} a ${num(hi, 2)}). ` + (lo < 0 ? "El rango incluye el cero: con estos datos **no se puede descartar que el efecto sea nulo**, en línea con el estudio del Banco Mundial para Argentina." : "El efecto es positivo con bastante certeza.") + ` A dos años, ${num(l24, 2)}.`);
}

const lastIPC = ser("ipc_a").p.at(-1)[0];
document.getElementById("sb-roll").textContent = `Suma móvil de 12 meses, billones de pesos de ${fd(lastIPC, "M")} (deflactado por IPC). Barras: resultado primario.`;
const rollS = () => [{label: "Ingresos totales", data: ROLL.map(r => [r.d, r.ing]), color: C(0), freq: "M"}, {label: "Gasto primario", data: ROLL.map(r => [r.d, r.gp]), color: C(1), freq: "M"}];
legend("roll", [{label: "Ingresos totales", color: C(0)}, {label: "Gasto primario", color: C(1)}, {label: "Resultado primario (barras)", color: "var(--pos)", box: 1}]);
tchart({id: "ch-roll", h: 240, nd: 1, unitShort: "billones $", series: () => [...rollS(), {label: "Resultado primario", data: ROLL.map(r => [r.d, r.rp]), kind: "bar", diverge: true, freq: "M", color: C(0)}],
  srcText: "Secretaría de Hacienda (IMIG) deflactado por IPC INDEC – cálculo propio", footId: "roll", src: [], footExtra: "Secretaría de Hacienda (IMIG, base caja) deflactado por IPC de INDEC – cálculo propio · Último dato: " + fd(ROLL.at(-1).d, "M"),
  table: () => ({head: ["Mes (12m a)", "Ingresos", "Gasto primario", "Res. primario", "Intereses", "Res. financiero"], rows: ROLL.filter(r => inR(r.d)).slice().reverse().map(r => [fd(r.d, "M"), num(r.ing, 1), num(r.gp, 1), sgn(r.rp, 1), num(r.int, 1), sgn(r.rf, 1)])})});

const recS = () => [line("rec_tot", 0, {label: "Total"}), line("rec_dgi", 1, {label: "DGI (impositiva)"}), line("rec_dga", 2, {label: "DGA (aduana)"}), line("rec_ss", 3, {label: "Seguridad social"})];
legend("rec", recS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-rec", h: 240, nd: 1, unitShort: "%", series: recS, src: ["rec_tot"], footId: "rec"});

const DEBT = [["deuda_pib", "Deuda bruta, % del PIB"], ["deuda_ext_pib", "Deuda externa, % del PIB"], ["int_pib", "Intereses pagados, % del PIB"], ["int_rec", "Intereses pagados, % de la recaudación"], ["deuda_me", "Deuda en moneda extranjera, % del total"], ["deuda_cer", "Deuda ajustable por CER, % del total"], ["vida", "Vida promedio, años"], ["me_res", "Deuda en moneda extranjera, % de reservas"], ["me_x", "Deuda en moneda extranjera, % de exportaciones"]];
const debtSel = document.getElementById("debtSel");
DEBT.forEach(([k, l]) => { const o = el("option", null, l); o.value = k; debtSel.append(o); });
let debtK = "deuda_pib";
const debtChart = cchart({id: "ch-debt", h: 220, nd: 1, keys: () => [{k: "v", label: S[debtK].label, color: C(0)}], unitShort: "",
  cats: () => S[debtK].data.filter(([l]) => +l.slice(-4) >= 2016).map(([l, v]) => ({c: debtLab(l), date: debtDate(l), v: {v}})),
  srcText: "Secretaría de Finanzas – Indicadores de sostenibilidad de la deuda (A.4.7)"});
debtSel.onchange = () => { debtK = debtSel.value; debtChart.draw(); drawNarrative(); };
foot("debt", ["deuda_pib"], () => ({head: ["Período", ...DEBT.map(d => d[1])], rows: S.deuda_pib.data.slice().reverse().map(([l]) => [debtLab(l), ...DEBT.map(([k]) => { const p = S[k].data.find(q => q[0] === l); return p ? num(p[1], 1) : "–"; })])}));
document.getElementById("nt-debt").textContent = S.deuda_pib.note;

// simulador de deuda
const d0e = S.deuda_pib.data.at(-1), i0 = S.int_pib.data.at(-1);
const rImp = i0[1] / d0e[1] * 100, g0 = S.pot_g.data.at(-1)[1], sp0 = FIS.at(-1).rp;
const sim = {r: +rImp.toFixed(1), g: +g0.toFixed(1), p: +sp0.toFixed(1)};
const IN = {r: "simR", g: "simG", p: "simP"}, OUT = {r: "oR", g: "oG", p: "oP"};
document.getElementById("sR").textContent = `Inicial: tasa implícita = intereses / deuda, ${debtLab(i0[0])} (${num(rImp, 1)}%). Fuente: Sec. de Finanzas.`;
document.getElementById("sG").textContent = `Inicial: crecimiento potencial HP, ${fd(P(S.pot_g.last), "M")} (${num(g0, 1)}%). Cálculo propio sobre EMAE.`;
document.getElementById("sP").textContent = `Inicial: resultado primario ${FIS.at(-1).y} (${sgn(sp0, 1)}% del PIB). Sec. de Hacienda.`;
Object.keys(IN).forEach(k => { const i = document.getElementById(IN[k]); i.value = sim[k]; i.addEventListener("input", () => { sim[k] = +i.value; simChart.draw(); simText(); }); });
function simPath() {
  const y0 = +d0e[0].slice(-4); const out = [{c: debtLab(d0e[0]), v: {d: d0e[1]}}]; let d = d0e[1];
  for (let t = 1; t <= 10; t++) { d = d * (1 + sim.r / 100) / (1 + sim.g / 100) - sim.p; out.push({c: String(y0 + t), v: {d}}); }
  return out;
}
const simChart = cchart({id: "ch-sim", h: 200, nd: 1, kind: "line", keys: () => [{k: "d", label: "Deuda, % del PIB", color: C(0)}], cats: simPath, unitShort: "% PIB", srcText: "Simulación con los supuestos elegidos (no es una proyección oficial)"});
const fanRef = {};
function simText() {
  Object.keys(OUT).forEach(k => { document.getElementById(OUT[k]).textContent = sgn(sim[k], 1) + "%"; });
  const d = d0e[1], star = d * (sim.r - sim.g) / (100 + sim.g), end = simPath().at(-1).v.d;
  const o = document.getElementById("simOut"); o.replaceChildren(
    document.createTextNode("Superávit primario que estabiliza la deuda: "), el("b", null, sgn(star, 2) + "% del PIB"),
    document.createTextNode(` · deuda al cabo de 10 años: `), el("b", null, num(end, 1) + "% del PIB"),
    document.createTextNode(sim.p >= star ? " · con estos supuestos la deuda baja o se estabiliza." : " · con estos supuestos la deuda sube."));
  if (fanRef.draw) fanRef.draw();
}
simText();
foot("sim", ["deuda_pib", "int_pib", "pot_g"], () => ({head: ["Año", "Deuda % PIB"], rows: simPath().map(c => [c.c, num(c.v.d, 1)])}), "fórmula del Módulo 8 (economía con deuda en una moneda, sin ajuste stock-flujo)");

// ---- Módulo 8: abanico de escenarios (simulación estocástica alrededor de los supuestos)
{
  const sd = a => d3.deviation(a) || 0;
  const gAnn = d3.rollups(S.pib_yoy.data, v => v.length === 4 ? d3.mean(v, q => q[1]) : null, q => q[0].slice(0, 4)).map(x => x[1]).filter(v => v != null);
  const ipA = new Map(S.int_pib.data.filter(([l]) => /^\d{4}$/.test(l) && +l >= 2004));
  const rAnn = S.deuda_pib.data.filter(([l]) => ipA.has(l)).map(([l, v]) => ipA.get(l) / v * 100);
  const FC = M.fan_cov, FXS = (FC.fx_share || 0) / 100, CH = FC.chol, RG = FC.range;
  const FAN = {fx: true};
  const fanNote = () => { document.getElementById("nt-fan").textContent = `Sorpresas sacadas juntas, con el tamaño y la relación entre ellas observados en el pasado (desvío estándar): crecimiento ${num(FC.sd[0], 1)} pp (${RG.g[0]}–${RG.g[1]}), tasa ${num(FC.sd[1], 1)} pp (${RG.r[0]}–${RG.r[1]}), resultado primario ${num(FC.sd[2], 1)} pp (${RG.p[0]}–${RG.p[1]}) y tipo de cambio real ${num(FC.sd[3], 1)}% (${RG.e[0]}–${RG.e[1]}, ITCRM del BCRA). Correlación crecimiento–tipo de cambio real: ${num(FC.corr[0][3], 2)} (en los años malos el peso se deprecia). ` + (FAN.fx ? `El salto del dólar pesa sobre el ${num(FXS * 100, 0)}% de la deuda en moneda extranjera (${debtLab(FC.fx_share_at)}).` : "Con el dólar desactivado, solo se mueven crecimiento, tasa y resultado primario.") + " Fuentes: INDEC, Sec. de Finanzas, Sec. de Hacienda y BCRA."; };
  fanNote();
  seg("sw-fan", [["si", "Con saltos del dólar"], ["no", "Sin saltos del dólar"]], () => FAN.fx ? "si" : "no", k => { FAN.fx = k === "si"; fanNote(); fanRef.draw(); });
  let seed;
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const nrm = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const N = 2000, T = 10, y0 = +d0e[0].slice(-4);
  function fanData() {
    seed = 20261218;
    const paths = Array.from({length: T + 1}, () => new Float64Array(N));
    for (let n = 0; n < N; n++) {
      let d = d0e[1]; paths[0][n] = d;
      for (let t = 1; t <= T; t++) {
        const z = [nrm(), nrm(), nrm(), nrm()], e = CH.map(row => row.reduce((acc, c, j) => acc + c * z[j], 0));
        const g = Math.max(-30, sim.g + e[0]), r = sim.r + e[1], p = sim.p + e[2], fx = FAN.fx ? Math.max(-60, e[3]) : 0;
        d = Math.max(0, d * (1 + r / 100) / (1 + g / 100) * (1 + FXS * fx / 100) - p); paths[t][n] = d;
      }
    }
    return paths.map((a, t) => { const s2 = Array.from(a).sort((x, z) => x - z); const q = f => d3.quantileSorted(s2, f);
      return {c: t ? String(y0 + t) : debtLab(d0e[0]), p10: q(.1), p25: q(.25), p50: q(.5), p75: q(.75), p90: q(.9), up: a.filter(v => v > d0e[1]).length / N}; });
  }
  legend("fan", [{label: "Mitad central (25–75%)", color: C(0), box: 1}, {label: "80% de los casos (10–90%)", color: "color-mix(in srgb, var(--s1) 30%, transparent)", box: 1}, {label: "Camino sin sorpresas", color: "var(--ink)", dash: 1}]);
  const host = document.getElementById("ch-fan");
  const svg = d3.select(host).append("svg").attr("role", "img").attr("aria-label", "Abanico de trayectorias posibles de la deuda pública en % del PIB");
  let FD = [];
  fanRef.draw = () => {
    if (host.closest("section[hidden]")) return;
    FD = fanData();
    const W = host.clientWidth || 600, H = 220, m = {t: 10, r: 10, b: 26, l: 46};
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("height", H).selectAll("*").remove();
    const x = d3.scalePoint(FD.map(f => f.c), [m.l, W - m.r]).padding(0.2);
    const det = simPath().map(c => c.v.d);
    const y = d3.scaleLinear([0, d3.max([...FD.map(f => f.p90), ...det]) * 1.05], [H - m.b, m.t]).nice(5);
    svg.append("g").attr("class", "gridl").selectAll("line").data(y.ticks(5)).join("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
    svg.append("g").attr("class", "ax").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(6).tickFormat(v => num(v, 0))).call(g => g.select(".domain").remove());
    const every = Math.ceil(FD.length / Math.max(1, Math.floor((W - m.l) / 60)));
    svg.append("g").attr("class", "ax").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickSizeOuter(0).tickFormat((c, i) => i % every === 0 ? c : ""));
    const ar = (a, b) => d3.area().x(f => x(f.c)).y0(f => y(f[a])).y1(f => y(f[b]));
    svg.append("path").datum(FD).attr("fill", "var(--s1)").attr("opacity", 0.22).attr("d", ar("p10", "p90"));
    svg.append("path").datum(FD).attr("fill", "var(--s1)").attr("opacity", 0.5).attr("d", ar("p25", "p75"));
    svg.append("path").datum(FD).attr("fill", "none").attr("stroke", "var(--s1)").attr("stroke-width", 2).attr("d", d3.line().x(f => x(f.c)).y(f => y(f.p50)));
    svg.append("path").datum(det).attr("fill", "none").attr("stroke", "var(--ink)").attr("stroke-width", 1.5).attr("stroke-dasharray", "5 4").attr("d", d3.line().x((v, i) => x(FD[i].c)).y(v => y(v)));
    svg.append("g").selectAll("rect").data(FD).join("rect").attr("x", f => x(f.c) - x.step() / 2).attr("width", x.step()).attr("y", m.t).attr("height", H - m.b - m.t).attr("fill", "transparent")
      .on("pointermove", (ev, f) => showTip(ev, f.c, [["var(--s1)", "Mediana", num(f.p50, 1) + "% PIB"], ["var(--s1)", "Mitad central", num(f.p25, 0) + "–" + num(f.p75, 0) + "%"], ["var(--s1)", "80% de los casos", num(f.p10, 0) + "–" + num(f.p90, 0) + "%"], ["var(--ink2)", "Casos con más deuda que hoy", num(f.up * 100, 0) + "%"]], "Simulación con supuestos elegidos; no es una proyección oficial"))
      .on("pointerleave", hideTip);
    const last = FD.at(-1);
    rd("fan", `En 10 años, en la mitad de los casos la deuda queda entre **${num(last.p25, 0)}% y ${num(last.p75, 0)}% del PIB**; en el 80%, entre ${num(last.p10, 0)}% y ${num(last.p90, 0)}%. En **${num(last.up * 100, 0)}%** de las simulaciones termina por encima del ${num(d0e[1], 1)}% actual.`);
  };
  charts.push(fanRef);
}

// ============================================================ SECTOR EXTERNO
const BK = ["bienes", "serv", "ip", "is"], BL = {bienes: "Bienes", serv: "Servicios", ip: "Ingreso primario (rentas)", is: "Ingreso secundario"};
const FK = ["ide", "cart", "otra", "resv"], FL = {ide: "Inversión directa", cart: "Inversión de cartera", otra: "Otra inversión", resv: "Activos de reserva"};
const BCOL = {bienes: C(0), serv: C(1), ip: C(2), is: C(3), ide: C(0), cart: C(1), otra: C(2), resv: C(3)};
const bop = tchart({id: "ch-bop", h: 240, freq: "Q", unitShort: "US$ M", srcText: "INDEC – Balanza de pagos (MBP6)", int: true, nd: 0,
  stack: () => st.drill.bop
    ? {rows: BOP, keys: FK, labels: FL, colors: BCOL, total: "cf", totalLabel: "Cuenta financiera (neta)", freq: "Q", hi: r => st.drill.bopQ && +r.d === +st.drill.bopQ}
    : {rows: BOP, keys: BK, labels: BL, colors: BCOL, total: "cc", totalLabel: "Cuenta corriente", freq: "Q", onSeg: (k, r) => { st.drill.bop = true; st.drill.bopQ = r.d; drawBopChrome(); bop.draw(); }},
  table: () => {
    const fk = st.drill.bop ? FK : BK, lb = st.drill.bop ? FL : BL, tot = st.drill.bop ? "cf" : "cc";
    return {head: ["Trimestre", st.drill.bop ? "Cuenta financiera" : "Cuenta corriente", ...fk.map(k => lb[k])], rows: BOP.filter(r => inR(r.d)).slice().reverse().map(r => [fd(r.d, "Q"), num(r[tot], 0), ...fk.map(k => num(r[k], 0))])};
  }});
foot("bop", [], bop.cfg.table, "INDEC – Balanza de pagos (MBP6, trimestral) vía datos.gob.ar · Último dato: " + fd(BOP.at(-1).d, "Q"));
function drawBopChrome() {
  const cr = document.getElementById("cr-bop"); cr.replaceChildren();
  if (st.drill.bop) {
    const b = el("button", null, "Cuenta corriente"); b.type = "button"; b.onclick = () => { st.drill.bop = false; drawBopChrome(); bop.draw(); };
    cr.append(b, document.createTextNode(" › Cuenta financiera" + (st.drill.bopQ ? " (resaltado " + fd(st.drill.bopQ, "Q") + ")" : "")));
    document.getElementById("h-bop").textContent = "Cuenta financiera por componente";
    document.getElementById("sb-bop").textContent = "US$ millones. Signo MBP6: positivo = adquisición neta de activos externos mayor que el aumento de pasivos.";
    legend("bop", [...FK.map(k => ({label: FL[k], color: BCOL[k], box: 1})), {label: "Cuenta financiera (punto)", color: "var(--ink)", box: 1}]);
  } else {
    document.getElementById("h-bop").textContent = "Cuenta corriente por componente";
    document.getElementById("sb-bop").textContent = "US$ millones por trimestre. Toque una barra para ver cómo se financió (cuenta financiera).";
    legend("bop", [...BK.map(k => ({label: BL[k], color: BCOL[k], box: 1})), {label: "Cuenta corriente (punto)", color: "var(--ink)", box: 1}]);
  }
}
drawBopChrome();

legend("trade", [{label: "Exportaciones", color: C(0)}, {label: "Importaciones", color: C(1)}, {label: "Saldo (barras)", color: "var(--pos)", box: 1}]);
tchart({id: "ch-trade", h: 180, nd: 0, int: true, unitShort: "US$ M", series: () => [line("expo", 0, {label: "Exportaciones"}), line("impo", 1, {label: "Importaciones"})], src: ["expo", "impo"], footId: "trade",
  table: () => { const e = ser("expo").p.filter(p => inR(p[0])).reverse(); const im = new Map(ser("impo").p.map(p => [+p[0], p[1]])); return {head: ["Mes", "Exportaciones", "Importaciones", "Saldo"], rows: e.map(p => [fd(p[0], "M"), num(p[1], 0), num(im.get(+p[0]), 0), num(p[1] - im.get(+p[0]), 0)])}; }});
tchart({id: "ch-trade2", h: 110, nd: 0, int: true, unitShort: "US$ M", series: () => [{label: "Saldo comercial", data: ser("saldo").p, kind: "bar", diverge: true, freq: "M", color: C(0)}], src: ["saldo"]});

const TCR = ["itcrm", "itcr_br", "itcr_us", "itcr_cn", "itcr_eu"];
const tcrS = () => TCR.map((k, i) => line(k, i, {label: k === "itcrm" ? "Multilateral (ITCRM)" : S[k].label.replace("ITCR bilateral ", "").replace(/ \(.*/, ""), off: st.off.tcr.has(k), w: k === "itcrm" ? 2.5 : 2}));
const tcrChart = tchart({id: "ch-tcr", h: 240, nd: 1, series: tcrS, src: ["itcrm"], footId: "tcr", tipNote: "suba = depreciación real"});
function drawTcrLegend() { legend("tcr", tcrS().map(s => ({k: s.k, label: s.label, color: s.color, off: s.off})), it => { st.off.tcr.has(it.k) ? st.off.tcr.delete(it.k) : st.off.tcr.add(it.k); if (st.off.tcr.size === TCR.length) st.off.tcr.delete(it.k); drawTcrLegend(); tcrChart.draw(); }); }
drawTcrLegend();

tchart({id: "ch-res", h: 230, nd: 0, int: true, unitShort: "US$ M", series: () => [line("reservas", 0, {label: "Reservas brutas"})], src: ["reservas"], footId: "res"});
const meres = S.me_res.data.at(-1);
document.getElementById("nt-res").textContent = `La deuda en moneda extranjera de la Administración Central equivale a ${num(meres[1], 0)}% de las reservas (${debtLab(meres[0])}, Secretaría de Finanzas).`;

// ============================================================ KPIs (valor al cierre del período elegido)
const annualP = arr => arr.map(([l, v]) => [debtDate(l), v]);
const ccRoll = BOP.map((r, i) => i >= 3 ? [r.d, BOP.slice(i - 3, i + 1).reduce((a, b) => a + b.cc, 0)] : null).filter(Boolean);
const KP = [
  {l: "PIB real, var. i.a.", p: () => ser("pib_yoy").p, f: "Q", u: "%", card: "c-contrib", sec: "real", good: 1, src: "INDEC"},
  {l: "Brecha de producto (HP)", p: () => ser("gap").p, f: "M", u: "%", card: "c-gap", sec: "real", src: "Cálculo propio s/ INDEC"},
  {l: "Desocupación", p: () => ser("desocup").p, f: "Q", u: "%", card: "c-desocup", sec: "social", good: -1, src: "INDEC – EPH"},
  {l: "Salario real privado registrado", p: () => ser("sal_priv").p, f: "M", u: "2017=100", card: "c-sal", sec: "social", good: 1, src: "INDEC"},
  {l: "Pobreza (personas)", p: () => ser("pobreza").p, f: "S", u: "%", card: "c-pob", sec: "social", good: -1, src: "INDEC – EPH"},
  {l: "Inflación interanual", p: () => ser("ipc_a").p, f: "M", u: "%", card: "c-inf", sec: "precios", good: -1, src: "INDEC vía BCRA"},
  {l: "Inflación esperada 12 meses (REM)", p: () => ser("rem12").p, f: "M", u: "%", card: "c-inf", sec: "precios", good: -1, src: "BCRA"},
  {l: "Tasa real ex ante (TAMAR)", p: () => ser("real_rate").p, f: "M", u: "%", card: "c-rate", sec: "precios", src: "Cálculo propio s/ BCRA"},
  {l: "Resultado primario SPN", p: () => FIS.map(a => [new Date(Date.UTC(+a.y, 11, 31)), a.rp]), f: "A", u: "% PIB", card: "c-fis", sec: "fiscal", good: 1, src: "Hacienda / INDEC"},
  {l: "Deuda bruta Adm. Central", p: () => annualP(S.deuda_pib.data), f: "debt", u: "% PIB", card: "c-debt", sec: "fiscal", good: -1, src: "Sec. de Finanzas"},
  {l: "Cuenta corriente, últimos 4 trim.", p: () => ccRoll, f: "Q", u: "US$ M", n: 0, card: "c-bop", sec: "externo", good: 1, src: "INDEC"},
  {l: "Reservas internacionales", p: () => ser("reservas").p, f: "M", u: "US$ M", n: 0, card: "c-res", sec: "externo", good: 1, src: "BCRA"},
  {l: "Tipo de cambio real multilateral", p: () => ser("itcrm").p, f: "M", u: "", card: "c-tcr", sec: "externo", src: "BCRA"},
];
function atTo(p) { let i = -1; for (let j = 0; j < p.length; j++) if (p[j][0] <= st.to) i = j; return i; }
function yearAgo(p, i) { const t = +p[i][0] - 360 * DAY; let k = -1; for (let j = 0; j <= i; j++) if (+p[j][0] <= t) k = j; return k; }
function labOf(k, d) { if (k.f === "debt") { const e = S.deuda_pib.data.find(q => +debtDate(q[0]) === +d); return e ? debtLab(e[0]) : fd(d, "A"); } return fd(d, k.f); }
function drawKpis() {
  const box = document.getElementById("kpis"); box.replaceChildren();
  KP.forEach(k => {
    const p = k.p(), i = atTo(p); if (i < 0) return;
    const j = yearAgo(p, i), v = p[i][1], dv = j >= 0 ? v - p[j][1] : null;
    const b = el("button", "kpi"); b.type = "button";
    b.append(el("div", "l", k.l));
    const vv = el("div", "v", num(v, k.n ?? 1)); if (k.u) vv.append(el("small", null, k.u)); b.append(vv);
    let dtxt = labOf(k, p[i][0]);
    if (dv != null) {
      const better = k.good ? Math.sign(dv) === k.good : null;
      dtxt += " · " + sgn(dv, k.n ?? 1) + (k.u === "%" || k.u === "% PIB" ? " pp" : "") + " en un año" + (better == null || Math.abs(dv) < 1e-9 ? "" : better ? " ▲ mejora" : " ▼ empeora");
    }
    b.append(el("div", "d", dtxt));
    const sp = p.filter(q => q[0] >= st.from && q[0] <= st.to);
    if (sp.length > 1) {
      const s = d3.create("svg").attr("viewBox", "0 0 100 28").attr("preserveAspectRatio", "none");
      const x = d3.scaleUtc(d3.extent(sp, q => q[0]), [1, 99]), y = d3.scaleLinear(d3.extent(sp, q => q[1]), [26, 2]);
      s.append("path").attr("d", d3.line().x(q => x(q[0])).y(q => y(q[1]))(sp)).attr("fill", "none").attr("stroke", "var(--s1)").attr("stroke-width", 1.6).attr("vector-effect", "non-scaling-stroke");
      b.append(s.node());
    }
    b.append(el("div", "f", "Fuente: " + k.src));
    b.setAttribute("aria-label", `${k.l}: ${num(v, k.n ?? 1)} ${k.u}. ${dtxt}. Fuente: ${k.src}. Ir al gráfico`);
    b.onclick = () => { if (st.sector !== "all" && st.sector !== k.sec) setSector("all"); const c = document.getElementById(k.card); c.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center"}); c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 1600); };
    box.append(b);
  });
}

// ============================================================ Matriz de riesgos (Módulo 12)
const RAM = [
  ["Sector real", "PIB real, var. i.a. (%)", () => ser("pib_yoy").p, "Q", 1],
  ["Sector real", "Brecha de producto (%)", () => ser("gap").p, "M", 0],
  ["Social", "Desocupación (%)", () => ser("desocup").p, "Q", -1],
  ["Social", "Salario real privado registrado (2017 = 100)", () => ser("sal_priv").p, "M", 1],
  ["Social", "Pobreza, % de personas", () => ser("pobreza").p, "S", -1],
  ["Precios", "Inflación interanual (%)", () => ser("ipc_a").p, "M", -1],
  ["Precios", "Expectativa REM 12 meses (%)", () => ser("rem12").p, "M", -1],
  ["Monetario-financiero", "Préstamos reales al sector privado, var. i.a. (%)", () => ser("prest_real").p, "M", 1],
  ["Fiscal", "Resultado primario (% PIB)", () => FIS.map(a => [new Date(Date.UTC(+a.y, 11, 31)), a.rp]), "A", 1],
  ["Fiscal", "Recaudación real, var. i.a. (%)", () => ser("rec_tot").p, "M", 1],
  ["Fiscal", "Deuda bruta Adm. Central (% PIB)", () => annualP(S.deuda_pib.data), "debt", -1],
  ["Fiscal", "Deuda en moneda extranjera (% del total)", () => annualP(S.deuda_me.data), "debt", -1],
  ["Externo", "Cuenta corriente, 4 trim. (US$ M)", () => ccRoll, "Q", 1],
  ["Externo", "Reservas brutas (US$ M)", () => ser("reservas").p, "M", 1],
  ["Externo", "Reservas brutas menos encajes (US$ M)", () => ser("res_sin_enc").p, "M", 1],
  ["Externo", "Deuda en moneda extranjera / reservas (%)", () => annualP(S.me_res.data), "debt", -1],
  ["Externo", "Tipo de cambio real multilateral (índice)", () => ser("itcrm").p, "M", 0],
];
let ramSaved = {};
try { ramSaved = JSON.parse(localStorage.getItem("macro-ar-ram") || "{}"); } catch (e) {}
function drawRam() {
  const tb = document.querySelector("#ram tbody"); tb.replaceChildren();
  RAM.forEach(([sec, lab, pf, f, good], idx) => {
    const p = pf(), i = atTo(p); if (i < 0) return; const j = yearAgo(p, i);
    const v = p[i][1], pv = j >= 0 ? p[j][1] : null, nd = Math.abs(v) >= 1000 ? 0 : 1;
    const tr = el("tr");
    tr.append(el("td", null, sec), el("td", null, lab), el("td", null, num(v, nd) + " (" + labOf({f}, p[i][0]) + ")"), el("td", null, pv == null ? "–" : num(pv, nd) + " (" + labOf({f}, p[j][0]) + ")"));
    const td = el("td");
    if (pv == null || !good) td.append(el("span", "st n", pv == null ? "–" : (v > pv ? "↑ sube" : v < pv ? "↓ baja" : "= igual") + " (neutral)"));
    else { const ok = Math.sign(v - pv) === good; td.append(el("span", "st " + (ok ? "g" : "b"), (ok ? "✓ mejora" : "✕ empeora"))); }
    tr.append(td);
    ["p", "i"].forEach(kind => {
      const c = el("td"), s = el("select"); s.id = `ram-${kind}-${idx}`; s.setAttribute("aria-label", (kind === "p" ? "Probabilidad: " : "Impacto: ") + lab);
      ["Sin calificar", "Baja", "Media", "Alta"].forEach(o => { const op = el("option", null, o); op.value = o; s.append(op); });
      s.value = ramSaved[s.id] || "Sin calificar";
      s.onchange = () => { ramSaved[s.id] = s.value; try { localStorage.setItem("macro-ar-ram", JSON.stringify(ramSaved)); } catch (e) {} };
      c.append(s); tr.append(c);
    });
    tb.append(tr);
  });
}

// ============================================================ PROFUNDIZACIÓN: fiscal, deuda y externo
// texto con **negritas** -> nodos DOM (los textos son propios, no del usuario)
function rich(node, s) { node.replaceChildren(); s.split(/\*\*/).forEach((t, i) => node.append(i % 2 ? el("b", null, t) : document.createTextNode(t))); return node; }
function seg(id, opts, get, set) {
  const box = document.getElementById(id); box.replaceChildren();
  opts.forEach(([k, l]) => { const b = el("button", "chip", l); b.type = "button"; b.setAttribute("aria-pressed", String(get() === k)); b.onclick = () => { set(k); seg(id, opts, get, set); }; box.append(b); });
}
// barras horizontales con valor y variación
function hbars(id, items, o) {
  const box = document.getElementById(id); box.replaceChildren();
  const g = el("div", "hb");
  const mx = d3.max(items, d => Math.abs(d.v)) || 1;
  items.forEach(d => {
    const tr = el("div", "tr"), fi = el("div", "fi"); fi.style.width = Math.max(0.5, Math.abs(d.v) / mx * 100) + "%"; fi.style.background = d.color; tr.append(fi);
    const val = el("span", "vv", o.fmt(d.v));
    if (d.delta != null) { const up = d.delta >= 0; const s = el("span", "dl " + (d.good == null ? "" : (up === (d.good > 0)) ? "up" : "dn"), " " + (up ? "▲ " : "▼ ") + sgn(d.delta, o.dnd ?? 1) + (o.du || "")); val.append(s); }
    g.append(el("span", null, d.label), tr, val);
    tr.addEventListener("pointermove", ev => showTip(ev, d.label, [[d.color, o.unit, o.fmt(d.v)]].concat(d.delta != null ? [["var(--ink2)", o.dlab, sgn(d.delta, o.dnd ?? 1) + (o.du || "")]] : []).concat(d.extra || []), o.src));
    tr.addEventListener("pointerleave", hideTip);
  });
  box.append(g);
}
const pctCh = (a, b) => b ? (a / b - 1) * 100 : null;

// ---- Fiscal: este año vs. el anterior (mismos meses, pesos constantes)
const YTD = M.fis_ytd;
let ytdMode = "sp";
const MESL = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
function drawYtd() {
  const cur = YTD.cur, prev = YTD.prev, y = YTD.year;
  document.getElementById("h-ytd").textContent = `¿Cómo viene ${y} frente a ${+y - 1}?`;
  rich(document.getElementById("sb-ytd"), `Enero a ${MESL[YTD.months - 1]} de cada año, en **billones de pesos de ${fd(P(YTD.base), "M")}** (ajustados por inflación). Muestra el último dato disponible: no depende del período elegido.`);
  const grp = ytdMode === "sp" ? cur.sp : cur.tax, pg = ytdMode === "sp" ? prev.sp : prev.tax;
  const items = Object.keys(grp).map(k => ({label: k, v: grp[k], delta: pctCh(grp[k], pg[k]), good: ytdMode === "sp" ? null : 1, color: ytdMode === "sp" ? C(1) : C(0)})).sort((a, b) => b.v - a.v);
  hbars("ch-ytd", items, {fmt: v => num(v, 1), unit: "Billones de $ constantes", dlab: `Variación real vs. ${+y - 1}`, du: "%", src: "IMIG – Secretaría de Hacienda, deflactado por IPC INDEC (cálculo propio)"});
}
seg("sw-ytd", [["sp", "Gasto primario"], ["tax", "Ingresos"]], () => ytdMode, k => { ytdMode = k; drawYtd(); drawNarrative(); });
drawYtd();
foot("ytd", [], () => {
  const rows = [];
  [["Ingresos totales", "ing"], ["Gasto primario", "gp"], ["Resultado primario", "rp"], ["Intereses", "int"], ["Resultado financiero", "rf"]].forEach(([l, k]) => rows.push([l, num(YTD.prev[k], 2), num(YTD.cur[k], 2), k === "rp" || k === "rf" ? "–" : sgn(pctCh(YTD.cur[k], YTD.prev[k]), 1)]));
  Object.keys(YTD.cur.tax).forEach(k => rows.push(["Ingresos: " + k, num(YTD.prev.tax[k], 2), num(YTD.cur.tax[k], 2), sgn(pctCh(YTD.cur.tax[k], YTD.prev.tax[k]), 1)]));
  Object.keys(YTD.cur.sp).forEach(k => rows.push(["Gasto: " + k, num(YTD.prev.sp[k], 2), num(YTD.cur.sp[k], 2), sgn(pctCh(YTD.cur.sp[k], YTD.prev.sp[k]), 1)]));
  return {head: ["Concepto (ene–" + MES[YTD.months - 1] + ")", +YTD.year - 1 + " (billones $)", YTD.year + " (billones $)", "Var. real %"], rows};
}, ["Secretaría de Hacienda – IMIG (base caja)", "https://www.economia.gob.ar/onp/", "deflactado por IPC INDEC, cálculo propio"]);

// ---- Fiscal: composición de ingresos y gasto por año
const TAXK = Object.keys(FIS[0].tax);
const SPMERGE = {"Transferencias a provincias": "Provincias, universidades y otros", "Universidades, empresas y otros": "Provincias, universidades y otros"};
const spG = sp => { const o = {}; Object.entries(sp).forEach(([k, v]) => { const kk = SPMERGE[k] || k; o[kk] = (o[kk] || 0) + v; }); return o; };
const SPK = Object.keys(spG(FIS[0].sp));
let compMode = "sp";
const compKeys = () => (compMode === "sp" ? SPK : TAXK).map((k, i) => ({k, label: k, color: C(i)}));
function drawCompLegend() { legend("comp", compKeys().map(k => ({label: k.label, color: k.color, box: 1}))); }
const compChart = cchart({id: "ch-comp", h: 260, nd: 2, stack: true, unitShort: "% PIB", keys: compKeys, sel: () => st.drill.fis, aria: "Composición de ingresos o gasto primario por año",
  cats: () => FIS.map(f => ({c: f.y, date: new Date(Date.UTC(+f.y, 11, 31)), v: compMode === "sp" ? spG(f.sp) : f.tax})),
  tipExtra: c => [["var(--ink)", compMode === "sp" ? "Gasto primario total" : "Ingresos totales", num(d3.sum(Object.values(c.v)), 1) + " % PIB"]],
  srcText: "Secretaría de Hacienda (IMIG) y PIB nominal INDEC – cálculo propio",
  onClick: c => { st.drill.fis = c.c; setRange(new Date(Date.UTC(+c.c, 0, 1)), new Date(Date.UTC(+c.c, 11, 31)), null); }});
seg("sw-comp", [["sp", "Gasto primario"], ["tax", "Ingresos"]], () => compMode, k => { compMode = k; drawCompLegend(); compChart.draw(); drawNarrative(); });
drawCompLegend();
foot("comp", [], () => { const ks = compKeys(); return {head: ["Año", ...ks.map(k => k.label), "Total"], rows: FIS.slice().reverse().map(f => { const v = compMode === "sp" ? spG(f.sp) : f.tax; return [f.y, ...ks.map(k => num(v[k.k], 2)), num(d3.sum(Object.values(v)), 2)]; })}; },
  ["Secretaría de Hacienda – IMIG (base caja)", "https://www.economia.gob.ar/onp/", "% del PIB nominal INDEC, cálculo propio"]);

// ---- Deuda: por acreedor/instrumento
const DB = M.debt_by;
const URL_FIN = "https://www.argentina.gob.ar/economia/finanzas/datos-trimestrales-de-la-deuda";
const dbSel = document.getElementById("dbSel");
DB.dates.forEach((d, i) => { const o = el("option", null, d); o.value = i; dbSel.append(o); });
dbSel.value = DB.dates.length - 1;
function drawDebtBy() {
  const i = +dbSel.value;
  const items = DB.rows.map(([l, v], k) => ({label: l, v: v[i], delta: i > 0 ? v[i] - v[0] : null, good: null, color: C(k), extra: [["var(--ink2)", "Participación", num(v[i] / DB.total[i] * 100, 1) + "%"]]}));
  hbars("ch-debtby", items, {fmt: v => num(v, 1), unit: "Miles de millones de US$", dlab: "Cambio desde " + DB.dates[0], src: "Secretaría de Finanzas – Deuda de la Administración Central (A.2.1)"});
}
dbSel.onchange = () => { drawDebtBy(); drawNarrative(); };
drawDebtBy();
foot("debtby", [], () => ({head: ["Instrumento / acreedor", ...DB.dates], rows: DB.rows.map(([l, v]) => [l, ...v.map(x => num(x, 2))]).concat([["Deuda bruta total", ...DB.total.map(x => num(x, 2))]])}),
  ["Secretaría de Finanzas – Datos trimestrales de la deuda (cuadro A.2.1)", URL_FIN, "miles de millones de US$ al tipo de cambio de cada trimestre · Último dato: " + DB.dates.at(-1)]);

// ---- Deuda: por moneda
const DCUR = M.debt_cur, DCT = d3.sum(DCUR, d => d[1]);
hbars("ch-debtcur", DCUR.map(([l, v], k) => ({label: l, v, color: C(k), extra: [["var(--ink2)", "Participación", num(v / DCT * 100, 1) + "%"]]})).sort((a, b) => b.v - a.v),
  {fmt: v => num(v, 1) + " · " + num(v / DCT * 100, 0) + "%", unit: "Miles de millones de US$", src: "Secretaría de Finanzas – Deuda por moneda y tasa (A.1.4)"});
foot("debtcur", [], () => ({head: ["Moneda", "Miles de millones de US$", "% del total"], rows: DCUR.map(([l, v]) => [l, num(v, 2), num(v / DCT * 100, 1)])}),
  ["Secretaría de Finanzas – Deuda por moneda y tasa (cuadro A.1.4)", URL_FIN, "saldo al " + DB.dates.at(-1)]);

// ---- Deuda: perfil de vencimientos
const MAT = M.maturities;
const matLab = y => y === MAT.years[0] ? y + " (2º sem.)" : "" + y;
document.getElementById("sb-mat").textContent = `Pagos programados de capital e intereses de la deuda vigente al ${DB.dates.at(-1)}, miles de millones de US$ (tipo de cambio de esa fecha). ${MAT.years[0]}: solo julio a diciembre.`;
legend("mat", [{label: "Capital", color: C(0), box: 1}, {label: "Intereses", color: C(1), box: 1}]);
cchart({id: "ch-mat", h: 220, nd: 1, stack: true, unitShort: "mil M US$", aria: "Vencimientos anuales de deuda",
  keys: () => [{k: "cap", label: "Capital", color: C(0)}, {k: "int", label: "Intereses", color: C(1)}],
  cats: () => MAT.years.map((y, i) => ({c: matLab(y), v: {cap: MAT.cap[i], int: MAT.int[i]}})),
  tipExtra: c => [["var(--ink)", "Total", num(c.v.cap + c.v.int, 1) + " mil M US$"]], srcText: "Secretaría de Finanzas – Perfil anual de vencimientos (A.3.6)"});
foot("mat", [], () => ({head: ["Año", "Capital", "Intereses", "Total"], rows: MAT.years.map((y, i) => [matLab(y), num(MAT.cap[i], 2), num(MAT.int[i], 2), num(MAT.cap[i] + MAT.int[i], 2)])}),
  ["Secretaría de Finanzas – Perfil anual de vencimientos (cuadro A.3.6)", URL_FIN, "deuda en situación de pago normal"]);

// ---- Simulador: escenarios ilustrativos
const SCN = [["base", "Base (datos actuales)"], ["alto", "Más crecimiento (g +2 pp)"], ["estres", "Estrés (r +3 pp, g −2 pp, sp 0)"]];
const simBase = {...sim};
let scn = "base";
seg("sw-sim", SCN, () => scn, k => {
  scn = k; const s = {...simBase};
  if (k === "alto") s.g += 2;
  if (k === "estres") { s.r += 3; s.g -= 2; s.p = 0; }
  Object.keys(IN).forEach(q => { sim[q] = +s[q].toFixed(1); document.getElementById(IN[q]).value = sim[q]; });
  simChart.draw(); simText();
});

// ---- Externo: cuenta corriente % PIB
cchart({id: "ch-ccpib", h: 200, nd: 1, signed: true, unitShort: "% PIB", aria: "Cuenta corriente anual en % del PIB",
  keys: () => [{k: "v", label: "Cuenta corriente", color: "var(--pos)", colorOf: v => v >= 0 ? "var(--pos)" : "var(--neg)"}],
  cats: () => S.cc_pib.data.map(([y, v]) => ({c: y, date: new Date(Date.UTC(+y, 11, 31)), v: {v}})), srcText: S.cc_pib.source});
foot("ccpib", ["cc_pib"], () => ({head: ["Año", "Cuenta corriente, % del PIB"], rows: S.cc_pib.data.slice().reverse().map(([y, v]) => [y, sgn(v, 2)])}));

// ---- Externo: composición del comercio
let xMode = "x";
const TX = () => xMode === "x" ? M.trade_x : M.trade_m;
const xKeys = () => Object.keys(TX().l12).map((k, i) => ({k, label: k, color: C(i)}));
const l12Lab = () => "12m a " + fd(P(TX().last), "M");
function drawXLegend() { legend("xcomp", xKeys().map(k => ({label: k.label, color: k.color, box: 1}))); }
const xChart = cchart({id: "ch-xcomp", h: 250, nd: 0, stack: true, unitShort: "US$ M", keys: xKeys, aria: "Exportaciones o importaciones por rubro",
  cats: () => [...TX().years.map(r => ({c: r.y, date: new Date(Date.UTC(+r.y, 11, 31)), v: r.v})), {c: l12Lab(), date: P(TX().last), v: TX().l12}],
  tipExtra: c => [["var(--ink)", "Total", num(d3.sum(Object.values(c.v)), 0) + " US$ M"]], srcText: "INDEC – Intercambio Comercial Argentino (ICA)"});
seg("sw-xcomp", [["x", "Exportaciones"], ["m", "Importaciones"]], () => xMode, k => { xMode = k; drawXLegend(); xChart.draw(); drawNarrative(); });
drawXLegend();
const URL_ICA = "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-2-40";
foot("xcomp", [], () => { const ks = xKeys(); const cs = [...TX().years.map(r => [r.y, r.v]), [l12Lab(), TX().l12], ["12m previos", TX().p12]]; return {head: ["Período", ...ks.map(k => k.label), "Total"], rows: cs.reverse().map(([c, v]) => [c, ...ks.map(k => num(v[k.k], 0)), num(d3.sum(Object.values(v)), 0)])}; },
  ["INDEC – Intercambio Comercial Argentino, vía datos.gob.ar", URL_ICA, "US$ millones · Último dato: " + fd(P(M.trade_x.last), "M")]);

// ---- Externo: destinos
const DS = M.dest;
document.getElementById("sb-dest").textContent = `Exportaciones de los 12 meses a ${fd(P(DS.last), "M")}, millones de US$. El número a la derecha compara con los 12 meses anteriores.`;
const destItems = () => Object.keys(DS.l12).filter(k => k !== "Total").map((k, i) => ({label: k, v: DS.l12[k], delta: pctCh(DS.l12[k], DS.p12[k]), good: 1, color: k === "Resto del mundo" ? "var(--mid)" : C(i), extra: [["var(--ink2)", "Participación", num(DS.l12[k] / DS.l12.Total * 100, 1) + "%"]]}));
hbars("ch-dest", destItems().sort((a, b) => (a.label === "Resto del mundo") - (b.label === "Resto del mundo") || b.v - a.v), {fmt: v => num(v, 0), unit: "US$ millones", dlab: "Variación vs. 12 meses previos", du: "%", src: "INDEC – Exportaciones por país"});
foot("dest", [], () => ({head: ["Destino", "12 meses previos", "Últimos 12 meses", "Var. %", "Participación %"], rows: Object.keys(DS.l12).map(k => [k, num(DS.p12[k], 0), num(DS.l12[k], 0), sgn(pctCh(DS.l12[k], DS.p12[k]), 1), num(DS.l12[k] / DS.l12.Total * 100, 1)])}),
  ["INDEC – Exportaciones por países y regiones, vía datos.gob.ar", URL_ICA, "Último dato: " + fd(P(DS.last), "M")]);

// ---- Externo: cobertura de reservas y compras del BCRA
tchart({id: "ch-cov", h: 210, nd: 1, unitShort: "meses", ref: 3, refLabel: "3 meses: referencia tradicional", zero: true, series: () => [line("res_meses", 0, {label: "Meses de importaciones"})], src: ["res_meses"], footId: "cov"});

// ---- Módulo 11: deuda externa total por sector y métrica ARA
const EXT = M.ext_rows.map(r => ({...r, d: P(r.d)})), EXK = ["gob", "bcra", "bancos", "emp", "grupo"];
const EXC = Object.fromEntries(EXK.map((k, i) => [k, C(i)]));
legend("ext", EXK.map(k => ({label: M.ext_labels[k], color: EXC[k], box: 1})));
const extChart = tchart({id: "ch-ext", h: 240, freq: "Q", unitShort: "mil M US$", srcText: "INDEC – Deuda externa por sector residente", nd: 1,
  stack: () => ({rows: EXT, keys: EXK, labels: M.ext_labels, colors: EXC, total: "tot", totalLabel: "Deuda externa total", freq: "Q"}),
  table: () => ({head: ["Trimestre", "Total", ...EXK.map(k => M.ext_labels[k])], rows: EXT.filter(r => inR(r.d)).slice().reverse().map(r => [fd(r.d, "Q"), num(r.tot, 1), ...EXK.map(k => num(r[k], 1))])})});
foot("ext", ["ext_tot", "ext_x"], extChart.cfg.table, "INDEC – Estadísticas de deuda externa (archivo EXD, trimestral) · Último dato: " + fd(EXT.at(-1).d, "Q"));
const araS = () => [line("ara_flot", 0, {label: "Con tipo de cambio flotante"}), line("ara_fijo", 1, {label: "Con tipo de cambio fijo"})];
legend("ara", araS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-ara", h: 230, nd: 0, int: true, freq: "Q", unitShort: "% de la métrica", ref: 100, refLabel: "100%: mínimo adecuado (FMI)", zero: true, series: araS, src: ["ara_flot", "ara_fijo"], footId: "ara",
  table: () => ({head: ["Trimestre", "Reservas brutas", "Exportaciones 12 m", "M3 en US$", "Deuda corto plazo", "Otros pasivos", "ARA flotante", "% flotante", "ARA fijo", "% fijo"], rows: M.ara.slice().reverse().map(a => [fd(P(a.d), "Q"), num(a.res, 0), num(a.x, 0), num(a.m2, 0), num(a.std, 0), num(a.ol, 0), num(a.flot, 0), num(a.r_flot, 0), num(a.fijo, 0), num(a.r_fijo, 0)])})});
tchart({id: "ch-compras", h: 210, nd: 0, int: true, unitShort: "US$ M", series: () => [{label: "Compras netas de divisas", data: ser("compras").p, kind: "bar", diverge: true, freq: "M", color: C(0)}], src: ["compras"], footId: "compras"});

function drawBlocks() { /* los bloques por período se redibujan con charts; los de último dato quedan fijos */ }

// ============================================================ DIAGNÓSTICO EN LENGUAJE SIMPLE (todo calculado con los datos)
const STL = {g: ["✓", "Fortaleza"], w: ["!", "A vigilar"], b: ["✕", "Debilidad"], n: ["○", "Contexto"]};
function vAt(p) { const i = atTo(p); if (i < 0) return null; const j = yearAgo(p, i); return {d: p[i][0], v: p[i][1], pv: j >= 0 ? p[j][1] : null, pd: j >= 0 ? p[j][0] : null}; }
const sumLast = (p, n) => { const i = atTo(p); if (i < n - 1) return null; return d3.sum(p.slice(i - n + 1, i + 1), q => q[1]); };
function card(id, items) {
  const box = document.getElementById("dg-" + id); box.replaceChildren();
  const h = el("p", "mod", "Diagnóstico en simple · con datos al " + fd(st.to, "M")); h.style.gridColumn = "1/-1"; h.style.margin = "0"; box.append(h);
  items.filter(Boolean).forEach(([s, t, p]) => {
    const c = el("div", "dg " + s), hh = el("div", "h"), ic = el("span", "ic", STL[s][0] + " " + STL[s][1]);
    hh.append(ic, el("span", null, t)); c.append(hh, rich(el("p"), p)); box.append(c);
  });
}
const rd = (id, s) => { const n = document.getElementById("rd-" + id); if (n) rich(n, s); };
const pp = v => num(Math.abs(v), 1);
function drawCourseNarr() {
  const ps = vAt(ser("pt_sr").p), pl = vAt(ser("pt_lr").p);
  if (ps && pl) rd("pt", `Con datos hasta ${fd(pl.d, "M")}, de cada 10% que sube el dólar, unos **${num(ps.v / 10, 1)} puntos** pasan a la inflación en 3 meses y **${num(pl.v / 10, 1)} puntos** a largo plazo` + (pl.pv != null ? ` (hace un año: ${num(pl.pv / 10, 1)}).` : "."));
  const tp = taylorPath().filter(p => p[0] <= st.to).at(-1), tmT = tp && tamarTEA.find(p => +p[0] === +tp[0]), tm = tmT || (tp && badlarTEA.find(p => +p[0] === +tp[0]));
  if (tp && tm) { const df = tm[1] - tp[1]; rd("taylor", `En ${fd(tp[0], "M")} la regla sugiere **${num(tp[1], 1)}%** y la ${tmT ? "TAMAR" : "BADLAR"} rinde **${num(tm[1], 1)}%** anual efectivo: ${Math.abs(df) < 2 ? "están cerca" : df < 0 ? `la tasa de mercado está **${num(-df, 1)} puntos por debajo**, una postura más expansiva que la regla` : `la tasa de mercado está **${num(df, 1)} puntos por encima**, una postura más contractiva que la regla`} (con r* = ${num(TY.r, 1)}% y meta = ${TY.p}%).`); }
  const pf = philFit();
  if (pf) rd("phil", `Entre ${fd(pf.from, "M")} y ${fd(pf.to, "M")}, cada punto de brecha de producto se asoció con **${sgn(pf.b, 1)} puntos** de inflación por encima de lo esperado, pero la relación es **${Math.abs(pf.r) < 0.3 ? "débil" : Math.abs(pf.r) < 0.6 ? "moderada" : "fuerte"}** (correlación ${num(pf.r, 2)}): ${Math.abs(pf.r) < 0.3 ? "la inflación se explicó sobre todo por otros factores, como los saltos del dólar y la inercia." : "la actividad ayuda a explicar las sorpresas de inflación."}`);
  else rd("phil", "Elegí un período de al menos 12 meses con datos para estimar la relación.");
  const fi = vAt(ser("fsi_irreg").p), fk = vAt(ser("fsi_capital").p), fl = vAt(ser("fsi_liq").p);
  if (fi && fk && fl) rd("fsi", `En ${fd(fi.d, "M")}, **${num(fi.v, 1)}%** de los préstamos al sector privado tenía atrasos` + (fi.pv != null ? ` (hace un año: ${num(fi.pv, 1)}%; ${fi.v > fi.pv + 0.3 ? "**subió**, señal a seguir" : fi.v < fi.pv - 0.3 ? "bajó" : "sin grandes cambios"})` : "") + `. El capital de los bancos equivale a **${num(fk.v, 1)}%** de sus activos de riesgo, muy por encima del mínimo, y la liquidez cubre **${num(fl.v, 1)}%** de los depósitos.`);
  const er = EXT.filter(r => r.d <= st.to).at(-1), ex = vAt(ser("ext_x").p);
  if (er) rd("ext", `A ${fd(er.d, "Q")}, la deuda externa total era de **US$ ${num(er.tot, 1)} mil millones**: ${num(er.gob / er.tot * 100, 0)}% del Gobierno, ${num(er.emp / er.tot * 100, 0)}% de empresas y ${num(er.bcra / er.tot * 100, 0)}% del BCRA.` + (ex ? ` Equivale a **${num(ex.v / 100, 1)} años de exportaciones** (${num(ex.v, 0)}% de lo exportado en 12 meses)` + (ex.pv != null ? `; hace un año eran ${num(ex.pv / 100, 1)} años.` : ".") : ""));
  const af = vAt(ser("ara_flot").p), aj = vAt(ser("ara_fijo").p);
  if (af && aj) rd("ara", `A ${fd(af.d, "Q")}, las reservas brutas cubren **${num(af.v, 0)}%** de la métrica ARA con tipo de cambio flotante ${af.v >= 100 ? "(por encima del mínimo de 100%)" : "(por debajo del mínimo de 100%)"} y **${num(aj.v, 0)}%** con la versión para tipo de cambio fijo. Como usa reservas brutas, la cobertura real es menor.`);
  const Y = st.to.getUTCFullYear(), fc = FIS.filter(f => f.capb != null && +f.y <= Y).at(-1);
  if (fc) rd("capb", `En ${fc.y} el resultado primario fue **${sgn(fc.rp, 2)}% del PIB**; sin el efecto del ciclo, **${sgn(fc.capb, 2)}%**.` + (fc.imp_aj != null ? ` La postura fiscal fue **${fc.imp_aj < -0.3 ? "contractiva" : fc.imp_aj > 0.3 ? "expansiva" : "neutral"}**: el ajustado ${fc.imp_aj < 0 ? "mejoró" : "empeoró"} ${num(Math.abs(fc.imp_aj), 2)} puntos frente a ${+fc.y - 1}.` : ""));
}
function drawNarrative() {
  const Y = st.to.getUTCFullYear();
  // ---------------- sector real
  const gap = vAt(ser("gap").p), gdp = vAt(ser("pib_yoy").p), inv = vAt(ser("inv_rate").p);
  const invAvg = d3.mean(ser("inv_rate").p.filter(p => p[0] >= DMIN && p[0] <= st.to), p => p[1]);
  const cr = CONTRIB.filter(r => r.d <= st.to).at(-1);
  let drv = "";
  if (cr) { const ks = CK.filter(k => k !== "o").map(k => [k, cr[k]]).sort((a, b) => b[1] - a[1]); drv = ` El que más empujó fue **${M.contrib_labels[ks[0][0]].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}** (${sgn(ks[0][1], 1)} pp)` + (ks.at(-1)[1] < 0 ? ` y el que más restó, **${M.contrib_labels[ks.at(-1)[0]].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}** (${sgn(ks.at(-1)[1], 1)} pp).` : "."); }
  card("real", [
    gdp && [gdp.v >= 0 ? "g" : "b", gdp.v >= 0 ? `La economía crece ${num(gdp.v, 1)}% en un año` : `La economía se achica ${pp(gdp.v)}% en un año`,
      `Comparando el ${fd(gdp.d, "Q")} con el mismo trimestre del año anterior.` + drv],
    gap && [Math.abs(gap.v) <= 1 ? "g" : "w", gap.v < -1 ? "Produce por debajo de su capacidad" : gap.v > 1 ? "Produce por encima de su capacidad" : "Produce cerca de su capacidad normal",
      `La actividad está **${pp(gap.v)}% ${gap.v < 0 ? "por debajo" : "por encima"}** de su tendencia (${fd(gap.d, "M")}). ` + (gap.v < -1 ? "Hay capacidad ociosa: eso suele bajar la presión sobre los precios." : gap.v > 1 ? "Una economía recalentada suele presionar sobre los precios." : "Ni recalentada ni con mucha capacidad ociosa.")],
    inv && [inv.v >= invAvg ? "g" : "w", inv.v >= invAvg ? "La inversión está sobre su promedio" : "La inversión está bajo su promedio",
      `Se invierte el **${num(inv.v, 1)}% del PIB** (${fd(inv.d, "Q")}), contra un promedio de ${num(invAvg, 1)}% desde 2016. Sin más inversión es difícil crecer más rápido de forma sostenida.`],
  ]);
  if (gap) rd("gap", `En ${fd(gap.d, "M")} la economía está **${pp(gap.v)}% ${gap.v < 0 ? "por debajo" : "por encima"}** de su nivel de tendencia` + (gap.pv != null ? `; un año antes estaba ${pp(gap.pv)}% ${gap.pv < 0 ? "por debajo" : "por encima"}.` : "."));
  if (cr) rd("contrib", `En el ${fd(cr.d, "Q")} el PIB varió **${sgn(cr.pib, 1)}%**.` + drv);
  if (inv) rd("inv", `Tasa de inversión: **${num(inv.v, 1)}% del PIB** en el ${fd(inv.d, "Q")} (promedio desde 2016: ${num(invAvg, 1)}%).`);

  // ---------------- precios, moneda y crédito
  const ia = vAt(ser("ipc_a").p), rem = vAt(ser("rem12").p), rr = vAt(ser("real_rate").p), pr = vAt(ser("prest_real").p), im = vAt(ser("ipc_m").p);
  const fx = FX.filter(r => r[0] <= st.to).at(-1);
  const band = fx && fx[2] != null && fx[3] != null ? (fx[3] - fx[1]) / fx[1] * 100 : null;
  card("precios", [
    ia && [ia.pv != null && ia.v < ia.pv ? (ia.v < 10 ? "g" : "w") : "b", ia.pv != null && ia.v < ia.pv ? "La inflación baja" : "La inflación sube",
      `Los precios suben **${num(ia.v, 1)}% en un año** (${fd(ia.d, "M")})` + (ia.pv != null ? `; hace un año el ritmo era ${num(ia.pv, 1)}%.` : ".") + (ia.v >= 10 ? " Sigue lejos de una inflación de un dígito." : "")],
    rem && ia && [rem.v < ia.v ? "g" : "w", rem.v < ia.v ? "Se espera que siga bajando" : "No se espera que baje más",
      `Los analistas que encuesta el BCRA esperan **${num(rem.v, 1)}%** para los próximos 12 meses, ${rem.v < ia.v ? "por debajo" : "por encima"} del ${num(ia.v, 1)}% actual.`],
    rr && ["n", rr.v > 0 ? "El dinero en pesos es caro" : "El dinero en pesos es barato",
      `La tasa de interés le gana a la inflación esperada por **${sgn(rr.v, 1)} puntos**. ` + (rr.v > 0 ? "Conviene ahorrar en pesos y el crédito se encarece: la política monetaria frena la economía." : "Ahorrar en pesos pierde contra la inflación: la política monetaria empuja la economía.")],
    pr && [pr.v > 0 ? "g" : "w", pr.v > 0 ? "El crédito crece" : "El crédito se achica",
      `Los préstamos a familias y empresas ${pr.v > 0 ? "crecen" : "caen"} **${pp(pr.v)}% en términos reales** en un año (${fd(pr.d, "M")}).`],
    band != null && [band < 5 ? "w" : "n", band < 5 ? "El dólar está cerca del techo de la banda" : "El dólar está dentro de la banda",
      `El dólar mayorista ($ ${num(fx[1], 0)} el ${fd(fx[0], "D")}) tendría que subir **${num(band, 1)}%** para tocar el límite superior, donde el BCRA vende dólares.`],
  ]);
  if (ia) rd("inf", `En ${fd(ia.d, "M")}: inflación anual **${num(ia.v, 1)}%**` + (rem ? `; expectativa a 12 meses **${num(rem.v, 1)}%**.` : "."));
  if (im) { const a3 = d3.mean(ser("ipc_m").p.filter(p => p[0] <= st.to).slice(-3), p => p[1]); rd("infm", `Último mes (${fd(im.d, "M")}): **${num(im.v, 1)}%**. Promedio de los últimos 3 meses: ${num(a3, 1)}% mensual, que anualizado da ${num((Math.pow(1 + a3 / 100, 12) - 1) * 100, 0)}%.`); }
  if (rr) rd("rate", `Tasa real esperada: **${sgn(rr.v, 1)}%** (${fd(rr.d, "M")}). ${rr.v > 0 ? "Positiva: política contractiva." : "Negativa: política expansiva."}`);
  if (band != null) rd("fx", `El ${fd(fx[0], "D")} el dólar estaba en **$ ${num(fx[1], 2)}**, a ${num(band, 1)}% del techo ($ ${num(fx[3], 0)}) y ${num((fx[1] - fx[2]) / fx[2] * 100, 1)}% por encima del piso ($ ${num(fx[2], 0)}).`);
  else rd("fx", "El régimen de bandas rige desde el 14 de abril de 2025. Elegí un período posterior para ver la posición del dólar.");
  if (pr) rd("agg", `Préstamos al sector privado: **${sgn(pr.v, 1)}% real** en un año (${fd(pr.d, "M")}).`);

  // ---------------- sector público
  const fy = FIS.filter(f => +f.y <= Y).at(-1), fprev = fy && FIS.find(f => +f.y === +fy.y - 1);
  const dpib = vAt(annualP(S.deuda_pib.data)), dme = vAt(annualP(S.deuda_me.data)), vida = vAt(annualP(S.vida.data));
  const ytdRp = YTD.cur.rp, gpCh = pctCh(YTD.cur.gp, YTD.prev.gp), ingCh = pctCh(YTD.cur.ing, YTD.prev.ing);
  const m12 = MAT.cap[1] + MAT.int[1];
  card("fiscal", [
    fy && [fy.rp > 0 ? "g" : "b", fy.rp > 0 ? `Superávit primario en ${fy.y}` : `Déficit primario en ${fy.y}`,
      `Sin contar intereses, el Estado nacional ${fy.rp > 0 ? "gastó menos de lo que recaudó" : "gastó más de lo que recaudó"}: **${sgn(fy.rp, 1)}% del PIB**. ` + (fy.rf > 0 ? `Incluso pagando intereses (${num(fy.int, 1)}% del PIB) quedó en superávit (${sgn(fy.rf, 1)}%).` : `Con intereses (${num(fy.int, 1)}% del PIB) el resultado fue ${sgn(fy.rf, 1)}%.`)],
    fy && fprev && fy.imp != null && ["n", fy.imp > 0 ? "La política fiscal empujó la demanda" : "La política fiscal frenó la demanda",
      `El resultado primario pasó de ${sgn(fprev.rp, 1)}% a ${sgn(fy.rp, 1)}% del PIB: un impulso fiscal de **${sgn(fy.imp, 1)} pp**. ` + (fy.imp < 0 ? "El Estado sacó gasto neto de la economía (ajuste)." : "El Estado volcó más gasto neto a la economía.")],
    [ytdRp > 0 ? "g" : "b", `${YTD.year}: ${ytdRp > 0 ? "sigue el superávit" : "aparece déficit"}`,
      `Enero a ${MESL[YTD.months - 1]}: ingresos **${sgn(ingCh, 1)}%** y gasto primario **${sgn(gpCh, 1)}%** en términos reales frente a ${+YTD.year - 1}. Superávit primario acumulado: ${num(ytdRp, 1)} billones de pesos de hoy. (Último dato, no depende del período.)`],
    dpib && [dpib.v > 70 ? "w" : "g", dpib.v > 70 ? "La deuda es alta" : "La deuda está bajo el umbral de alerta",
      `Deuda bruta del Estado nacional: **${num(dpib.v, 1)}% del PIB** (${labOf({f: "debt"}, dpib.d)})` + (dpib.pv != null ? `, ${dpib.v < dpib.pv ? "bajando" : "subiendo"} desde ${num(dpib.pv, 1)}% un año antes.` : ".") + " El marco del FMI para emergentes (2013) usa 70% del PIB como umbral de alerta. Incluye deuda con el BCRA y otros organismos públicos."],
    dme && [dme.v > 50 ? "w" : "g", dme.v > 50 ? "Más de la mitad en moneda extranjera" : "La mayor parte está en pesos",
      `El **${num(dme.v, 0)}%** de la deuda está en dólares u otras monedas: una devaluación la encarece. Vida promedio: ${vida ? num(vida.v, 1) : "–"} años. Vencimientos de ${MAT.years[1]}: **US$ ${num(m12, 0)} mil millones** entre capital e intereses (incluye deuda en pesos, que suele renovarse).`],
  ]);
  if (fy) rd("fis", `En **${fy.y}**: ingresos ${num(fy.ing, 1)}% del PIB, gasto primario ${num(fy.gp, 1)}%, resultado primario **${sgn(fy.rp, 1)}%** y financiero **${sgn(fy.rf, 1)}%**.`);
  { const g = ytdMode === "sp" ? YTD.cur.sp : YTD.cur.tax, pg = ytdMode === "sp" ? YTD.prev.sp : YTD.prev.tax;
    const ch = Object.keys(g).map(k => [k, pctCh(g[k], pg[k]), g[k] - pg[k]]).sort((a, b) => a[2] - b[2]);
    const lo = ch[0], hi = ch.at(-1);
    rd("ytd", ytdMode === "sp" ? `El gasto primario ${gpCh < 0 ? "cae" : "sube"} **${pp(gpCh)}% real**. El rubro que más ${lo[2] < 0 ? "bajó" : "subió"} en pesos: **${lo[0].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}** (${sgn(lo[1], 1)}%); el que más subió: **${hi[0].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}** (${sgn(hi[1], 1)}%).`
      : `Los ingresos ${ingCh < 0 ? "caen" : "suben"} **${pp(ingCh)}% real**. El que más ${lo[2] < 0 ? "cayó" : "subió"} en pesos: **${lo[0].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}** (${sgn(lo[1], 1)}%); el que más creció: **${hi[0].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}** (${sgn(hi[1], 1)}%).`); }
  if (fy) { const v = compMode === "sp" ? spG(fy.sp) : fy.tax, pv = fprev && (compMode === "sp" ? spG(fprev.sp) : fprev.tax); const top = Object.entries(v).sort((a, b) => b[1] - a[1])[0];
    rd("comp", `En ${fy.y} el rubro más grande de ${compMode === "sp" ? "gasto" : "ingreso"} fue **${top[0].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}**: ${num(top[1], 1)}% del PIB, ${num(top[1] / d3.sum(Object.values(v)) * 100, 0)}% del total.` + (pv ? ` Frente a ${fprev.y}, el total pasó de ${num(d3.sum(Object.values(pv)), 1)}% a ${num(d3.sum(Object.values(v)), 1)}% del PIB.` : "")); }
  const rec = vAt(ser("rec_tot").p); if (rec) rd("rec", `En ${fd(rec.d, "M")} la recaudación total ${rec.v >= 0 ? "creció" : "cayó"} **${pp(rec.v)}% real** frente al mismo mes del año anterior.`);
  const ro = ROLL.filter(r => r.d <= st.to).at(-1); if (ro) rd("roll", `En los 12 meses a ${fd(ro.d, "M")}: ingresos **${num(ro.ing, 1)}** y gasto primario **${num(ro.gp, 1)} billones** de pesos de hoy; resultado primario ${sgn(ro.rp, 1)} billones.`);
  { const k = debtK, a = vAt(annualP(S[k].data)); if (a) rd("debt", `${S[k].label}: **${num(a.v, 1)}${k === "vida" ? " años" : "%"}** (${labOf({f: "debt"}, a.d)})` + (a.pv != null ? `; un año antes, ${num(a.pv, 1)}.` : ".")); }
  { const i = +dbSel.value, tot = DB.total[i], imf = DB.rows.find(r => r[0] === "FMI")[1][i], oi = DB.rows.find(r => /^Otros organismos/.test(r[0]))[1][i], bon = DB.rows.filter(r => /^Bonos|^Letras/.test(r[0])).reduce((a, r) => a + r[1][i], 0);
    rd("debtby", `Al ${DB.dates[i]} la deuda bruta suma **US$ ${num(tot, 0)} mil millones**: ${num(bon / tot * 100, 0)}% en bonos y letras, **${num(imf / tot * 100, 0)}% con el FMI** (US$ ${num(imf, 1)} mil M) y ${num(oi / tot * 100, 0)}% con otros organismos internacionales.`); }
  { const pes = DCUR.filter(d => /^Pesos/.test(d[0])).reduce((a, d) => a + d[1], 0), cer = DCUR[0][1];
    rd("debtcur", `**${num(pes / DCT * 100, 0)}%** de la deuda está en pesos (${num(cer / DCT * 100, 0)}% del total ajusta por inflación) y **${num(100 - pes / DCT * 100, 0)}%** en moneda extranjera.`); }
  { const mx = MAT.years.slice(1).reduce((b, y, i) => (MAT.cap[i + 1] + MAT.int[i + 1] > b[1] ? [y, MAT.cap[i + 1] + MAT.int[i + 1]] : b), [0, 0]);
    rd("mat", `El año con más pagos es **${mx[0]}**: US$ ${num(mx[1], 0)} mil millones. Desde ${MAT.years[4]} los vencimientos bajan a US$ ${num(d3.max(MAT.years.slice(4).map((y, i) => MAT.cap[i + 4] + MAT.int[i + 4])), 0)} mil millones o menos por año.`); }

  // ---------------- sector externo
  const ccp = S.cc_pib.data.filter(([y]) => +y <= Y).at(-1), cc4 = vAt(ccRoll), res = vAt(ser("reservas").p), cov = vAt(ser("res_meses").p), tcr = vAt(ser("itcrm").p);
  const tcrAvg = d3.mean(ser("itcrm").p.filter(p => p[0] >= DMIN), p => p[1]);
  const sal12 = sumLast(ser("saldo").p, 12), buyY = d3.sum(ser("compras").p.filter(p => p[0].getUTCFullYear() === Y && p[0] <= st.to), p => p[1]);
  const mer = vAt(annualP(S.me_res.data));
  const xe = M.trade_x, en = "Combustibles y energía", enSh = xe.l12[en] / d3.sum(Object.values(xe.l12)) * 100, enCh = pctCh(xe.l12[en], xe.p12[en]);
  card("externo", [
    cc4 && [cc4.v >= 0 ? "g" : "w", cc4.v >= 0 ? "Entran más dólares de los que salen" : "Salen más dólares de los que entran",
      `Cuenta corriente de los últimos 4 trimestres (${fd(cc4.d, "Q")}): **US$ ${num(cc4.v, 0)} millones**` + (ccp ? `. En ${ccp[0]} fue ${sgn(ccp[1], 1)}% del PIB.` : ".") + (cc4.v < 0 ? " El déficit hay que cubrirlo con inversiones, préstamos o reservas." : "")],
    sal12 != null && [sal12 >= 0 ? "g" : "b", sal12 >= 0 ? "Superávit comercial" : "Déficit comercial",
      `En los últimos 12 meses Argentina vendió al mundo **US$ ${num(Math.abs(sal12), 0)} millones ${sal12 >= 0 ? "más" : "menos"}** de lo que compró. La energía ya explica el **${num(enSh, 0)}%** de las exportaciones (${sgn(enCh, 0)}% en un año, último dato).`],
    res && [res.pv != null && res.v >= res.pv ? "g" : "b", res.pv != null && res.v >= res.pv ? "Las reservas suben" : "Las reservas bajan",
      `El BCRA tiene **US$ ${num(res.v, 0)} millones** (${fd(res.d, "M")})` + (res.pv != null ? `, ${sgn(res.v - res.pv, 0)} millones en un año.` : ".") + ` En ${Y} compró US$ ${num(buyY, 0)} millones en el mercado.` + (cov ? ` Alcanzan para ${num(cov.v, 1)} meses de importaciones.` : "")],
    mer && [mer.v > 100 ? "b" : "w", mer.v > 100 ? "La deuda en dólares supera las reservas" : "Reservas frente a la deuda en dólares",
      `La deuda del Tesoro en moneda extranjera equivale al **${num(mer.v, 0)}% de las reservas** brutas (${labOf({f: "debt"}, mer.d)}). Es la principal vulnerabilidad externa: depende de poder refinanciarla.`],
    tcr && [tcr.v < tcrAvg ? "w" : "n", tcr.v < tcrAvg ? "Argentina está más cara en dólares que su promedio" : "Argentina está más barata en dólares que su promedio",
      `El tipo de cambio real multilateral es **${num(tcr.v, 1)}**, ${num(Math.abs(tcr.v / tcrAvg - 1) * 100, 0)}% ${tcr.v < tcrAvg ? "por debajo" : "por encima"} de su promedio desde 2016 (${num(tcrAvg, 1)}). ` + (tcr.v < tcrAvg ? "Abarata importar y viajar, y le complica la competencia a quienes exportan." : "Ayuda a exportar y encarece importar.")],
  ]);
  if (ccp) rd("ccpib", `Último año completo (${ccp[0]}): cuenta corriente **${sgn(ccp[1], 1)}% del PIB**. Desde 2016 hubo déficit en ${S.cc_pib.data.filter(d => d[1] < 0).length} de ${S.cc_pib.data.length} años.`);
  { const r = BOP.filter(q => q.d <= st.to).at(-1); if (r) { const neg = BK.map(k => [k, r[k]]).sort((a, b) => a[1] - b[1])[0]; rd("bop", `En el ${fd(r.d, "Q")}: cuenta corriente **US$ ${num(r.cc, 0)} M**. El componente que más restó fue **${BL[neg[0]].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}** (US$ ${num(neg[1], 0)} M).`); } }
  { const T = TX(), tot = d3.sum(Object.values(T.l12)), ptot = d3.sum(Object.values(T.p12)); const top = Object.entries(T.l12).sort((a, b) => b[1] - a[1])[0];
    rd("xcomp", `En los 12 meses a ${fd(P(T.last), "M")} las ${xMode === "x" ? "exportaciones" : "importaciones"} suman **US$ ${num(tot, 0)} millones** (${sgn(pctCh(tot, ptot), 1)}% frente a los 12 meses previos). El rubro principal: **${top[0].replace(/^(\p{Lu})(?!\p{Lu})/u, c => c.toLowerCase()).replace(/\(([A-Z]+)\)/, "($1)")}**, ${num(top[1] / tot * 100, 0)}% del total.`); }
  { const it = destItems().filter(d => d.label !== "Resto del mundo").sort((a, b) => b.v - a.v); rd("dest", `Los principales compradores son **${it[0].label}** (${num(it[0].v / DS.l12.Total * 100, 0)}%), **${it[1].label}** y **${it[2].label}**. Entre los tres compran el ${num((it[0].v + it[1].v + it[2].v) / DS.l12.Total * 100, 0)}% de lo que exporta el país.`); }
  { const e = vAt(ser("expo").p), m = vAt(ser("impo").p); if (e && m) rd("trade", `En ${fd(e.d, "M")}: exportaciones **US$ ${num(e.v, 0)} M**, importaciones **US$ ${num(m.v, 0)} M**, saldo ${sgn(e.v - m.v, 0)} M.` + (sal12 != null ? ` Últimos 12 meses: saldo ${sgn(sal12, 0)} M.` : "")); }
  if (tcr) rd("tcr", `ITCRM en ${fd(tcr.d, "M")}: **${num(tcr.v, 1)}**` + (tcr.pv != null ? ` (hace un año ${num(tcr.pv, 1)}: Argentina se ${tcr.v < tcr.pv ? "encareció" : "abarató"} en dólares).` : "."));
  if (res) rd("res", `Reservas brutas: **US$ ${num(res.v, 0)} M** en ${fd(res.d, "M")}` + (res.pv != null ? ` (${sgn(res.v - res.pv, 0)} M en un año).` : "."));
  if (cov) rd("cov", `Con las reservas de ${fd(cov.d, "M")} se podrían pagar **${num(cov.v, 1)} meses** de importaciones, ${cov.v >= 3 ? "por encima" : "por debajo"} de la referencia de 3 meses.`);
  { const c = vAt(ser("compras").p); if (c) rd("compras", `En ${Y} (hasta ${fd(st.to, "M")}) el BCRA compró **US$ ${num(buyY, 0)} millones**. Último mes con datos (${fd(c.d, "M")}): US$ ${num(c.v, 0)} M.`); }
}

// ============================================================ EMPLEO, SALARIOS Y POBREZA
const desS = () => [line("desocup", 0, {label: "Desocupación"}), line("subocup", 1, {label: "Subocupación"})];
legend("desocup", desS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-desocup", h: 220, nd: 1, freq: "Q", unitShort: "%", zero: true, series: desS, src: ["desocup", "subocup"], footId: "desocup", aria: "Tasas de desocupación y subocupación"});

const salS = () => [line("sal_priv", 0, {label: "Registrados privados"}), line("sal_pub", 1, {label: "Registrados públicos"}), line("sal_nr", 2, {label: "No registrados"}), line("sal_tot", 3, {label: "Total", dash: "6 4"})];
legend("sal", salS().map(s => ({label: s.label, color: s.color, dash: s.dash})));
tchart({id: "ch-sal", h: 240, nd: 1, unitShort: "", ref: 100, refLabel: "promedio 2017 = 100", series: salS, src: ["sal_priv", "sal_tot"], footId: "sal", aria: "Salario real por tipo de empleo", tipNote: "índice real, 2017 = 100"});
document.getElementById("nt-sal").textContent = "Cálculo: " + S.sal_tot.calc + ". " + S.sal_nr.note;

tchart({id: "ch-sipa", h: 170, nd: 0, int: true, unitShort: "miles", series: () => [line("sipa_priv", 0, {label: "Asalariados privados registrados"})], src: ["sipa_priv"], footId: "sipa", aria: "Asalariados privados registrados"});
const SIPA = M.sipa_comp.rows.map(r => ({...r, d: P(r.d)}));
function drawSipa() {
  const i = (() => { let k = -1; SIPA.forEach((r, j) => { if (r.d <= st.to) k = j; }); return k; })();
  const box = document.getElementById("ch-sipa2");
  if (i < 12) { box.replaceChildren(); return null; }
  const a = SIPA[i], b = SIPA[i - 12];
  const items = M.sipa_comp.cats.map((k, n) => ({label: k, v: a[k] - b[k], color: a[k] - b[k] >= 0 ? "var(--pos)" : "var(--neg)", extra: [["var(--ink2)", "Nivel " + fd(a.d, "M"), num(a[k], 0) + " mil"], ["var(--ink2)", "Variación %", sgn(pctCh(a[k], b[k]), 1) + "%"]]}));
  const h = el("p", "mod", `Cambio entre ${fd(b.d, "M")} y ${fd(a.d, "M")}, miles de personas`); h.style.margin = "10px 0 6px";
  hbars("ch-sipa2", items, {fmt: v => sgn(v, 0), unit: "Miles de personas", src: "Secretaría de Trabajo – SIPA, sin estacionalidad"});
  box.prepend(h);
  return {a, b};
}
foot("sipa", ["sipa_priv"], () => ({head: ["Mes", ...M.sipa_comp.cats, "Total"], rows: SIPA.filter(r => inR(r.d)).slice().reverse().map(r => [fd(r.d, "M"), ...M.sipa_comp.cats.map(k => num(r[k], 0)), num(d3.sum(M.sipa_comp.cats, k => r[k]), 0)])}));

tchart({id: "ch-pob", h: 220, nd: 1, freq: "S", unitShort: "%", series: () => [{label: "Personas bajo la línea de pobreza", data: ser("pobreza").p, kind: "bar", freq: "S", color: C(4)}], src: ["pobreza"], footId: "pob", aria: "Pobreza por semestre"});
document.getElementById("nt-pob").textContent = S.pobreza.note;

// ---- reservas brutas y aproximación a netas
const rnS = () => [line("reservas", 0, {label: "Reservas brutas"}), line("res_sin_enc", 1, {label: "Menos encajes en dólares"}), line("res_sin_enc_tes", 2, {label: "Menos encajes y depósitos del Tesoro"})];
legend("resnet", rnS().map(s => ({label: s.label, color: s.color})));
tchart({id: "ch-resnet", h: 240, nd: 0, int: true, unitShort: "US$ M", series: rnS, src: ["reservas", "res_sin_enc", "encajes"], footId: "resnet", aria: "Reservas brutas y aproximación a reservas netas"});
document.getElementById("nt-resnet").textContent = S.res_sin_enc.note;

function drawSocialNarr() {
  const Y = st.to.getUTCFullYear();
  const de = vAt(ser("desocup").p), su = vAt(ser("subocup").p), sp = vAt(ser("sal_priv").p), sn = vAt(ser("sal_nr").p), spu = vAt(ser("sal_pub").p), po = vAt(ser("pobreza").p), pr = vAt(ser("sipa_priv").p);
  const sip = drawSipa();
  const semL = d => fd(d, "S");
  card("social", [
    de && [de.pv != null && de.v <= de.pv ? "g" : "b", de.pv != null && de.v <= de.pv ? "La desocupación no sube" : "Sube la desocupación",
      `**${num(de.v, 1)}%** de quienes trabajan o buscan trabajo no consigue empleo (${fd(de.d, "Q")})` + (de.pv != null ? `; un año antes era ${num(de.pv, 1)}%.` : ".") + (su ? ` Otro ${num(su.v, 1)}% trabaja menos horas de las que querría.` : "")],
    sp && [sp.pv != null && sp.v >= sp.pv ? "g" : "b", sp.pv != null && sp.v >= sp.pv ? "Los sueldos formales le ganan a la inflación" : "Los sueldos formales pierden contra la inflación",
      `El salario real de los registrados privados ${sp.pv != null ? (sp.v >= sp.pv ? "subió" : "bajó") + " **" + pp(pctCh(sp.v, sp.pv)) + "%** en un año" : "es " + num(sp.v, 1)} (${fd(sp.d, "M")}) y está **${num(Math.abs(sp.v - 100), 0)}% ${sp.v < 100 ? "por debajo" : "por encima"}** del promedio de 2017.` + (spu ? ` Los estatales están ${num(Math.abs(spu.v - 100), 0)}% ${spu.v < 100 ? "por debajo" : "por encima"}.` : "")],
    pr && [pr.pv != null && pr.v >= pr.pv ? "g" : "w", pr.pv != null && pr.v >= pr.pv ? "Crece el empleo formal privado" : "Cae el empleo formal privado",
      `Hay **${num(pr.v, 0)} mil** asalariados privados registrados (${fd(pr.d, "M")})` + (pr.pv != null ? `: ${sgn(pr.v - pr.pv, 0)} mil en un año.` : ".") + (sip ? ` El monotributo cambió ${sgn(sip.a["Monotributo"] - sip.b["Monotributo"], 0)} mil en el mismo período.` : "")],
    po && [po.pv != null && po.v < po.pv ? "g" : "b", po.pv != null && po.v < po.pv ? "Baja la pobreza" : "Sube la pobreza",
      `**${num(po.v, 1)}%** de las personas vive en hogares pobres (${semL(po.d)})` + (po.pv != null ? `, frente a ${num(po.pv, 1)}% un año antes.` : ".") + " Casi 1 de cada " + Math.round(100 / po.v) + " personas."],
  ]);
  if (de) rd("desocup", `Desocupación **${num(de.v, 1)}%** en el ${fd(de.d, "Q")}` + (de.pv != null ? ` (${sgn(de.v - de.pv, 1)} pp en un año).` : ".") + (su ? ` Subocupación ${num(su.v, 1)}%.` : ""));
  if (sp) rd("sal", `En ${fd(sp.d, "M")} el salario real de los registrados privados vale **${num(sp.v, 1)}** (2017 = 100)` + (sn ? `; el de los no registrados, ${num(sn.v, 1)}.` : "."));
  if (pr) rd("sipa", `Asalariados privados registrados: **${num(pr.v, 0)} mil** en ${fd(pr.d, "M")}` + (pr.pv != null ? ` (${sgn(pctCh(pr.v, pr.pv), 1)}% en un año).` : "."));
  if (po) { const mx = d3.max(ser("pobreza").p.filter(p => p[0] <= st.to), p => p[1]), md = ser("pobreza").p.find(p => p[1] === mx); rd("pob", `Pobreza **${num(po.v, 1)}%** en el ${semL(po.d)}. El pico de la serie hasta esa fecha fue ${num(mx, 1)}% (${semL(md[0])}).`); }
  const rb = vAt(ser("reservas").p), r1 = vAt(ser("res_sin_enc").p), r2 = vAt(ser("res_sin_enc_tes").p);
  if (rb && r1) rd("resnet", `En ${fd(rb.d, "M")}: brutas **US$ ${num(rb.v, 0)} M**; sin encajes **US$ ${num(r1.v, 0)} M**` + (r2 ? `; sin encajes ni depósitos del Tesoro **US$ ${num(r2.v, 0)} M**` : "") + `. Es decir, ${num((rb.v - (r2 || r1).v) / rb.v * 100, 0)}% de las brutas son dólares de ahorristas en los bancos${r2 ? ' y depósitos del Tesoro' : ''}. Las reservas netas que mide el FMI son todavía menores.`);
}

// ============================================================ titular (último dato disponible, no depende del filtro)
function headline() {
  const g = ser("pib_yoy").p.at(-1), ia = ser("ipc_a").p, i1 = ia.at(-1), i0 = ia[ia.length - 13];
  document.getElementById("headline").textContent = `La actividad ${g[1] >= 0 ? "crece" : "cae"} ${num(Math.abs(g[1]), 1)}% interanual y la inflación ${i1[1] < i0[1] ? "baja" : "sube"} a ${num(i1[1], 1)}%`;
  const f = FIS.at(-1), d = S.deuda_pib.data.at(-1), r = ser("reservas").p.at(-1), cc = ccRoll.at(-1);
  const lede = document.getElementById("lede"); lede.replaceChildren();
  const parts = [
    ["PIB ", fd(g[0], "Q"), ": ", sgn(g[1], 1) + "% i.a."],
    ["Inflación ", fd(i1[0], "M"), ": ", num(i1[1], 1) + "% i.a. (hace un año " + num(i0[1], 1) + "%)"],
    ["Resultado primario ", f.y, ": ", sgn(f.rp, 1) + "% del PIB"],
    ["Deuda bruta de la Adm. Central ", debtLab(d[0]), ": ", num(d[1], 1) + "% del PIB"],
    ["Cuenta corriente 4 trim. a ", fd(cc[0], "Q"), ": US$ ", num(cc[1], 0) + " M"],
    ["Reservas ", fd(r[0], "M"), ": US$ ", num(r[1], 0) + " M"],
  ];
  parts.forEach((p, i) => { if (i) lede.append(document.createTextNode(" · ")); lede.append(document.createTextNode(p[0] + p[1] + p[2])); lede.append(el("b", null, p[3])); });
  document.getElementById("meta").textContent = `Datos descargados de fuentes oficiales el ${M.generated.split(" ")[0].split("-").reverse().join("/")}. El filtro de período actualiza gráficos, indicadores y la matriz de riesgos.`;
  document.getElementById("gen").textContent = "Actualización de datos: " + M.generated + " (build_data.py).";
}

// ============================================================ línea de tiempo con brush
const tl = d3.select("#timeline");
let brushing = false;
function drawTimeline() {
  const W = tl.node().clientWidth || 800, H = 46, m = {l: 4, r: 4, t: 4, b: 16};
  tl.attr("viewBox", `0 0 ${W} ${H}`).selectAll("*").remove();
  const x = d3.scaleUtc([DMIN, DMAX], [m.l, W - m.r]);
  const e = ser("emae").p.filter(p => p[0] >= DMIN);
  const y = d3.scaleLinear(d3.extent(e, p => p[1]), [H - m.b, m.t]);
  tl.append("path").attr("d", d3.area().x(p => x(p[0])).y0(H - m.b).y1(p => y(p[1]))(e)).attr("fill", "var(--wash)").attr("stroke", "var(--mid)").attr("stroke-width", 1);
  tl.append("g").attr("class", "ax").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.floor(W / 70)).tickSize(3).tickFormat(d3.utcFormat("%Y"))).call(g => g.select(".domain").remove());
  const br = d3.brushX().extent([[m.l, 0], [W - m.r, H - m.b]]).on("end", ev => {
    if (brushing || !ev.selection) return;
    const [a, b] = ev.selection.map(x.invert); setRange(a, b, null);
  });
  const g = tl.append("g").call(br);
  g.selectAll(".selection").attr("fill", "var(--sol)").attr("fill-opacity", 0.3).attr("stroke", "var(--sol)");
  brushing = true; g.call(br.move, [x(st.from), x(st.to)]); brushing = false;
  if (W > 600) tl.append("text").attr("x", W - m.r).attr("y", 11).attr("text-anchor", "end").attr("class", "ax").style("fill", "var(--ink2)").style("font-size", "11px").text("EMAE · arrastre para elegir período");
}

// ============================================================ controles y orquestación
function setRange(a, b, preset) {
  st.from = a; st.to = b; st.preset = preset;
  [...document.querySelectorAll("#presets button")].forEach((x, i) => x.setAttribute("aria-pressed", String(i === preset)));
  save(); renderAll();
}
function applyPreset(i) { setRange(presetFrom(i), DMAX, i); }
// La barra de filtros queda fija arriba en pantallas grandes: el desplazamiento descuenta su altura real.
const barH = () => { const b = document.querySelector(".bar"); return b && getComputedStyle(b).position === "sticky" ? b.offsetHeight : 0; };
const syncPad = () => document.documentElement.style.scrollPaddingTop = (barH() + 16) + "px";
function goToSector(s) {
  const t = s === "all" ? document.getElementById("kpis") : document.querySelector(`section.sec[data-sector="${s}"]`);
  if (!t) return;
  syncPad();
  const y = t.getBoundingClientRect().top + scrollY - barH() - 16;
  scrollTo({top: Math.max(0, y), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  const h = s === "all" ? null : t.querySelector("h2");
  if (h) { h.tabIndex = -1; h.focus({preventScroll: true}); }
}
function setSector(s, go) {
  st.sector = s;
  document.querySelectorAll("section.sec[data-sector]").forEach(x => { x.hidden = !(s === "all" || x.dataset.sector === s); });
  [...document.querySelectorAll("#sectors button")].forEach(x => x.setAttribute("aria-pressed", String(x.dataset.s === s)));
  try { history.replaceState(null, "", s === "all" ? location.pathname + location.search : "#" + s); } catch (e) {}
  save(); renderAll();
  if (go) requestAnimationFrame(() => goToSector(s));
}
PRESETS.forEach(([l], i) => { const b = el("button", "chip", l); b.type = "button"; b.onclick = () => applyPreset(i); document.getElementById("presets").append(b); });
SECTORS.forEach(([k, l]) => { const b = el("button", "chip", l); b.type = "button"; b.dataset.s = k; b.onclick = () => setSector(k, true); document.getElementById("sectors").append(b); });
document.getElementById("reset").onclick = () => { st.drill = {contrib: false, fis: null, bop: false}; drawContribChrome(); drawBopChrome(); setSector("all"); applyPreset(1); };

function renderAll() {
  document.getElementById("rangeLabel").textContent = fd(st.from, "M") + " → " + fd(st.to, "M");
  drawTimeline(); drawKpis(); drawRam(); drawFisDrill(); drawBlocks(); drawNarrative(); drawSocialNarr(); drawCourseNarr(); drawGaNarr(); drawMultNarr(); drawVarNarr();
  charts.forEach(c => c.draw());
  tables.forEach(t => t());
}
// Apariencia: clara u oscura. La primera vez sigue la configuración del equipo; después recuerda la elección.
{
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const cur = () => document.documentElement.dataset.theme || (mq.matches ? "dark" : "light");
  const paint = () => document.querySelectorAll(".theme button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.t === cur())));
  document.querySelectorAll(".theme button").forEach(b => b.onclick = () => {
    document.documentElement.dataset.theme = b.dataset.t;
    try { localStorage.setItem("macro-ar-theme", b.dataset.t); } catch (e) {}
    paint();
  });
  mq.addEventListener("change", paint); paint();
}
// Botón flotante: aparece al bajar y vuelve a la barra de filtros.
{
  const btn = document.getElementById("totop"), bar = document.querySelector(".bar"), hd = document.querySelector("header");
  const upd = () => { const on = scrollY > hd.offsetHeight + bar.offsetHeight + 300; btn.classList.toggle("on", on); btn.tabIndex = on ? 0 : -1; };
  addEventListener("scroll", upd, {passive: true}); upd();
  btn.onclick = () => {
    scrollTo({top: hd.offsetHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
    const a = document.querySelector('#sectors button[aria-pressed="true"]'); if (a) a.focus({preventScroll: true});
  };
}
// ---- Fichas técnicas: cómo se calcula cada gráfico (datos, fórmula, parámetros, límites y referencias)
{
  const PF = M.phil_fit, KD = KAL.sets, FCr = M.fan_cov.range;
  const kalTxt = KAL.order.map(k => `${KAL.labels[k].toLowerCase()}: σ<sub>ζ</sub> = ${num(KD[k].sd_pendiente, 2)}, φ<sub>1</sub> = ${num(KD[k].ar1, 2)}, φ<sub>2</sub> = ${num(KD[k].ar2, 2)}, σ<sub>κ</sub> = ${num(KD[k].sd_ciclo, 2)}, log-verosimilitud ${num(KD[k].loglik, 1)}`).join("; ");
  const HP_M = "Filtro Hodrick-Prescott: la tendencia τ minimiza Σ(y<sub>t</sub> − τ<sub>t</sub>)² + λ·Σ(Δ²τ<sub>t</sub>)²; se resuelve exactamente como (I + λ·D′D)·τ = y, con D la matriz de segundas diferencias.";
  const DEF = "Pesos constantes: cada valor se multiplica por IPC<sub>último mes</sub> / IPC<sub>mes</sub> (IPC nacional, INDEC; los meses que aún no están en la API de datos.gob.ar se completan con la variación mensual oficial que publica el BCRA).";
  const META = {
    "c-gap": {d: "EMAE desestacionalizado (INDEC, API Series de Tiempo, serie 143.3_NO_PR_2004_A_31), mensual desde enero de 2004.",
      c: `y = ln(EMAE). ${HP_M} Brecha = 100·(y − τ), en % del potencial. Crecimiento potencial = 100·(τ<sub>t</sub> − τ<sub>t−12</sub>).`,
      p: "λ = 129.600, el valor estándar para datos mensuales (Ravn y Uhlig, 2002).",
      l: "Sesgo de punta: los últimos 12 a 18 meses cambian cuando llegan datos nuevos. El filtro no trata la pandemia como algo excepcional, así que 2020 baja la tendencia de esos años. El EMAE es provisorio y el INDEC lo revisa.",
      r: "Hodrick y Prescott (1997); Ravn y Uhlig (2002); MDSx, Módulo 2."},
    "c-contrib": {d: "Oferta y demanda globales a precios de 2004, trimestral (INDEC, datos.gob.ar, dataset 4.2).",
      c: "Aporte del componente k = s<sub>k</sub>·(X<sub>k,t</sub> − X<sub>k,t−4</sub>) / PIB<sub>t−4</sub> × 100, con s = −1 para importaciones y +1 para el resto. «Otros» = crecimiento del PIB − suma de aportes: variación de existencias, discrepancia estadística y objetos valiosos.",
      l: "Los aportes suman exactamente el crecimiento porque se usan precios constantes de un año base fijo. Un aporte negativo de las importaciones no significa que «resten» producción: corrigen la demanda que se cubrió con bienes extranjeros.",
      r: "MDSx, Módulo 1 (identidad del gasto)."},
    "c-inv": {d: "IBIF total y por tipo (construcción, equipo durable nacional e importado) y PIB, a precios de 2004, trimestral (INDEC, dataset 4.2).",
      c: "Tasa de inversión = IBIF / PIB a precios constantes. Aporte de cada tipo a la variación interanual de la IBIF = (X<sub>t</sub> − X<sub>t−4</sub>) / IBIF<sub>t−4</sub> × 100.",
      l: "A precios constantes la tasa difiere de la medida a precios corrientes, porque el precio relativo de los bienes de capital cambió desde 2004.",
      r: "MDSx, Módulo 1."},
    "c-ga": {d: "PIB e IBIF anuales a precios de 2004 (suma de 4 trimestres, INDEC). Ocupados de la EPH (total de aglomerados, serie 49.2_TAEO_0_0_30, promedio de los 4 trimestres). En 2007, 2015 y 2016 faltan trimestres de la EPH y el empleo se interpola geométricamente entre los años completos.",
      c: "Función de producción Cobb-Douglas: Y = A·K<sup>α</sup>·L<sup>1−α</sup>. Capital por inventario permanente: K<sub>t</sub> = (1 − δ)·K<sub>t−1</sub> + I<sub>t−1</sub>, con capital inicial de estado estacionario K<sub>0</sub> = I<sub>0</sub> / (g + δ), donde g es el crecimiento promedio del PIB del período. Aportes en puntos: capital = α·Δln K; trabajo = (1 − α)·Δln L; productividad (PTF) = Δln A, el residuo.",
      p: () => `α = ${num(GA.a, 2)} y δ = ${num(GA.d, 1)}% (valores actuales de los controles; por defecto 0,40 y 5%).`,
      l: "No ajusta por horas trabajadas ni por educación (capital humano), ni por el uso de la capacidad instalada: en las recesiones la PTF cae porque se usan menos las máquinas, no porque se olvide la tecnología. La EPH cubre solo 31 aglomerados urbanos. El capital inicial es un supuesto que pesa en los primeros años.",
      r: "Solow (1957); MDSx, Módulo 1."},
    "c-pf": {d: "Función de producción y HP: los mismos datos anuales de la tarjeta anterior. Kalman: EMAE desestacionalizado (INDEC), promedio de cada trimestre.",
      c: "<b>Función de producción</b>: ln Y* = HP(ln A) + α·ln K + (1 − α)·HP(ln L), filtro HP anual con λ = 100. <b>HP</b>: tendencia HP del ln PIB anual, λ = 100. <b>Kalman</b> (modelo de componentes no observados): y<sub>t</sub> = μ<sub>t</sub> + c<sub>t</sub>, con y = 100·ln EMAE trimestral; tendencia μ<sub>t</sub> = μ<sub>t−1</sub> + β<sub>t−1</sub> + η<sub>t</sub>; pendiente β<sub>t</sub> = β<sub>t−1</sub> + ζ<sub>t</sub>; ciclo c<sub>t</sub> = φ<sub>1</sub>·c<sub>t−1</sub> + φ<sub>2</sub>·c<sub>t−2</sub> + κ<sub>t</sub>. Los parámetros se estiman por máxima verosimilitud con el filtro de Kalman (inicialización difusa del nivel y la pendiente; las dos primeras observaciones no entran en la verosimilitud) y se optimizan con Nelder-Mead desde cuatro puntos de partida. El ciclo AR(2) se parametriza para ser siempre estacionario. La tendencia final sale del suavizador de Rauch-Tung-Striebel. El crecimiento potencial anual compara el promedio de la tendencia de cada año con el del anterior.",
      p: () => `La verosimilitud es casi plana en σ<sub>ζ</sub> (cuánto cambia la pendiente), así que se fija en tres valores y el resto se estima en cada caso. ${kalTxt}. La varianza del nivel (σ<sub>η</sub>) converge a cero en las tres opciones.`,
      l: "El 2.º y 3.er trimestre de 2020 se tratan como datos faltantes. Los tres métodos comparten el sesgo de punta: el potencial de los últimos años se revisa con datos nuevos. Los resultados del Kalman dependen de la opción elegida; los datos no permiten distinguirlas.",
      r: "Harvey (1989), Forecasting, Structural Time Series Models and the Kalman Filter; Durbin y Koopman (2012); MDSx, Módulo 2."},
    "c-desocup": {d: "EPH continua (INDEC, dataset 42.3), trimestral, 31 aglomerados urbanos.",
      c: "Desocupación y subocupación = personas / población económicamente activa. Empleo y actividad = personas / población total. Las publica el INDEC; acá solo se pasan a porcentaje.",
      l: "Cubre cerca de dos tercios de la población (solo urbana). Es una encuesta: cambios de unas décimas pueden ser ruido de muestreo. Sin desestacionalizar.",
      r: "INDEC, Metodología EPH continua."},
    "c-sal": {d: "Índice de salarios del INDEC, base octubre 2016 = 100 (dataset 149.1), e IPC nacional.",
      c: `Salario real = índice de salarios / IPC, reescalado para que el promedio de 2017 sea 100. ${DEF}`,
      l: "El índice de no registrados refleja los salarios con 5 meses de rezago (metodología del INDEC). Mide salarios por puesto, no ingresos totales de los hogares.",
      r: "INDEC, Índice de salarios."},
    "c-sipa": {d: "SIPA, Secretaría de Trabajo (dataset 151.1): trabajadores registrados por modalidad ocupacional principal, miles de personas, series sin estacionalidad.",
      c: "Se grafican los niveles publicados. Cada persona cuenta una vez, en su modalidad principal.",
      l: "No incluye empleo no registrado. Las series sin estacionalidad se revisan.",
      r: "Secretaría de Trabajo, Situación y evolución del trabajo registrado."},
    "c-pob": {d: "EPH continua (INDEC, dataset 64.2), semestral, 31 aglomerados urbanos.",
      c: "% de personas en hogares cuyo ingreso total es menor que la canasta básica total del hogar (canasta por adulto equivalente × composición del hogar). La publica el INDEC.",
      l: "Dato semestral y solo urbano. Depende de la declaración de ingresos en la encuesta.",
      r: "INDEC, Incidencia de la pobreza y la indigencia."},
    "c-inf": {d: "IPC nacional (INDEC, diciembre 2016 = 100): nivel general publicado por el BCRA; núcleo y regulados de la API Series de Tiempo. Expectativas: mediana del REM a 12 meses (BCRA, variable 29).",
      c: "Variación interanual = 100·(P<sub>t</sub> / P<sub>t−12</sub> − 1).",
      l: "El REM es una encuesta a analistas, no una expectativa de toda la población.",
      r: "MDSx, Módulo 4."},
    "c-infm": {d: "IPC nacional, variación mensual (INDEC, publicada por el BCRA).",
      c: "Inflación anualizada del último trimestre = (1 + m)<sup>12</sup> − 1, con m el promedio de las tres últimas variaciones mensuales.",
      l: "Sin desestacionalizar: enero, marzo y julio suelen tener subas estacionales."},
    "c-pt": {d: "IPC nacional, variación mensual (INDEC) y tipo de cambio mayorista A3500, promedio mensual (BCRA, variable 5).",
      c: "Regresión por mínimos cuadrados ordinarios en ventanas móviles de 48 meses: π<sub>t</sub> = c + b<sub>0</sub>·e<sub>t</sub> + b<sub>1</sub>·e<sub>t−1</sub> + b<sub>2</sub>·e<sub>t−2</sub> + a·π<sub>t−1</sub>, con π la inflación mensual y e la variación mensual del dólar. Traspaso a 3 meses = b<sub>0</sub> + b<sub>1</sub> + b<sub>2</sub>. Largo plazo = (b<sub>0</sub> + b<sub>1</sub> + b<sub>2</sub>) / (1 − a); solo se calcula si a &lt; 0,95, para evitar divisiones casi por cero.",
      p: "Cada punto usa los 48 meses que terminan en esa fecha.",
      l: "Forma reducida: no separa el efecto del dólar de otros shocks del mismo mes (tarifas, cosechas, controles de precios). No informa errores estándar.",
      r: "MDSx, Módulo 4."},
    "c-phil": {d: "Inflación interanual (IPC, INDEC), expectativa REM a 12 meses (BCRA) y brecha de producto HP de la primera tarjeta.",
      c: "Sorpresa<sub>t</sub> = π<sup>12m</sup><sub>t</sub> − E<sub>t−12</sub>[π], la inflación de los últimos 12 meses menos lo que el REM esperaba un año antes. Brecha = promedio de la brecha HP de esos mismos 12 meses. Recta por mínimos cuadrados: sorpresa = a + b·brecha, recalculada sobre el período elegido.",
      p: () => `Muestra completa: pendiente b = ${num(PF.slope, 2)}, correlación r = ${num(PF.r, 2)}, ${PF.n} meses.`,
      l: "Las ventanas de 12 meses se superponen, así que los puntos no son independientes: r describe la nube de puntos, no es una prueba de significancia. La brecha HP tiene sesgo de punta.",
      r: "Curva de Phillips aumentada por expectativas; MDSx, Módulo 4."},
    "c-rate": {d: "TAMAR (variables 44 y 45) y BADLAR (variable 7) de bancos privados (BCRA), promedio mensual de datos diarios. REM a 12 meses.",
      c: "Tasa real ex ante = (1 + TAMAR efectiva anual) / (1 + inflación esperada REM 12 meses) − 1.",
      l: "La tasa de política del BCRA dejó de publicarse en la API en julio de 2025; se usa una tasa de mercado.",
      r: "Ecuación de Fisher; MDSx, Módulo 5."},
    "c-taylor": {d: "IPC interanual (INDEC), brecha de producto HP (cálculo propio), TAMAR y BADLAR (BCRA).",
      c: "Tasa sugerida = r* + π + 0,5·(π − π*) + 0,5·brecha. Para comparar en la misma unidad, las tasas nominales anuales (TNA a 30 días) se pasan a efectivas: TEA = (1 + TNA·30/365)<sup>365/30</sup> − 1.",
      p: () => `r* = ${num(TY.r, 1)}% y meta π* = ${num(TY.p, 1)}% (valores actuales; por defecto, los del trabajo original de Taylor).`,
      l: "Argentina no tiene hoy una meta de inflación. La regla usa la inflación pasada, no la esperada. r* y la brecha no se observan directamente. Es una referencia, no una recomendación.",
      r: "Taylor (1993); MDSx, Módulo 5."},
    "c-fx": {d: "Tipo de cambio mayorista A3500 diario (BCRA, variable 5) y límites inferior y superior de la banda cambiaria (variables 1187 y 1188), desde el 14 de abril de 2025.",
      c: "Se grafican los valores diarios publicados. El texto mide la distancia del último dato al techo y al piso, en % de cada límite.",
      r: "BCRA, Comunicación A 3500."},
    "c-agg": {d: "Base monetaria (variable 15), M2 privado (1239), préstamos al sector privado (26) y depósitos privados en pesos (1526), BCRA.",
      c: `Promedio mensual de los saldos diarios, deflactado por IPC y expresado como variación interanual. ${DEF}`,
      r: "MDSx, Módulos 5 y 6."},
    "c-fsi": {d: "Indicadores del sistema financiero del BCRA publicados en datos.gob.ar (series 332.2_SISTEMA_FIADA__53, FIAL___49, FITAL__29 y FILIA__24), mensual.",
      c: "Se grafican los indicadores tal como los calcula el BCRA: irregularidad = cartera irregular / financiaciones al sector privado; integración de capital = capital regulatorio / activos ponderados por riesgo; posición de capital = integración / exigencia; liquidez amplia = activos líquidos / depósitos.",
      l: "Promedios del sistema: pueden esconder bancos débiles. La serie oficial de rentabilidad se corta en 2019 y por eso no se muestra.",
      r: "BCRA, Informe sobre Bancos; FMI, Financial Soundness Indicators; MDSx, Módulo 6."},
    "c-fis": {d: "Información Mensual de Ingresos y Gastos (IMIG), Sector Público Nacional no financiero, base caja (Secretaría de Hacienda, dataset 452.3). PIB nominal anual (INDEC).",
      c: "Anual = suma de 12 meses / PIB nominal del año. El PIB nominal anual es el promedio de los 4 trimestres, porque el INDEC los publica anualizados. Gasto primario = ingresos totales − resultado primario. Impulso fiscal = −(resultado primario<sub>t</sub> − resultado primario<sub>t−1</sub>), en % del PIB.",
      l: "Base caja: registra pagos, no devengamientos, así que las deudas impagas no aparecen como gasto. Cubre solo el nivel nacional, sin provincias ni municipios.",
      r: "FMI, Manual de Estadísticas de Finanzas Públicas 2014; MDSx, Módulo 7."},
    "c-capb": {d: "IMIG (Secretaría de Hacienda), PIB nominal (INDEC) y brecha HP mensual (cálculo propio), promediada en el año.",
      c: "Con elasticidad 1 de los ingresos y 0 del gasto primario respecto del ciclo: resultado ajustado = ingresos/PIB − (gasto primario/PIB)·e<sup>brecha/100</sup>. Impulso ajustado = −Δ resultado ajustado.",
      l: "Elasticidades estándar, no estimadas para Argentina. No corrige por precios de exportación ni por ingresos y gastos excepcionales (por ejemplo, privatizaciones o moratorias). Hereda el sesgo de punta de la brecha HP.",
      r: "Fedelino, Ivanova y Horton (2009), FMI, Technical Notes and Manuals 09/05; MDSx, Módulo 7."},
    "c-mult": {d: "Barras: impulso fiscal (IMIG y PIB nominal). Estimación propia: gasto primario mensual (IMIG) deflactado por IPC y EMAE desestacionalizado (INDEC).",
      c: () => `Efecto sobre el crecimiento = impulso × multiplicador. <b>Estimación propia</b>: VAR mensual con x<sub>t</sub> = 100·[Δln G<sub>t</sub>, Δln Y<sub>t</sub>], donde G es el gasto primario real e Y el EMAE. Incluye constante, 11 variables ficticias de mes (estacionalidad del gasto) y 6 de pandemia (marzo a agosto de 2020). El número de rezagos se elige por criterio de Akaike entre 1 y 6, con la misma muestra para todos: p = ${VM.p}. Identificación recursiva (Cholesky, gasto primero): el gasto no responde a la actividad dentro del mes. Multiplicador acumulado a h meses = Σ respuesta de Y / Σ respuesta de G, dividido por G/Y = ${num(VM.gp_share, 1)}% (gasto primario promedio sobre PIB desde 2017). Bandas: remuestreo de residuos con 1.000 repeticiones, percentiles 16–84 (68%) y 5–95 (90%).`,
      p: () => `${VM.n} meses (${fd(P(VM.from), "M")} a ${fd(P(VM.to), "M")}). Multiplicador a 12 meses: ${num(VM.m[12], 2)} (68%: ${num(VM.lo[12], 2)} a ${num(VM.hi[12], 2)}; 90%: ${num(VM.lo90[12], 2)} a ${num(VM.hi90[12], 2)}).`,
      l: "La identificación ignora que los anuncios fiscales pueden anticiparse al gasto efectivo. El gasto incluye jubilaciones y transferencias, no solo compras del Estado. Diez años de datos con varios cambios de régimen. No incluye impuestos.",
      r: "Blanchard y Perotti (2002), Quarterly Journal of Economics; Ilzetzki, Mendoza y Végh (2013), Journal of Monetary Economics; Batini, Eyraud y Weber (2014), FMI WP/14/93; MDSx, Módulo 7."},
    "c-ytd": {d: "IMIG mensual (Secretaría de Hacienda) e IPC nacional.",
      c: `Suma de enero al último mes publicado de cada año, en pesos constantes. Variación real = acumulado actual / acumulado del año anterior − 1. ${DEF}`},
    "c-comp": {d: "IMIG anual (Secretaría de Hacienda) y PIB nominal (INDEC).",
      c: "Cada rubro es la suma de columnas del IMIG agrupadas (por ejemplo, «Subsidios» suma energía, transporte y otras funciones), sobre el PIB del año. Control automático: la suma de los rubros de gasto coincide con el gasto primario.",
      l: "Base caja y solo nivel nacional."},
    "c-rec": {d: "Recaudación tributaria mensual de ARCA (DGI, DGA y seguridad social), serie de la Secretaría de Hacienda (dataset 172.3).",
      c: `Variación real interanual de cada concepto. ${DEF}`,
      l: "La recaudación incluye lo que luego se coparticipa a las provincias; por eso no coincide con los ingresos del IMIG, que son solo nacionales."},
    "c-roll": {d: "IMIG mensual e IPC nacional.",
      c: `Suma móvil de los últimos 12 meses de cada concepto, en billones de pesos constantes. ${DEF}`},
    "c-debt": {d: "Secretaría de Finanzas, «Datos trimestrales de la deuda», cuadro A.4.7. El script busca en la página oficial el archivo más reciente.",
      c: "Se grafican los indicadores publicados. Los ratios sobre PIB usan el PIB de los últimos 4 trimestres.",
      l: "Administración Central. Excluye la deuda elegible no presentada a los canjes, salvo en el ratio de deuda bruta.",
      r: "FMI, Sovereign Risk and Debt Sustainability Framework (2021); MDSx, Módulo 8."},
    "c-debtby": {d: "Secretaría de Finanzas, cuadro A.2.1 (saldos por instrumento, miles de millones de US$).",
      c: "Letras y adelantos del BCRA suman los tramos de mediano y corto plazo. «Otros organismos» = organismos internacionales − FMI. «Otros» = deuda bruta total − suma de las categorías anteriores.",
      l: "Los saldos en pesos se pasan a dólares al tipo de cambio de cada fecha, así que una depreciación achica su peso."},
    "c-debtcur": {d: "Secretaría de Finanzas, cuadro A.1.4, columna «Total deuda bruta».",
      c: "Participación de cada moneda en el total. Yenes y otras monedas se agrupan."},
    "c-mat": {d: "Secretaría de Finanzas, cuadro A.3.6: perfil de vencimientos de capital e intereses.",
      c: () => `Próximos 10 años, en miles de millones de US$. Nota del cuadro: «${M.maturities.fx}».`,
      l: "Solo deuda vigente: no incluye la que se emita en el futuro."},
    "c-sim": {d: () => `Deuda bruta y tasa implícita (Secretaría de Finanzas), crecimiento potencial HP (cálculo propio) y resultado primario (IMIG). Para el abanico: crecimiento del PIB (${FCr.g[0]}–${FCr.g[1]}), tasa implícita (${FCr.r[0]}–${FCr.r[1]}), resultado primario (${FCr.p[0]}–${FCr.p[1]}) y variación anual del ITCRM (${FCr.e[0]}–${FCr.e[1]}).`,
      c: () => `<b>Camino central</b>: d<sub>t+1</sub> = d<sub>t</sub>·(1 + r)/(1 + g) − sp, en % del PIB. <b>Abanico</b>: 2.000 trayectorias a 10 años con d<sub>t+1</sub> = max(0, d<sub>t</sub>·(1 + r)/(1 + g)·(1 + s·ε) − sp), donde s = ${num((M.fan_cov.fx_share || 0), 1)}% es la parte de la deuda en moneda extranjera y ε es la variación del tipo de cambio real. Las sorpresas de g, r, sp y ε se sacan juntas de una normal multivariada con la covarianza histórica: cada covarianza se calcula con los años en que hay datos de ambas variables, la matriz se lleva a semidefinida positiva y se factoriza por Cholesky. Piso de −30% para g y de −60% para ε. Las bandas son los percentiles 25–75 y 10–90.`,
      p: () => `Desvíos estándar: g ${num(M.fan_cov.sd[0], 1)}, r ${num(M.fan_cov.sd[1], 1)}, sp ${num(M.fan_cov.sd[2], 1)} y ε ${num(M.fan_cov.sd[3], 1)} puntos. Correlaciones con g: r ${num(M.fan_cov.corr[0][1], 2)}, sp ${num(M.fan_cov.corr[0][2], 2)} y ε ${num(M.fan_cov.corr[0][3], 2)}. Semilla fija (20261218), así que cada visita muestra el mismo abanico.`,
      l: "r es la tasa implícita nominal (mayormente en dólares) y g es real: combinarlas supone un tipo de cambio real constante y omite la inflación en dólares, lo que hace la simulación algo más pesimista. Las sorpresas de un año no persisten al siguiente y se suponen normales; en Argentina las crisis son más extremas que eso. No hay ajuste stock-flujo, reestructuraciones ni cambios en la composición de la deuda.",
      r: "FMI, Sovereign Risk and Debt Sustainability Framework (2021), abanicos estocásticos; MDSx, Módulo 8."},
    "c-ccpib": {d: "Balanza de pagos MBP6 trimestral (INDEC, dataset 160.2), PIB nominal (INDEC) y A3500 (BCRA).",
      c: "Cuenta corriente anual = suma de 4 trimestres / (PIB nominal en pesos ÷ A3500 promedio del año).",
      l: "En años con brecha cambiaria, el PIB en dólares al tipo de cambio oficial luce más grande y el ratio más chico.",
      r: "FMI, Manual de Balanza de Pagos, 6.ª ed.; MDSx, Módulo 9."},
    "c-bop": {d: "Balanza de pagos MBP6 trimestral (INDEC).", c: "Componentes publicados, en millones de US$: bienes, servicios, ingreso primario e ingreso secundario."},
    "c-xcomp": {d: "Intercambio comercial argentino (ICA), mensual (INDEC, dataset 74.3).",
      c: "Exportaciones por grandes rubros e importaciones por uso económico: suma de cada año completo, y últimos 12 meses frente a los 12 anteriores."},
    "c-dest": {d: "Exportaciones por país y región, mensual (INDEC, dataset 77.3).",
      c: "Últimos 12 meses. «Resto del mundo» = total − destinos listados."},
    "c-trade": {d: "ICA mensual (INDEC).", c: "Saldo = exportaciones FOB − importaciones CIF.",
      l: "Las importaciones se valúan CIF, con flete y seguro incluidos; la balanza de pagos las registra FOB."},
    "c-tcr": {d: "Índice de tipo de cambio real multilateral y bilaterales del BCRA (17-12-2015 = 100), promedio mensual.",
      c: "Se grafican los índices publicados. El BCRA pondera a cada socio según su peso en el comercio y corrige por la inflación relativa: suba = depreciación real.",
      l: "Datos de los últimos meses provisorios. El nivel «de equilibrio» no se observa: compararlo con promedios históricos es solo una referencia.",
      r: "BCRA, Metodología del ITCRM; MDSx, Módulo 10."},
    "c-ext": {d: "Deuda externa bruta por sector (INDEC, archivo SDMX EXD.XML), trimestral. Exportaciones de bienes y servicios de 4 trimestres (balanza de pagos, INDEC).",
      c: "Sectores: gobierno general (S13), Banco Central (S121), bancos (S122), resto de sectores (S1Z) y deuda entre empresas del mismo grupo (inversión directa). Control automático: los sectores suman el total. Ratio = deuda total / exportaciones de 12 meses.",
      l: "Valor nominal en dólares; no a precios de mercado.",
      r: "FMI, External Debt Statistics Guide (2013); MDSx, Módulo 11."},
    "c-res": {d: "Reservas internacionales brutas (BCRA, variable 1).", c: "Último dato de cada mes."},
    "c-resnet": {d: "BCRA: reservas (variable 1), cuentas corrientes en moneda extranjera de los bancos en el BCRA (1243) y depósitos del gobierno en moneda extranjera en el BCRA (1266, en pesos).",
      c: "Reservas − encajes; además, menos depósitos del Tesoro convertidos a dólares con el A3500 de fin de mes (desde 2024).",
      l: "No es la definición de reservas netas del programa con el FMI: no descuenta el swap con China, los pases con bancos del exterior ni otros pasivos de corto plazo que la API no publica."},
    "c-cov": {d: "Reservas brutas (BCRA) e importaciones de bienes (ICA, INDEC).",
      c: "Reservas de fin de mes / promedio mensual de las importaciones de los últimos 12 meses. Se exige que el último dato de importaciones tenga como máximo 3 meses de atraso.",
      l: "La regla de 3 meses de importaciones es un piso tradicional, pensado para economías con poco movimiento de capitales.",
      r: "FMI, Assessing Reserve Adequacy (2011); MDSx, Módulo 11."},
    "c-ara": {d: "Reservas (BCRA), exportaciones de bienes y servicios de 4 trimestres (balanza de pagos), M3 (BCRA, variable 1623) pasado a dólares con el A3500, deuda externa de corto plazo (INDEC, EXD) y pasivos de inversión de cartera (posición de inversión internacional, INDEC, serie 144.2_PVOSINLESC_0_T_38).",
      c: "ARA flotante = 5% X + 5% M3 + 30% deuda de corto plazo + 15% otros pasivos. ARA fijo = 10% X + 10% M3 + 30% deuda de corto plazo + 20% otros pasivos. Deuda de corto plazo = deuda externa a plazo original de hasta un año de todos los sectores, sin la deuda entre empresas del mismo grupo. Otros pasivos = pasivos de cartera − títulos de deuda de corto plazo. Ratio = reservas brutas / métrica; el FMI considera adecuado entre 100% y 150%.",
      l: "Usa plazo original y no residual (el FMI usa residual, que suma los vencimientos del año de la deuda de largo plazo), así que subestima la métrica y sobreestima la cobertura. Usa reservas brutas.",
      r: "FMI, Assessing Reserve Adequacy (2011, 2013 y 2016); MDSx, Módulo 11."},
    "c-compras": {d: "BCRA, variable 78: efecto diario de la compra o venta de divisas sobre las reservas.", c: "Suma de cada mes."},
    "c-ram": {d: "Los indicadores de las demás tarjetas.",
      c: "«Último» = dato más reciente dentro del período elegido; «hace 1 año» = último dato con fecha al menos 360 días anterior. La dirección compara los dos según la convención del curso (por ejemplo, menos inflación = mejora).",
      l: "La probabilidad y el impacto no se calculan: los califica quien analiza, como pide la RAM del FMI. Se guardan solo en este navegador.",
      r: "FMI, Risk Assessment Matrix; MDSx, Módulo 12."},
  };
  const val = v => typeof v === "function" ? v() : v;
  const LAB = [["d", "Datos"], ["c", "Cálculo"], ["p", "Parámetros y estimación"], ["l", "Supuestos y límites"], ["r", "Referencias"]];
  const fill = (dl, m) => { dl.innerHTML = LAB.filter(([k]) => m[k]).map(([k, t]) => `<dt>${t}</dt><dd>${val(m[k])}</dd>`).join(""); };
  Object.entries(META).forEach(([id, m]) => {
    const card = document.getElementById(id); if (!card) return;
    const det = el("details", "how tech"), sm = el("summary", null, "Ficha técnica: cómo se calcula"), dl = el("dl", "tech");
    det.append(sm, dl);
    det.addEventListener("toggle", () => { if (det.open) fill(dl, m); }); // se completa al abrir, con los valores vigentes de los controles
    const anchor = card.querySelector(".foot") || card.querySelector(".tbl");
    anchor ? anchor.before(det) : card.append(det);
  });
}
headline();
{ const h = location.hash.slice(1); if (SECTORS.some(([k]) => k === h)) st.sector = h; }
document.querySelectorAll("section.sec[data-sector]").forEach(x => { x.hidden = !(st.sector === "all" || x.dataset.sector === st.sector); });
[...document.querySelectorAll("#sectors button")].forEach(x => x.setAttribute("aria-pressed", String(x.dataset.s === st.sector)));
setRange(st.from, st.to, st.preset);
let rt; const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { syncPad(); drawTimeline(); charts.forEach(c => c.draw()); }, 120); });
ro.observe(document.querySelector("main"));
addEventListener("claude:export", e => e.detail.setRows("#ram", RAM.map(([s, l], i) => ({Sector: s, Indicador: l, Probabilidad: ramSaved[`ram-p-${i}`] || "Sin calificar", Impacto: ramSaved[`ram-i-${i}`] || "Sin calificar"}))));
}

// Sekcja „Trafność a wyprzedzenie”: jak zmienia się jakość prognozy na dziś, na jutro i na pojutrze.
// Wszystkie liczby pochodzą z data.metrics (liczone przez scripts/verify.py).

const d3 = window.d3;
const nfPct = new Intl.NumberFormat("pl-PL", { style: "percent", maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (x) => (x == null ? "–" : nfPct.format(x));
const LEADS = [1, 2, 3];
const LEAD_NAME = { 1: "na dziś", 2: "na jutro", 3: "na pojutrze" };

// Trzy linie; kolory różnią się też jasnością (zieleń najjaśniejsza, fiolet najciemniejszy).
const SERIES = [
  { key: "within_1", label: "prognozy prawie dokładne (±1 Kp)", short: "±1 Kp", color: "#4BE3A0", dash: null,
    get: (m) => m.within_1 },
  { key: "storm", label: "burze zapowiedziane przez NOAA", short: "burze", color: "#C77DFF", dash: "7 5",
    get: (m) => m.events_daily?.storm?.pod },
  { key: "aurora", label: "dni z Kp ≥ 6- zapowiedziane (zorza w Polsce – przybliżenie)", short: "Kp ≥ 6-", color: "#FFC59A", dash: "2 4",
    get: (m) => m.events_daily?.aurora_pl?.pod },
];

export function setupLeadtime(data, { whenVisible, onResize }) {
  const el = document.getElementById("leadtime-chart");
  if (!el || !data.metrics) return;
  const rows = SERIES.map((s) => ({ ...s, values: LEADS.map((l) => ({ lead: l, v: s.get(data.metrics[String(l)] || {}) })) }));
  renderLegend(document.getElementById("leadtime-legend"));
  renderTakeaway(document.getElementById("leadtime-takeaway"), rows);
  renderDetails(document.getElementById("leadtime-details"), data);
  const draw = (animate) => render(el, rows, animate);
  whenVisible(el, draw);
  onResize(el, () => draw(false));
}

function render(el, rows, animate) {
  el.innerHTML = "";
  const width = el.clientWidth || 700;
  const narrow = width < 520;
  const height = narrow ? 280 : 320;
  const m = { top: 18, right: narrow ? 52 : 64, bottom: 44, left: 44 };
  const x = d3.scalePoint().domain(LEADS).range([m.left + (narrow ? 44 : 56), width - m.right - (narrow ? 4 : 0)]).padding(0);
  const y = d3.scaleLinear().domain([0, 1]).range([height - m.bottom, m.top]);   // zawsze pełna skala 0–100%

  const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img")
    .attr("aria-label", "Wykres: jaka część prognoz była prawie dokładna i jaką część burz zapowiedziano – " +
      "dla prognoz na dziś, na jutro i na pojutrze. Liczby w tabeli pod wykresem.");

  svg.append("g").selectAll("line").data([0, 0.25, 0.5, 0.75, 1]).join("line").attr("class", "gridline")
    .attr("x1", m.left).attr("x2", width - m.right + 10).attr("y1", y).attr("y2", y);
  svg.append("g").attr("class", "axis").attr("transform", `translate(${m.left},0)`)
    .call(d3.axisLeft(y).tickValues([0, 0.25, 0.5, 0.75, 1]).tickFormat((v) => nfPct.format(v)).tickSize(0).tickPadding(8))
    .call((g) => g.select(".domain").remove());
  svg.append("g").attr("class", "axis").attr("transform", `translate(0,${height - m.bottom})`)
    .call(d3.axisBottom(x).tickFormat((l) => (narrow ? LEAD_NAME[l] : `prognoza ${LEAD_NAME[l]}`)).tickSize(0).tickPadding(26))
    .call((g) => g.select(".domain").remove());

  // Dla każdego wyprzedzenia: najwyższa wartość – podpis nad punktem, najniższa – pod punktem,
  // środkowa – nad punktem, a jeśli jest za blisko wyższej – po lewej stronie punktu.
  const place = {};
  LEADS.forEach((l) => {
    const vals = rows.map((s) => ({ key: s.key, v: s.values.find((d) => d.lead === l).v })).filter((d) => d.v != null)
      .sort((a, b) => b.v - a.v);
    const pos = new Map();
    vals.forEach((d, i) => {
      if (i === 0) pos.set(d.key, { x: 0, y: -12, anchor: "middle" });
      else if (i === vals.length - 1) pos.set(d.key, { x: 0, y: 23, anchor: "middle" });
      else if (y(d.v) - y(vals[i - 1].v) < 30) pos.set(d.key, { x: -12, y: 4, anchor: "end" });
      else pos.set(d.key, { x: 0, y: -12, anchor: "middle" });
    });
    place[l] = pos;
  });

  const line = d3.line().defined((d) => d.v != null).x((d) => x(d.lead)).y((d) => y(d.v));
  rows.forEach((s, k) => {
    const g = svg.append("g");
    const path = g.append("path").datum(s.values).attr("d", line).attr("fill", "none")
      .attr("stroke", s.color).attr("stroke-width", 3).attr("stroke-linecap", "round");
    if (s.dash) path.attr("stroke-dasharray", s.dash);
    const pts = g.selectAll("g").data(s.values.filter((d) => d.v != null)).join("g")
      .attr("transform", (d) => `translate(${x(d.lead)},${y(d.v)})`);
    pts.append("circle").attr("r", 6).attr("fill", "#0E1526").attr("stroke", s.color).attr("stroke-width", 3);
    // Podpis wartości przy każdym punkcie, ułożony tak, żeby podpisy się nie nakładały
    pts.append("text").attr("class", "lt-value")
      .each(function (d) { const p = place[d.lead].get(s.key); d3.select(this).attr("x", p.x).attr("y", p.y).attr("text-anchor", p.anchor); })
      .attr("fill", s.color).text((d) => pct(d.v));
    // Krótka nazwa linii z prawej strony
    const last = s.values.filter((d) => d.v != null).at(-1);
    if (last) {
      g.append("text").attr("class", "lt-name").attr("x", x(last.lead) + 12).attr("y", y(last.v) + 4)
        .attr("fill", s.color).text(s.short);
    }
    if (animate) {
      const len = path.node().getTotalLength();
      path.attr("stroke-dasharray", `${len} ${len}`).attr("stroke-dashoffset", len)
        .transition().delay(k * 250).duration(1200).ease(d3.easeCubicInOut).attr("stroke-dashoffset", 0)
        .on("end", () => path.attr("stroke-dasharray", s.dash));
      pts.attr("opacity", 0).transition().delay((d, i) => k * 250 + i * 400).duration(300).attr("opacity", 1);
    }
  });
}

function renderLegend(el) {
  if (!el) return;
  el.innerHTML = SERIES.map((s) => `<li><svg class="lt-swatch" viewBox="0 0 28 10" aria-hidden="true">
      <line x1="2" y1="5" x2="26" y2="5" stroke="${s.color}" stroke-width="3" stroke-linecap="round" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""}/></svg>${s.label}</li>`).join("");
}

function renderTakeaway(el, rows) {
  if (!el) return;
  const [near, storm, aurora] = rows.map((s) => s.values.map((d) => d.v));
  const card = (cls, a, b, label) => `<div class="stat ${cls}"><div class="value">${pct(a)} <span class="arrow" aria-hidden="true">→</span> ${pct(b)}</div><div class="label">${label}</div></div>`;
  el.innerHTML =
    card("ok", near[0], near[2], "prognoz prawie dokładnych (±1 Kp): na dziś → na pojutrze") +
    card("storm", storm[0], storm[2], "burz zapowiedzianych: na dziś → na pojutrze") +
    card("aurora", aurora[0], aurora[2], "dni z Kp ≥ 6- zapowiedzianych: na dziś → na pojutrze (przybliżony próg zorzy w Polsce)");
}

function renderDetails(el, data) {
  if (!el) return;
  const rows = LEADS.map((l) => {
    const mx = data.metrics[String(l)];
    const s = mx.events_daily.storm, a = mx.events_daily.aurora_pl;
    return `<tr><td>${LEAD_NAME[l]} (dzień ${l})</td><td>${mx.days}</td><td>${pct(mx.within_1)}</td><td>${nf2.format(mx.mae)}</td>
      <td>${pct(s.pod)}</td><td>${pct(s.far)}</td><td>${pct(a.pod)}</td><td>${pct(a.far)}</td></tr>`;
  }).join("");
  el.innerHTML = `
    <p><strong>Jak liczymy:</strong> „prawie dokładne” – błąd prognozy w 3-godzinnym przedziale najwyżej 1 Kp.
      „Burza zapowiedziana” – dzień, w którym najwyższy zmierzony Kp wyniósł co najmniej 5- (4,67), a prognoza
      na ten dzień też sięgała tego progu (to wskaźnik POD). Tak samo dla progu 6- (5,67) – to nasze przybliżenie
      progu, od którego zorza bywa widoczna w Polsce. Odsetek fałszywych alarmów (FAR) to część zapowiedzianych dni,
      w których próg nie został osiągnięty.</p>
    <p><strong>Źródła:</strong> ${data.sources.forecast}; ${data.sources.observed}.</p>
    <div class="table-wrap"><table>
      <caption>Trafność prognoz według wyprzedzenia</caption>
      <thead><tr><th scope="col">Prognoza</th><th scope="col">Dni</th><th scope="col">Prawie dokładne (±1)</th><th scope="col">Średni błąd (Kp)</th>
        <th scope="col">Burze zapowiedziane (POD)</th><th scope="col">Fałszywe alarmy burz (FAR)</th>
        <th scope="col">Kp ≥ 6- zapowiedziane (POD)</th><th scope="col">Fałszywe alarmy Kp ≥ 6- (FAR)</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}

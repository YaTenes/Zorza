// Sekcja „Paski Słońca 1932–dziś”: jeden pasek na rok, kolor = średni Kp w roku (dane GFZ).
// Pod paskami: ile dni w roku najwyższy Kp sięgnął progu 6- (przybliżony próg zorzy w Polsce).

const d3 = window.d3;
const nf2 = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Skala kolorów: od ciemnego granatu (spokój) przez zieleń zorzy do bladego fioletu (dużo burz).
// Jasność rośnie z każdym krokiem, więc kolory da się odróżnić także bez rozróżniania barw.
const COLORS = ["#0D1830", "#164A5C", "#2F9C86", "#4BE3A0", "#C9F5DF", "#EFE3FF"];
const DOMAIN = [0.8, 3.2]; // stały zakres średniego Kp – obejmuje wszystkie lata od 1932 r.

const toObj = ([year, mean, storm, aurora, incomplete]) => ({ year, mean, storm, aurora, incomplete: !!incomplete });

export function setupStripes(data, { whenVisible, onResize, makeTooltip, reduceMotion }) {
  const el = document.getElementById("stripes-chart");
  if (!el || !data.yearly?.length) return;
  const years = data.yearly.map(toObj);
  const color = d3.scaleSequential(d3.interpolateRgbBasis(COLORS)).domain(DOMAIN).clamp(true);

  renderLegend(document.getElementById("stripes-legend"), color);
  renderFacts(document.getElementById("stripes-facts"), years);
  renderDetails(document.getElementById("stripes-details"), years);

  const draw = (animate) => render(el, years, color, animate, makeTooltip);
  whenVisible(el, draw);
  onResize(el, () => draw(false));
}

function render(el, years, color, animate, makeTooltip) {
  el.innerHTML = "";
  const width = el.clientWidth || 700;
  const narrow = width < 560;
  const m = { top: 4, right: 4, bottom: 26, left: 4 };
  const stripeH = narrow ? 120 : 170;
  const gap = 34;                       // miejsce na podpis wykresu dni
  const barsH = narrow ? 60 : 80;
  const height = m.top + stripeH + gap + barsH + m.bottom;

  const x = d3.scaleBand().domain(years.map((d) => d.year)).range([m.left, width - m.right]).paddingInner(0);
  const maxAurora = d3.max(years, (d) => d.aurora) || 1;
  const yBars = d3.scaleLinear().domain([0, maxAurora]).nice().range([barsH, 0]);
  const barsTop = m.top + stripeH + gap;

  const svg = d3.select(el).append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("role", "img")
    .attr("aria-label", `Paski Słońca: średni Kp w każdym roku od ${years[0].year} do ${years.at(-1).year}, a pod nimi liczba dni z Kp co najmniej 6-. Liczby w tabeli poniżej wykresu.`);

  // Paski (kolor = średni Kp)
  const stripes = svg.append("g");
  stripes.selectAll("rect").data(years).join("rect")
    .attr("x", (d) => x(d.year))
    .attr("y", m.top)
    .attr("width", x.bandwidth() + 0.6)   // +0.6 px usuwa cienkie szczeliny między paskami
    .attr("height", stripeH)
    .attr("fill", (d) => color(d.mean))
    .attr("opacity", animate ? 0 : 1)
    .transition().delay((d, i) => (animate ? i * 14 : 0)).duration(animate ? 400 : 0)
    .attr("opacity", 1);

  // Rok niepełny lub z pomiarami wstępnymi – ukośne kreskowanie
  const last = years.at(-1);
  if (last.incomplete) {
    const pid = `hatch-${Math.random().toString(36).slice(2, 7)}`;
    svg.append("defs").append("pattern").attr("id", pid).attr("width", 5).attr("height", 5)
      .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)")
      .append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 5)
      .attr("stroke", "rgba(7,11,20,0.55)").attr("stroke-width", 2);
    svg.append("rect").attr("x", x(last.year)).attr("y", m.top)
      .attr("width", x.bandwidth() + 0.6).attr("height", stripeH).attr("fill", `url(#${pid})`);
  }

  // Wykres dni z Kp ≥ 6-
  svg.append("text").attr("class", "axis-label").attr("x", m.left).attr("y", barsTop - 10)
    .text(narrow ? "Dni z Kp ≥ 6- w roku" : "Dni z Kp ≥ 6- w roku (próg zorzy w Polsce – przybliżenie)");
  const ticks = yBars.ticks(2).filter((t) => t > 0);
  svg.append("g").selectAll("line").data(ticks).join("line")
    .attr("class", "gridline")
    .attr("x1", m.left).attr("x2", width - m.right)
    .attr("y1", (t) => barsTop + yBars(t)).attr("y2", (t) => barsTop + yBars(t));
  svg.append("g").selectAll("text").data(ticks).join("text")
    .attr("class", "axis-label").attr("text-anchor", "end")
    .attr("x", width - m.right).attr("y", (t) => barsTop + yBars(t) - 3).text((t) => t);
  svg.append("g").selectAll("rect").data(years).join("rect")
    .attr("class", (d) => (d.incomplete ? "aurora-bar incomplete" : "aurora-bar"))
    .attr("x", (d) => x(d.year) + x.bandwidth() * 0.15)
    .attr("width", Math.max(1, x.bandwidth() * 0.7))
    .attr("y", barsTop + barsH).attr("height", 0)
    .transition().delay((d, i) => (animate ? 300 + i * 14 : 0)).duration(animate ? 400 : 0)
    .attr("y", (d) => barsTop + yBars(d.aurora))
    .attr("height", (d) => barsH - yBars(d.aurora));

  // Oś lat
  const step = narrow ? 20 : 10;
  const tickYears = years.map((d) => d.year).filter((y) => y % step === 0);
  const axis = svg.append("g").attr("class", "axis")
    .attr("transform", `translate(0,${barsTop + barsH})`)
    .call(d3.axisBottom(x).tickValues(tickYears).tickSize(4).tickPadding(6));
  axis.select(".domain").remove();

  // Zaznaczenie pod kursorem + dymek
  const hl = svg.append("rect").attr("class", "stripe-hl").attr("y", m.top - 2)
    .attr("height", barsTop + barsH - m.top + 2).attr("width", x.bandwidth() + 2).attr("visibility", "hidden");
  const tip = makeTooltip(el);
  const yearAt = (px) => {
    const i = Math.floor((px - m.left) / x.step());
    return years[Math.max(0, Math.min(years.length - 1, i))];
  };
  svg.append("rect").attr("x", m.left).attr("y", 0).attr("width", width - m.left - m.right)
    .attr("height", barsTop + barsH).attr("fill", "transparent")
    .on("pointermove", (ev) => {
      const [px, py] = d3.pointer(ev, el);
      const d = yearAt(d3.pointer(ev)[0]);
      hl.attr("x", x(d.year) - 1).attr("visibility", "visible");
      const note = d.incomplete
        ? `<br><span class="muted">rok niepełny lub z pomiarami wstępnymi – liczby mogą się zmienić</span>` : "";
      tip.show(`<strong>${d.year}</strong><br>średni Kp: ${nf2.format(d.mean)}<br>
        dni z burzą (Kp ≥ 5-): ${d.storm}<br>dni z Kp ≥ 6-: ${d.aurora}${note}`, px, py);
    })
    .on("pointerleave", () => { hl.attr("visibility", "hidden"); tip.hide(); });
}

function renderLegend(el, color) {
  if (!el) return;
  const stops = d3.range(0, 1.0001, 0.1).map((t) => color(DOMAIN[0] + t * (DOMAIN[1] - DOMAIN[0])));
  el.innerHTML = `
    <span>Średni Kp w roku:</span>
    <span class="grad-wrap">
      <span class="grad" style="background:linear-gradient(90deg, ${stops.join(",")})"></span>
      <span class="grad-ticks"><span>${nf2.format(DOMAIN[0])} – spokojnie</span><span>${nf2.format(DOMAIN[1])} – burzliwie</span></span>
    </span>
    <span class="hatch-note"><span class="swatch hatch" aria-hidden="true"></span>rok niepełny / pomiary wstępne</span>`;
}

function renderFacts(el, years) {
  if (!el) return;
  const full = years.filter((d) => !d.incomplete);
  const calm = d3.least(full, (d) => d.mean);
  const wild = d3.greatest(full, (d) => d.mean);
  const now = years.at(-1);
  el.innerHTML = `
    <div class="stat small"><div class="value">${wild.year}</div><div class="label">najbardziej burzliwy rok (średni Kp ${nf2.format(wild.mean)})</div></div>
    <div class="stat small"><div class="value">${calm.year}</div><div class="label">najspokojniejszy rok (średni Kp ${nf2.format(calm.mean)})</div></div>
    <div class="stat small"><div class="value">${now.aurora}</div><div class="label">dni z Kp ≥ 6- w ${now.year} r.${now.incomplete ? " (do tej pory, z pomiarami wstępnymi)" : ""}</div></div>`;
}

function renderDetails(el, years) {
  if (!el) return;
  const rows = years.slice().reverse().map((d) => `<tr><td>${d.year}${d.incomplete ? "*" : ""}</td>
      <td>${nf2.format(d.mean)}</td><td>${d.storm}</td><td>${d.aurora}</td></tr>`).join("");
  el.innerHTML = `
    <p><strong>Źródło:</strong> GFZ Helmholtz Centre for Geosciences, indeks Kp od 1932 r. (CC BY 4.0).
      Średni Kp to średnia ze wszystkich 3-godzinnych wartości w roku. „Dzień z burzą” to dzień, w którym
      najwyższy Kp wyniósł co najmniej 5- (4,67); „dzień z Kp ≥ 6-” – co najmniej 5,67. Próg 6- to nasze
      przybliżenie progu, od którego zorza bywa widoczna w Polsce – nie oznacza, że tego dnia ją widziano.</p>
    <p>* rok niepełny albo zawierający pomiary wstępne – liczby mogą się jeszcze zmienić.</p>
    <div class="table-wrap table-scroll"><table>
      <caption>Aktywność geomagnetyczna w kolejnych latach</caption>
      <thead><tr><th scope="col">Rok</th><th scope="col">Średni Kp</th><th scope="col">Dni z burzą (Kp ≥ 5-)</th><th scope="col">Dni z Kp ≥ 6-</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}

// Czy kosmos dotrzymał słowa? – wykresy strony głównej.
// Dane: data/summary.json (przygotowany przez scripts/build_site_data.py).
// Biblioteka D3 jest wczytana wcześniej z vendor/d3.min.js jako zmienna globalna `d3`.

import { setupNow } from "./now.js";
import { setupStripes } from "./stripes.js";
import { setupLeadtime } from "./leadtime.js";
import { setupEvents } from "./events.js";

const d3 = window.d3;
const STALE_AFTER_DAYS = 3;          // po tylu dniach bez aktualizacji pokazujemy ostrzeżenie
const OBS_STALE_AFTER_DAYS = 2;      // GFZ publikuje Kp na bieżąco – pomiar starszy niż 2 dni oznacza problem
const FORECAST_GAP_DAYS = 2;         // NOAA wydaje prognozę codziennie – 2 dni bez nowej to już nie przypadek
const TIMELINE_DAYS = 30;
const STEP_MS = 3 * 3600 * 1000;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// ---------- Formatowanie po polsku ----------
const pl = d3.timeFormatLocale({
  dateTime: "%A, %e %B %Y, %X", date: "%d.%m.%Y", time: "%H:%M:%S", periods: ["", ""],
  days: ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"],
  shortDays: ["nd", "pn", "wt", "śr", "cz", "pt", "sb"],
  months: ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"],
  shortMonths: ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"],
});
const fmtDay = pl.utcFormat("%-d %B %Y");
const fmtDayShort = pl.utcFormat("%-d %b");
const fmtHour = pl.utcFormat("%H");
const nf2 = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfPct = new Intl.NumberFormat("pl-PL", { style: "percent", maximumFractionDigits: 0 });

const kp = (thirds) => thirds / 3;
const fmtKp = (thirds) => (thirds == null ? "–" : nf2.format(kp(thirds)));
const fmtSigned = (x) => (x > 0 ? "+" : x < 0 ? "−" : "") + nf2.format(Math.abs(x));
const pct = (x) => (x == null ? "–" : nfPct.format(x));
const intervalLabel = (t) => {
  const end = new Date(t.getTime() + STEP_MS);
  return `${fmtDay(t)}, ${fmtHour(t)}–${fmtHour(end) === "00" ? "24" : fmtHour(end)} UT`;
};
const leadName = { 1: "na dziś", 2: "na jutro", 3: "na pojutrze" };

// ---------- Wczytanie danych ----------
async function loadData() {
  const res = await fetch("data/summary.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Polska odmiana liczebników: 1 prognozę, 2–4 prognozy, 5+ prognoz (ale 12–14 prognoz).
function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, dd = n % 100;
  return d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14) ? few : many;
}

function prepare(data) {
  const s = data.series;
  const start = new Date(s.start);
  const rows = s.observed.map((obs, i) => {
    const t = new Date(start.getTime() + i * STEP_MS);
    const f = { 1: s.forecast["1"][i], 2: s.forecast["2"][i], 3: s.forecast["3"][i] };
    // Najnowsza prognoza wydana przed tym przedziałem: zwykle „na dziś”,
    // a dla 00–03 UT (który o 00:30 już trwa) – „na jutro” z poprzedniego dnia.
    const latestLead = f[1] != null ? 1 : f[2] != null ? 2 : f[3] != null ? 3 : null;
    return {
      i, t, mid: new Date(t.getTime() + STEP_MS / 2), obs, f, latestLead,
      latest: latestLead ? f[latestLead] : null,
      nowcast: s.nowcast_from != null && i >= s.nowcast_from,
    };
  });
  return { ...data, rows };
}

// ---------- Nagłówek: stan danych ----------
function renderStatus(data) {
  const p = data.period;
  const generated = new Date(data.generated_at);
  const last = data.last_measurement;
  const status = document.getElementById("status");
  status.innerHTML = "";
  const items = [
    `Sprawdzone prognozy NOAA: wydane ${fmtDay(new Date(p.first_issue))} – ${fmtDay(new Date(p.last_issue))}` +
      ` (${p.forecasts} ${plural(p.forecasts, "dzień", "dni", "dni")}` +
      (data.missing_forecast_days.length
        ? `; w archiwum NOAA brakuje ${data.missing_forecast_days.length} ${plural(data.missing_forecast_days.length, "dnia", "dni", "dni")})`
        : ")"),
    `Ostatni pomiar Kp (GFZ): ${intervalLabel(new Date(last.time))}${last.source === "nowcast" ? " (wstępny)" : ""}`,
    `Dane przeliczone: ${fmtDay(generated)}`,
  ];
  items.forEach((text, k) => {
    const span = document.createElement("span");
    if (k === 0) {
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.setAttribute("aria-hidden", "true");
      span.append(dot);
    }
    span.append(text);
    status.append(span);
  });
  document.getElementById("footer-updated").textContent =
    `Ostatnia aktualizacja danych: ${fmtDay(generated)} (${data.generated_at.slice(11, 16)} UTC).`;

  // Ostrzeżenie: strona dawno nieprzeliczona ALBO najnowszy pomiar jest stary (np. GFZ nie odpowiadało)
  const ageDays = (Date.now() - generated.getTime()) / 86400000;
  const lastEnd = new Date(new Date(last.time).getTime() + STEP_MS);
  const obsAgeDays = (Date.now() - lastEnd.getTime()) / 86400000;
  const n = document.getElementById("stale-notice");
  if (ageDays > STALE_AFTER_DAYS) {
    n.innerHTML = `<strong>Dane mogą być nieaktualne.</strong> Ostatnia aktualizacja była ${Math.floor(ageDays)} dni temu
      (${fmtDay(generated)}). Wykresy pokazują stan z tamtego dnia, a nie bieżący.`;
    n.hidden = false;
  } else if (obsAgeDays > OBS_STALE_AFTER_DAYS) {
    n.innerHTML = `<strong>Pomiary są opóźnione.</strong> Najnowszy pomiar Kp pochodzi z ${intervalLabel(new Date(last.time))},
      czyli sprzed ${Math.floor(obsAgeDays)} dni. Porównanie kończy się w tym miejscu.`;
    n.hidden = false;
  }

  // Ostrzeżenie: od kilku dni nie ma nowej prognozy NOAA. Liczymy względem dnia przeliczenia danych,
  // a nie dzisiejszej daty – to, że sama strona jest nieaktualna, mówi komunikat powyżej.
  if (data.latest_forecast_issue) {
    const latest = new Date(data.latest_forecast_issue + "T00:30Z");
    const gapDays = Math.floor((d3.utcDay.floor(generated) - d3.utcDay.floor(latest)) / 86400000);
    if (gapDays >= FORECAST_GAP_DAYS) {
      const f = document.getElementById("forecast-notice");
      f.innerHTML = `<strong>Brak nowych prognoz NOAA.</strong> Najnowsza prognoza, jaką mamy, została wydana
        ${fmtDay(latest)}, czyli ${gapDays} ${plural(gapDays, "dzień", "dni", "dni")} przed ostatnią aktualizacją strony.
        NOAA mogła jej nie opublikować albo nie udało nam się jej pobrać. Dni bez prognozy nie trafiają do porównania.`;
      f.hidden = false;
    }
  }

  const days = data.period.forecasts;
  if (days < 365) {
    const n = document.getElementById("sample-notice");
    const missing = data.missing_forecast_days.length;
    n.innerHTML = `<strong>Wersja próbna.</strong> Analiza obejmuje tylko ${days} ${plural(days, "prognozę", "prognozy", "prognoz")} z ${fmtDay(new Date(p.first_issue))}
      – ${fmtDay(new Date(p.last_issue))}. To za mało na mocne wnioski, zwłaszcza o burzach, których w tym czasie było niewiele.` +
      (missing ? ` W archiwum NOAA brakuje prognoz z ${missing} ${missing === 1 ? "dnia" : "dni"}.` : "");
    n.hidden = false;
  }
}

// ---------- Wspólne: dymek z opisem ----------
function makeTooltip(container) {
  const tip = d3.select(container).append("div").attr("class", "tooltip").attr("role", "presentation");
  return {
    show(html, x, y) {
      tip.html(html).classed("visible", true);
      const box = container.getBoundingClientRect();
      const w = tip.node().offsetWidth;
      const left = Math.min(Math.max(0, x + 14), box.width - w);
      tip.style("left", `${left}px`).style("top", `${Math.max(0, y - 10)}px`);
    },
    hide() { tip.classed("visible", false); },
  };
}

function thresholdLines(g, y, x0, x1, thresholds) {
  const items = [
    { v: thresholds.storm.value, text: "burza (G1+)", color: "#C9A4F0" },
    { v: thresholds.aurora_pl.value, text: "zorza w Polsce możliwa (przybliżenie)", color: "#FFC59A" },
  ];
  const t = g.append("g").attr("class", "threshold");
  items.forEach((d) => {
    t.append("line").attr("x1", x0).attr("x2", x1).attr("y1", y(d.v)).attr("y2", y(d.v)).attr("stroke", d.color).attr("opacity", 0.55);
    t.append("text").attr("x", x1 - 4).attr("y", y(d.v) - 5).attr("text-anchor", "end").attr("fill", d.color).text(d.text);
  });
}

// ---------- Sekcja 2: Prognoza kontra rzeczywistość ----------
function dailySummary(rows) {
  const byDay = d3.group(rows, (r) => d3.utcDay.floor(r.t).getTime());
  return Array.from(byDay, ([day, rs]) => {
    const fc = rs.map((r) => r.latest).filter((v) => v != null);
    const ob = rs.map((r) => r.obs).filter((v) => v != null);
    const maxF = fc.length ? d3.max(fc) : null;
    const maxO = ob.length ? d3.max(ob) : null;
    const status = maxF == null || maxO == null ? "none" : Math.abs(maxF - maxO) > 3 ? "miss" : "ok";
    return { day: new Date(day), maxF, maxO, status, nowcast: rs.some((r) => r.nowcast) };
  });
}

function renderTimeline(data, animate) {
  const el = document.getElementById("timeline-chart");
  el.innerHTML = "";
  const all = data.rows;
  const end = all[all.length - 1].t;
  // 30 dni wstecz, ale nie wcześniej niż początek danych
  const from = d3.max([d3.utcDay.offset(d3.utcDay.floor(end), -(TIMELINE_DAYS - 1)), d3.utcDay.floor(all[0].t)]);
  const rows = all.filter((r) => r.t >= from);
  const days = dailySummary(rows);
  const mae = data.metrics["1"].mae;

  const width = el.clientWidth || 800;
  const height = Math.round(Math.max(250, Math.min(420, width * 0.48)));
  const hasNowcast = rows.some((r) => r.nowcast);
  const m = { top: 16, right: 12, bottom: hasNowcast ? 62 : 30, left: 34 };
  const x = d3.scaleUtc().domain([from, d3.utcDay.offset(d3.utcDay.floor(end), 1)]).range([m.left, width - m.right]);
  const y = d3.scaleLinear().domain([0, 9]).range([height - m.bottom, m.top]);

  const missCount = days.filter((d) => d.status === "miss").length;
  const svg = d3.select(el).append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("role", "img")
    .attr("aria-label", `Wykres prognozowanego i zmierzonego indeksu Kp z ostatnich ${days.length} dni. ` +
      `Dni chybionych: ${missCount}. Szczegóły w tabeli pod wykresem.`);

  const defs = svg.append("defs");
  defs.append("filter").attr("id", "blur-glow").attr("x", "-10%").attr("y", "-50%").attr("width", "120%").attr("height", "200%")
    .append("feGaussianBlur").attr("stdDeviation", 5);
  defs.append("filter").attr("id", "line-glow").append("feGaussianBlur").attr("stdDeviation", 3);
  const clip = defs.append("clipPath").attr("id", "reveal").append("rect")
    .attr("x", 0).attr("y", 0).attr("height", height).attr("width", animate ? m.left : width);

  // Dni chybione / bez prognozy
  const dayW = (d) => x(d3.utcDay.offset(d.day, 1)) - x(d.day);
  svg.append("g").selectAll("rect").data(days.filter((d) => d.status !== "ok")).join("rect")
    .attr("x", (d) => x(d.day)).attr("width", dayW)
    .attr("y", m.top).attr("height", height - m.top - m.bottom)
    .attr("fill", (d) => (d.status === "miss" ? "rgba(255,159,90,0.13)" : "rgba(163,176,198,0.06)"));
  svg.append("g").selectAll("rect").data(days.filter((d) => d.status === "miss")).join("rect")
    .attr("x", (d) => x(d.day) + 1).attr("width", (d) => Math.max(1, dayW(d) - 2))
    .attr("y", m.top - 6).attr("height", 4).attr("rx", 2).attr("fill", "#FF9F5A");

  // Siatka i osie
  svg.append("g").selectAll("line").data(d3.range(0, 10)).join("line").attr("class", "gridline")
    .attr("x1", m.left).attr("x2", width - m.right).attr("y1", y).attr("y2", y).attr("opacity", 0.6);
  // Co ile dni podpis na osi – tak, żeby podpisy (ok. 50 px) na siebie nie nachodziły
  const nDays = days.length;
  const tickEvery = Math.max(1, Math.ceil(nDays / Math.floor((width - m.left - m.right) / 56)));
  const tickDays = d3.utcDays(from, x.domain()[1]).filter((d, i) => i % tickEvery === 0);
  svg.append("g").attr("class", "axis").attr("transform", `translate(0,${height - m.bottom})`)
    .call(d3.axisBottom(x).tickValues(tickDays).tickFormat(fmtDayShort).tickSizeOuter(0));
  svg.append("g").attr("class", "axis").attr("transform", `translate(${m.left},0)`)
    .call(d3.axisLeft(y).ticks(9).tickSize(0).tickPadding(8)).call((g) => g.select(".domain").remove());
  svg.append("text").attr("class", "axis-label").attr("x", m.left + 4).attr("y", m.top + 10).text("Kp");
  thresholdLines(svg, y, m.left, width - m.right, data.thresholds);

  // Prognoza: rozmyta poświata ±MAE
  const fc = rows.filter((r) => r.latest != null);
  const area = d3.area().defined((r) => r.latest != null).curve(d3.curveMonotoneX)
    .x((r) => x(r.mid)).y0((r) => y(Math.max(0, kp(r.latest) - mae))).y1((r) => y(Math.min(9, kp(r.latest) + mae)));
  const gF = svg.append("g").attr("clip-path", "url(#reveal)");
  gF.append("path").datum(rows).attr("d", area).attr("fill", "rgba(199,125,255,0.55)").attr("filter", "url(#blur-glow)");
  gF.append("path").datum(rows).attr("d", d3.line().defined((r) => r.latest != null).curve(d3.curveMonotoneX)
    .x((r) => x(r.mid)).y((r) => y(kp(r.latest))))
    .attr("fill", "none").attr("stroke", "#C77DFF").attr("stroke-width", 1.2).attr("opacity", 0.8);

  // Pomiar: jasna linia z poświatą
  const line = d3.line().defined((r) => r.obs != null).curve(d3.curveMonotoneX).x((r) => x(r.mid)).y((r) => y(kp(r.obs)));
  const gO = svg.append("g").attr("clip-path", "url(#reveal)");
  gO.append("path").datum(rows).attr("d", line).attr("fill", "none").attr("stroke", "#4BE3A0")
    .attr("stroke-width", 5).attr("opacity", 0.35).attr("filter", "url(#line-glow)");
  gO.append("path").datum(rows).attr("d", line).attr("fill", "none").attr("stroke", "#4BE3A0")
    .attr("stroke-width", 2.2).attr("stroke-linejoin", "round");

  // Klamra pod osią czasu: od kiedy pomiary są wstępne (GFZ zastąpi je później definitywnymi)
  const nowIdx = rows.findIndex((r) => r.nowcast);
  if (nowIdx >= 0) {
    const bx0 = x(rows[nowIdx].t);
    const bx1 = Math.min(x(new Date(rows[rows.length - 1].t.getTime() + STEP_MS)), width - m.right);
    const by = height - 22;
    const br = svg.append("g").attr("class", "nowcast-bracket");
    br.append("path").attr("d", `M${bx0},${by - 5}V${by}H${bx1}V${by - 5}`)
      .attr("fill", "none").attr("stroke", "#A3B0C6").attr("stroke-width", 1.2);
    const wide = bx1 - bx0 > 230;
    br.append("text").attr("class", "axis-label").attr("y", by + 15)
      .attr("x", wide ? (bx0 + bx1) / 2 : bx1).attr("text-anchor", wide ? "middle" : "end")
      .text("pomiary wstępne – mogą się jeszcze zmienić");
  }

  if (animate) clip.transition().duration(2400).ease(d3.easeCubicInOut).attr("width", width);

  // Dymek po najechaniu / dotknięciu
  const tip = makeTooltip(el);
  const guide = svg.append("line").attr("y1", m.top).attr("y2", height - m.bottom).attr("stroke", "#E8EDF6").attr("opacity", 0);
  const bisect = d3.bisector((r) => r.mid).center;
  svg.append("rect").attr("x", m.left).attr("y", m.top).attr("width", width - m.left - m.right).attr("height", height - m.top - m.bottom)
    .attr("fill", "transparent")
    .on("pointermove", (ev) => {
      const [px, py] = d3.pointer(ev);
      const r = rows[bisect(rows, x.invert(px))];
      if (!r) return;
      guide.attr("x1", x(r.mid)).attr("x2", x(r.mid)).attr("opacity", 0.25);
      const scale = el.clientWidth / width;
      tip.show(`<strong>${intervalLabel(r.t)}</strong><br>
        Prognoza ${r.latestLead ? leadName[r.latestLead] : ""}: <strong>${fmtKp(r.latest)}</strong><br>
        Pomiar: <strong>${fmtKp(r.obs)}</strong> <span class="muted">${r.nowcast ? "(wstępny)" : ""}</span>`,
      x(r.mid) * scale, py * scale);
    })
    .on("pointerleave", () => { tip.hide(); guide.attr("opacity", 0); });

  renderTimelineDetails(data, days, mae, nowIdx >= 0 ? rows[nowIdx].t : null);
}

function renderTimelineDetails(data, days, mae, nowcastFrom) {
  const el = document.getElementById("timeline-details");
  const rowsHtml = days.slice().reverse().map((d) => {
    const diff = d.maxF != null && d.maxO != null ? fmtSigned(kp(d.maxF - d.maxO)) : "–";
    const verdict = d.status === "miss" ? "chybiony" : d.status === "ok" ? "zgodny (±1)" : "brak prognozy";
    return `<tr><td>${fmtDay(d.day)}${d.nowcast ? "*" : ""}</td><td>${fmtKp(d.maxF)}</td><td>${fmtKp(d.maxO)}</td>
      <td>${diff}</td><td class="${d.status === "miss" ? "miss" : ""}">${verdict}</td></tr>`;
  }).join("");
  el.innerHTML = `
    <p><strong>Prognoza:</strong> ${data.sources.forecast}. Dla każdego 3-godzinnego przedziału bierzemy najnowszą prognozę
      wydaną przed jego początkiem (wydanie z 00:30 UT; dla przedziału 00–03 UT – wydanie z poprzedniego dnia).
      Szerokość poświaty to ±${nf2.format(mae)} Kp, czyli średni błąd prognoz „na dziś” w całym badanym okresie –
      <em>to nasze przybliżenie niepewności</em>, a nie wartość podawana przez NOAA.</p>
    <p><strong>Pomiar:</strong> ${data.sources.observed}.
      ${nowcastFrom ? `Wartości od ${intervalLabel(nowcastFrom)} są wstępne (nowcast) i mogą się jeszcze zmienić – w tabeli oznaczone gwiazdką.` : ""}</p>
    <p><strong>Dzień chybiony</strong> – najwyższy Kp zapowiedziany na dany dzień różnił się od najwyższego zmierzonego o więcej niż 1.</p>
    <div class="table-wrap"><table>
      <caption>Najwyższy Kp w poszczególnych dniach (czas UT)</caption>
      <thead><tr><th scope="col">Dzień</th><th scope="col">Prognoza</th><th scope="col">Pomiar</th><th scope="col">Różnica</th><th scope="col">Ocena</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table></div>`;
}

// ---------- Sekcja 3: Tarcza trafności ----------
function renderShield(data, lead, animate) {
  const el = document.getElementById("shield-chart");
  el.innerHTML = "";
  const ok = (p) => Math.abs(p.err) <= 1.005;
  // Lekkie, stałe (zawsze takie samo) rozsunięcie w pionie, najwyżej ±0,14 Kp: błędy przyjmują tylko
  // wartości co 1/3 Kp, więc bez tego tysiące punktów leżałyby jeden na drugim. Punkt „trafiony”
  // nigdy nie wychodzi poza strefę ±1, a „chybiony” nigdy do niej nie wchodzi.
  const jitter = (i) => ((((i + 1) * 2654435761) >>> 0) / 4294967296 - 0.5) * 0.28;
  const pts = data.rows.filter((r) => r.f[lead] != null && r.obs != null).map((r) => {
    const p = { r, err: kp(r.f[lead] - r.obs), forecast: r.f[lead] };
    p.yv = ok(p) ? Math.max(-1, Math.min(1, p.err + jitter(r.i))) : p.err + jitter(r.i);
    return p;
  });
  const width = el.clientWidth || 700;
  const narrow = width < 520;
  const height = Math.round(Math.max(260, Math.min(400, width * 0.6)));
  const histW = narrow ? 46 : 78;                 // pasek z rozkładem błędów po prawej
  const m = { top: 22, right: histW + 16, bottom: 30, left: 38 };
  const lim = Math.max(3, Math.ceil(d3.max(pts, (p) => Math.abs(p.err)) || 0));
  const x = d3.scaleUtc().domain(d3.extent(data.rows, (r) => r.mid)).range([m.left + 6, width - m.right - 6]);
  const y = d3.scaleLinear().domain([-lim - 0.2, lim + 0.2]).range([height - m.bottom, m.top]);
  // Przy długim okresie podpisujemy kwartały, a styczeń – numerem roku
  const [t0, t1] = x.domain();
  const long = t1 - t0 > 120 * 86400000;
  const fmtMonth = pl.utcFormat("%b");
  const xAxis = d3.axisBottom(x).tickSizeOuter(0);
  if (long) {
    // Przy kilku latach danych podpis co kwartał byłby za gęsty – wtedy co pół roku (na telefonie co rok).
    const years = (t1 - t0) / (365.25 * 86400000);
    const step = years > 2 ? (narrow ? 12 : 6) : (narrow ? 6 : 3);
    xAxis.ticks(d3.utcMonth.every(step)).tickFormat((d, i) => {
      const year = String(d.getUTCFullYear());
      if (d.getUTCMonth() === 0) return year;
      return i === 0 ? `${fmtMonth(d)} ${year}` : fmtMonth(d);   // pierwszy podpis zawsze z rokiem
    });
  }
  else xAxis.ticks(narrow ? 4 : 7).tickFormat(fmtDayShort);

  const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img")
    .attr("aria-label", `Błędy ${pts.length} prognoz ${leadName[lead]}. Liczby obok wykresu i w tabeli poniżej.`);

  // Strefa ±1
  svg.append("rect").attr("x", m.left).attr("width", width - m.left - m.right)
    .attr("y", y(1)).attr("height", y(-1) - y(1)).attr("fill", "rgba(75,227,160,0.10)");
  [1, -1].forEach((v) => svg.append("line").attr("x1", m.left).attr("x2", width - m.right).attr("y1", y(v)).attr("y2", y(v))
    .attr("stroke", "rgba(75,227,160,0.5)").attr("stroke-dasharray", "4 5"));
  svg.append("line").attr("x1", m.left).attr("x2", width - m.right).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "#3B4A68");

  svg.append("g").attr("class", "axis").attr("transform", `translate(0,${height - m.bottom})`)
    .call(xAxis);
  svg.append("g").attr("class", "axis").attr("transform", `translate(${m.left},0)`)
    .call(d3.axisLeft(y).ticks(Math.min(2 * lim, 12)).tickFormat((v) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0")).tickSize(0).tickPadding(8))
    .call((g) => g.select(".domain").remove());
  svg.append("text").attr("class", "axis-label").attr("x", m.left + 6).attr("y", m.top - 8).text("↑ prognoza za wysoka");
  svg.append("text").attr("class", "axis-label").attr("x", m.left + 6).attr("y", height - m.bottom - 8).text("↓ prognoza za niska");

  // Punkty: oba rodzaje tej samej wielkości i przezroczystości, żeby żaden nie „ważył” wizualnie więcej.
  // Przy tysiącach prognoz punkty są mniejsze i półprzezroczyste – gęstość widać po jasności.
  const many = pts.length > 1500;
  const radius = many ? (narrow ? 1.3 : 1.7) : 2.8;
  const clipId = `shield-reveal-${lead}`;
  const clip = svg.append("defs").append("clipPath").attr("id", clipId).append("rect")
    .attr("x", 0).attr("y", 0).attr("height", height).attr("width", animate ? m.left : width);
  svg.append("g").attr("clip-path", `url(#${clipId})`).selectAll("circle").data(pts).join("circle")
    .attr("cx", (p) => x(p.r.mid)).attr("cy", (p) => y(p.yv)).attr("r", radius)
    .attr("fill", (p) => (ok(p) ? "#4BE3A0" : "#FF9F5A"))
    .attr("opacity", many ? 0.5 : 0.8);
  if (animate) clip.transition().duration(1800).ease(d3.easeCubicInOut).attr("width", width);

  // Rozkład błędów po prawej: jaka część prognoz miała dany błąd (co 1/3 Kp)
  const bins = d3.rollups(pts, (v) => v.length, (p) => Math.round(p.err * 3));
  const maxShare = d3.max(bins, (b) => b[1]) / pts.length;
  const hx0 = width - histW - 4;
  const hx = d3.scaleLinear().domain([0, maxShare]).range([0, histW - 6]);
  const barH = Math.max(1.5, (y(0) - y(1 / 3)) * 0.78);
  svg.append("line").attr("x1", hx0 - 6).attr("x2", hx0 - 6).attr("y1", m.top).attr("y2", height - m.bottom).attr("stroke", "#3B4A68");
  svg.append("text").attr("class", "axis-label").attr("x", width - 2).attr("y", m.top - 8).attr("text-anchor", "end")
    .text(narrow ? "ile" : "ile prognoz");
  const bars = svg.append("g").selectAll("rect").data(bins).join("rect")
    .attr("x", hx0).attr("y", ([k]) => y(k / 3) - barH / 2).attr("height", barH).attr("rx", 1)
    .attr("fill", ([k]) => (Math.abs(k) <= 3 ? "#4BE3A0" : "#FF9F5A"))
    .attr("width", animate ? 0 : ([, n]) => hx(n / pts.length));
  bars.append("title").text(([k, n]) => `Błąd ${fmtSigned(k / 3)} Kp: ${nfPct.format(n / pts.length)} prognoz (${n})`);
  if (animate) bars.transition().delay(600).duration(1200).ease(d3.easeCubicOut).attr("width", ([, n]) => hx(n / pts.length));

  // Dymek: najbliższy punkt
  const tip = makeTooltip(el);
  const delaunay = d3.Delaunay.from(pts, (p) => x(p.r.mid), (p) => y(p.yv));
  const hl = svg.append("circle").attr("r", 7).attr("fill", "none").attr("stroke", "#E8EDF6").attr("opacity", 0);
  svg.append("rect").attr("x", m.left).attr("y", m.top).attr("width", width - m.left - m.right).attr("height", height - m.top - m.bottom)
    .attr("fill", "transparent")
    .on("pointermove", (ev) => {
      const [px, py] = d3.pointer(ev);
      const p = pts[delaunay.find(px, py)];
      if (!p) return;
      hl.attr("cx", x(p.r.mid)).attr("cy", y(p.yv)).attr("opacity", 0.8);
      const scale = el.clientWidth / width;
      tip.show(`<strong>${intervalLabel(p.r.t)}</strong><br>Prognoza ${leadName[lead]}: <strong>${fmtKp(p.forecast)}</strong><br>
        Pomiar: <strong>${fmtKp(p.r.obs)}</strong>${p.r.nowcast ? ' <span class="muted">(wstępny)</span>' : ""}<br>
        Błąd: <strong>${fmtSigned(p.err)}</strong>`, x(p.r.mid) * scale, y(p.yv) * scale);
    })
    .on("pointerleave", () => { tip.hide(); hl.attr("opacity", 0); });

  renderShieldStats(data.metrics[String(lead)], lead);
}

function renderShieldStats(mx, lead) {
  const el = document.getElementById("shield-stats");
  if (!mx || !mx.n) { el.innerHTML = "<p>Brak danych dla tego wyprzedzenia.</p>"; return; }
  el.innerHTML = `
    <div class="stat ok"><div class="value">${pct(mx.within_1)}</div><div class="label">prognoz ${leadName[lead]} trafiło z dokładnością ±1 Kp</div></div>
    <div class="stat over"><div class="value">${pct(mx.over_by_more_than_1)}</div><div class="label">przesadziło o ponad 1 Kp</div></div>
    <div class="stat under"><div class="value">${pct(mx.under_by_more_than_1)}</div><div class="label">nie doszacowało o ponad 1 Kp</div></div>
    <div class="stat small"><div class="value">${nf2.format(mx.mae)} Kp</div><div class="label">średni błąd · obciążenie ${fmtSigned(mx.bias)} Kp</div></div>
    <p class="label" style="color:var(--muted);font-size:.85rem;margin:0">Na podstawie ${mx.n} przedziałów 3-godzinnych.</p>`;
}

function renderShieldDetails(data) {
  const row = (lead) => {
    const mx = data.metrics[String(lead)];
    return `<tr><td>${leadName[lead]} (dzień ${lead})</td><td>${mx.n}</td><td>${nf2.format(mx.mae)}</td><td>${fmtSigned(mx.bias)}</td>
      <td>${pct(mx.within_1)}</td><td>${pct(mx.over_by_more_than_1)}</td><td>${pct(mx.under_by_more_than_1)}</td></tr>`;
  };
  document.getElementById("shield-details").innerHTML = `
    <p><strong>Jak liczymy:</strong> błąd = Kp z prognozy − Kp zmierzony w tym samym 3-godzinnym przedziale.
      Liczymy tylko przedziały, które zaczynają się po wydaniu prognozy (wydanie z 00:30 UT).
      „Na dziś” = dzień wydania, „na jutro” = następny dzień, „na pojutrze” = kolejny.</p>
    <p><strong>Źródła:</strong> ${data.sources.forecast}; ${data.sources.observed}.
      Udział wartości wstępnych (nowcast) wśród pomiarów: ${pct(data.nowcast_share)}.</p>
    <div class="table-wrap"><table>
      <caption>Trafność prognoz według wyprzedzenia</caption>
      <thead><tr><th scope="col">Prognoza</th><th scope="col">Liczba przedziałów</th><th scope="col">Średni błąd (Kp)</th>
        <th scope="col">Obciążenie (Kp)</th><th scope="col">Trafienia ±1</th><th scope="col">Za wysoko &gt;1</th><th scope="col">Za nisko &gt;1</th></tr></thead>
      <tbody>${[1, 2, 3].map(row).join("")}</tbody>
    </table></div>`;
}

// ---------- Przyciski „pokaż liczby i źródło” ----------
function wireDetailToggles() {
  document.querySelectorAll(".details-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const panel = document.getElementById(btn.getAttribute("aria-controls"));
      const open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "Ukryj liczby i źródło" : "Pokaż liczby i źródło";
      panel.hidden = !open;
    });
  });
}

// ---------- Animacja przy przewinięciu do wykresu ----------
function whenVisible(el, fn) {
  if (reduceMotion.matches || !("IntersectionObserver" in window)) { fn(false); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn(true); }
  }, { threshold: 0.3 });
  io.observe(el);
}

function onResize(el, fn) {
  let last = el.clientWidth;
  let timer;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (Math.abs(el.clientWidth - last) > 4) { last = el.clientWidth; fn(); }
    }, 150);
  }).observe(el);
}

// ---------- Start ----------
async function main() {
  wireDetailToggles();
  let data;
  try {
    data = prepare(await loadData());
  } catch (err) {
    document.getElementById("status").textContent = "";
    const n = document.getElementById("stale-notice");
    n.innerHTML = `<strong>Nie udało się wczytać danych.</strong> Spróbuj odświeżyć stronę. (${err.message})`;
    n.hidden = false;
    return;
  }
  renderStatus(data);
  setupNow(data, { intervalLabel, whenVisible, onResize, reduceMotion });
  setupStripes(data, { whenVisible, onResize, makeTooltip, reduceMotion });

  const tl = document.getElementById("timeline-chart");
  whenVisible(tl, (animate) => renderTimeline(data, animate));
  onResize(tl, () => renderTimeline(data, false));

  let lead = 1;
  const sh = document.getElementById("shield-chart");
  whenVisible(sh, (animate) => renderShield(data, lead, animate));
  onResize(sh, () => renderShield(data, lead, false));
  renderShieldStats(data.metrics["1"], 1);
  renderShieldDetails(data);

  setupLeadtime(data, { whenVisible, onResize });
  setupEvents(data, { whenVisible, onResize, makeTooltip, reduceMotion });

  document.querySelectorAll("#lead-toggle button").forEach((btn) => {
    btn.addEventListener("click", () => {
      lead = Number(btn.dataset.lead);
      document.querySelectorAll("#lead-toggle button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderShield(data, lead, !reduceMotion.matches);
    });
  });
}

main();

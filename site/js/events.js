// Sekcja „Burze i alerty zorzowe”: tablica zdarzeń pokazana obrazowo.
// Każdy kwadracik to jeden dzień, w którym prognoza zapowiadała burzę albo burza naprawdę wystąpiła:
//   fałszywy alarm (zapowiedziana, nie było) | trafiona | przegapiona (była, nie zapowiedziana).
// Dni spokojne zgodnie z prognozą tylko liczymy – jest ich tak dużo, że zasłoniłyby resztę.
// Dzień liczymy tak samo jak scripts/verify.py: najwyższy Kp z przedziałów, które zaczynają się po wydaniu prognozy.

const d3 = window.d3;
const nfPct = new Intl.NumberFormat("pl-PL", { style: "percent", maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (x) => (x == null ? "–" : nfPct.format(x));
const LEAD_NAME = { 1: "na dziś", 2: "na jutro", 3: "na pojutrze" };
const THRESH = {
  storm: { thirds: 14, name: "burza", many: "dni z burzą", label: "Burza (G1+, Kp ≥ 5-)" },
  aurora_pl: { thirds: 17, name: "Kp ≥ 6-", many: "dni z Kp ≥ 6-", label: "Kp ≥ 6- (zorza w Polsce – przybliżenie)" },
};
const GROUPS = [
  { key: "fa", title: "fałszywe alarmy", one: "fałszywy alarm", hint: "zapowiedziane, ale nie było", color: "#C77DFF" },
  { key: "hit", title: "trafione", one: "trafiony", hint: "zapowiedziane i były", color: "#4BE3A0" },
  { key: "miss", title: "przegapione", one: "przegapiony", hint: "były, ale nie zapowiedziane", color: "#FF9F5A" },
];

const fmtDay = (() => {
  const months = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
  return (d) => `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
})();

// Najwyższy prognozowany i zmierzony Kp (w trzecich częściach) dla każdego dnia, osobno dla wyprzedzenia 1–3
function dailyMax(rows, lead) {
  const days = new Map();
  for (const r of rows) {
    const f = r.f[lead];
    if (f == null || r.obs == null) continue;
    const key = Date.UTC(r.t.getUTCFullYear(), r.t.getUTCMonth(), r.t.getUTCDate());
    const d = days.get(key) || { day: new Date(key), f: -1, o: -1, nowcast: false };
    d.f = Math.max(d.f, f);
    d.o = Math.max(d.o, r.obs);
    d.nowcast ||= r.nowcast;
    days.set(key, d);
  }
  return [...days.values()];
}

function classify(days, thirds) {
  const out = { fa: [], hit: [], miss: [], quiet: 0 };
  for (const d of days) {
    const f = d.f >= thirds, o = d.o >= thirds;
    if (f && o) out.hit.push(d);
    else if (f) out.fa.push(d);
    else if (o) out.miss.push(d);
    else out.quiet += 1;
  }
  return out;
}

export function setupEvents(data, { whenVisible, onResize, makeTooltip, reduceMotion }) {
  const el = document.getElementById("events-chart");
  if (!el || !data.rows?.length) return;
  const state = { thr: "storm", lead: 1 };
  const cache = new Map();
  const get = () => {
    const k = `${state.thr}-${state.lead}`;
    if (!cache.has(k)) cache.set(k, classify(dailyMax(data.rows, state.lead), THRESH[state.thr].thirds));
    return cache.get(k);
  };
  let shown = false;
  const draw = (animate) => {
    shown = true;
    const c = get();
    render(el, c, state, animate, makeTooltip);
    renderFacts(document.getElementById("events-facts"), c, state);
  };
  renderDetails(document.getElementById("events-details"), data);
  renderFacts(document.getElementById("events-facts"), get(), state);
  whenVisible(el, draw);
  onResize(el, () => shown && draw(false));

  const wire = (groupId, attr, key, parse) => {
    document.querySelectorAll(`#${groupId} button`).forEach((btn) => {
      btn.addEventListener("click", () => {
        state[key] = parse(btn.dataset[attr]);
        document.querySelectorAll(`#${groupId} button`).forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        draw(!reduceMotion.matches);
      });
    });
  };
  wire("events-thr", "thr", "thr", (v) => v);
  wire("events-lead", "lead", "lead", Number);
}

function render(el, c, state, animate, makeTooltip) {
  el.innerHTML = "";
  const width = el.clientWidth || 700;
  const narrow = width < 520;
  const s = narrow ? 8 : 11, gap = 2, cell = s + gap;
  const between = narrow ? 14 : 28;
  const colW = (width - 2 * between) / 3;
  const cols = Math.max(4, Math.floor((colW + gap) / cell));
  const groups = GROUPS.map((g, i) => ({ ...g, days: c[g.key], x0: i * (colW + between) }));
  const maxRows = Math.max(1, ...groups.map((g) => Math.ceil(g.days.length / cols)));
  const headY = 64;               // liczba i nazwa grupy
  const top = headY + (narrow ? 30 : 48);
  const bottomY = top + maxRows * cell + 6;   // klamra „wystąpiły” pod kwadracikami
  const height = bottomY + 34;
  const thr = THRESH[state.thr];

  const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img")
    .attr("aria-label", `Dni z progiem ${thr.name}, prognoza ${LEAD_NAME[state.lead]}: trafione ${c.hit.length}, ` +
      `fałszywe alarmy ${c.fa.length}, przegapione ${c.miss.length}, spokój zgodny z prognozą ${c.quiet}.`);

  // Dwie klamry: nad kwadracikami „zapowiedziane” (fałszywe alarmy + trafione),
  // pod nimi „wystąpiły naprawdę” (trafione + przegapione)
  const bracket = (y, x0, x1, text, color, below) => {
    const b = svg.append("g").attr("class", "ev-bracket");
    const leg = below ? -8 : 8;
    b.append("path").attr("d", `M${x0},${y + leg}V${y}H${x1}V${y + leg}`).attr("fill", "none").attr("stroke", color).attr("stroke-width", 1.5);
    b.append("text").attr("x", (x0 + x1) / 2).attr("y", below ? y + 18 : y - 6).attr("text-anchor", "middle").attr("fill", color).text(text);
  };
  const forecastN = c.fa.length + c.hit.length;
  const happenedN = c.hit.length + c.miss.length;
  bracket(22, groups[0].x0, groups[1].x0 + colW, `zapowiedziane przez NOAA: ${forecastN}`, "#D9B8FF", false);
  bracket(bottomY + 4, groups[1].x0, groups[2].x0 + colW, `wystąpiły naprawdę: ${happenedN}`, "#E8EDF6", true);

  const tip = makeTooltip(el);
  groups.forEach((g, gi) => {
    const head = svg.append("g").attr("transform", `translate(${g.x0},${headY})`);
    head.append("text").attr("class", "ev-num").attr("fill", g.color).text(g.days.length);
    head.append("text").attr("class", "ev-title").attr("y", narrow ? 18 : 20).text(g.title);
    if (!narrow) head.append("text").attr("class", "ev-hint").attr("y", 36).text(g.hint);

    const cellsG = svg.append("g");
    const rects = cellsG.selectAll("rect").data(g.days).join("rect")
      .attr("x", (d, i) => g.x0 + (i % cols) * cell)
      .attr("y", (d, i) => top + Math.floor(i / cols) * cell)
      .attr("width", s).attr("height", s).attr("rx", 2)
      .attr("fill", g.color)
      .attr("fill-opacity", (d) => (d.nowcast ? 0.45 : 1))
      .attr("stroke", (d) => (d.nowcast ? g.color : "none"));
    rects.on("pointerenter", (ev, d) => {
      const [px, py] = d3.pointer(ev, el);
      tip.show(`<strong>${fmtDay(d.day)}</strong> – ${g.one}<br>
        Najwyższy Kp w prognozie ${LEAD_NAME[state.lead]}: <strong>${nf2.format(d.f / 3)}</strong><br>
        Najwyższy Kp zmierzony: <strong>${nf2.format(d.o / 3)}</strong>${d.nowcast ? ' <span class="muted">(wstępny)</span>' : ""}`, px, py);
      d3.select(ev.currentTarget).attr("stroke", "#FFFFFF").attr("stroke-width", 1.5);
    }).on("pointerleave", (ev, d) => {
      tip.hide();
      d3.select(ev.currentTarget).attr("stroke", d.nowcast ? g.color : "none").attr("stroke-width", 1);
    });
    if (animate) {
      rects.attr("opacity", 0).transition().delay((d, i) => gi * 150 + Math.min(i, 160) * 6).duration(250).attr("opacity", 1);
    }
  });
}

function renderFacts(el, c, state) {
  if (!el) return;
  const thr = THRESH[state.thr];
  const forecastN = c.fa.length + c.hit.length;
  const happenedN = c.hit.length + c.miss.length;
  const of10 = (a, b) => (b ? Math.round((10 * a) / b) : null);
  const ok = of10(c.hit.length, forecastN);
  const caught = of10(c.hit.length, happenedN);
  const word = thr.name === "burza" ? "burzy" : "dnia z Kp ≥ 6-";
  el.innerHTML = `
    <div class="stat ok"><div class="value">${ok == null ? "–" : `${ok} z 10`}</div>
      <div class="label">zapowiedzi ${word} ${LEAD_NAME[state.lead]} się sprawdziło (${pct(forecastN ? c.hit.length / forecastN : null)})</div></div>
    <div class="stat"><div class="value">${caught == null ? "–" : `${caught} z 10`}</div>
      <div class="label">${thr.many} prognoza ${LEAD_NAME[state.lead]} zapowiedziała (${pct(happenedN ? c.hit.length / happenedN : null)})</div></div>
    <div class="stat small"><div class="value">${c.quiet}</div>
      <div class="label">dni spokoju zgodnego z prognozą – nie rysujemy ich, żeby nie zasłoniły reszty</div></div>`;
}

function renderDetails(el, data) {
  if (!el) return;
  const rows = [];
  for (const [key, t] of Object.entries(THRESH)) {
    for (const l of [1, 2, 3]) {
      const e = data.metrics[String(l)].events_daily[key];
      rows.push(`<tr><td>${t.label}</td><td>${LEAD_NAME[l]}</td><td>${e.hits}</td><td>${e.false_alarms}</td>
        <td>${e.misses}</td><td>${e.correct_quiet}</td><td>${pct(e.pod)}</td><td>${pct(e.far)}</td></tr>`);
    }
  }
  el.innerHTML = `
    <p><strong>Jak liczymy:</strong> dla każdego dnia bierzemy najwyższy Kp z prognozy i najwyższy Kp zmierzony –
      tylko z 3-godzinnych przedziałów, które zaczynają się po wydaniu prognozy (wydanie z 00:30 UT, więc dla
      prognozy „na dziś” bez przedziału 00–03 UT). Dzień „z burzą” to dzień, w którym Kp sięgnął co najmniej 5- (4,67).
      Próg 6- (5,67) to nasze przybliżenie progu, od którego zorza bywa widoczna w Polsce – Kp jest wskaźnikiem
      globalnym i nie mówi, czy nad Polską było pogodnie ani czy zorzę ktoś widział.</p>
    <p>Bladsze kwadraciki to dni z pomiarami wstępnymi (GFZ może je jeszcze poprawić).
      POD – jaką część prawdziwych zdarzeń prognoza zapowiedziała; FAR – jaka część zapowiedzi się nie sprawdziła.</p>
    <p><strong>Źródła:</strong> ${data.sources.forecast}; ${data.sources.observed}.</p>
    <div class="table-wrap"><table>
      <caption>Tablica zdarzeń (liczba dni)</caption>
      <thead><tr><th scope="col">Próg</th><th scope="col">Prognoza</th><th scope="col">Trafione</th><th scope="col">Fałszywe alarmy</th>
        <th scope="col">Przegapione</th><th scope="col">Spokój zgodny</th><th scope="col">POD</th><th scope="col">FAR</th></tr></thead>
      <tbody>${rows.join("")}</tbody></table></div>`;
}

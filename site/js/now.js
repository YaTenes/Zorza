// Sekcja „Teraz”: ostatni zmierzony Kp, ostatnie 24 godziny i stylizowany glob z owalem zorzy.
//
// Owal zorzy to NASZE PRZYBLIŻENIE, a nie pomiar ani prognoza:
// - środek owalu to biegun geomagnetyczny (model dipolowy, ok. 2025 r.),
// - równikowy brzeg owalu liczymy prostym, popularnym wzorem: 66,5° − 2,05° × Kp
//   (szerokość geomagnetyczna), np. Kp 0 → ok. 66°, Kp 5 → ok. 56°, Kp 9 → ok. 48°,
// - prawdziwy owal nie jest okręgiem (po stronie dziennej leży bliżej bieguna) i zmienia się z minuty na minutę.

import { createGlobe3D } from "./globe3d.js";

const d3 = window.d3;

export const GEOMAG_POLE = [-72.7, 80.8];           // [długość, szerokość] – biegun geomagnetyczny północny
export const ovalEdge = (kp) => 66.5 - 2.05 * kp;   // równikowy brzeg owalu (szerokość geomagnetyczna)
const ovalWidth = (kp) => 7 + 0.6 * kp;              // grubość pierścienia – tylko dla wyglądu
const POLAND = { name: "Polska", lon: 19.4, lat: 52.0 };
const AURORA_PL = 17;                                // próg Kp ≥ 6- w „trzecich częściach”
const STORM = 14;                                    // Kp ≥ 5- (G1)

const nf0 = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Zapis Kp jak w tabelach GFZ: 3 → „3”, 3,33 → „3+”, 3,67 → „4-”
export function kpSymbol(k3) {
  const n = Math.floor(k3 / 3);
  const r = k3 % 3;
  return r === 0 ? `${n}` : r === 1 ? `${n}+` : `${n + 1}-`;
}
const kpBoth = (k3) => `${kpSymbol(k3)} (${nf2.format(k3 / 3)})`;

function level(k3) {
  if (k3 >= 26) return { text: "burza ekstremalna (G5)", cls: "storm" };
  if (k3 >= 23) return { text: "burza bardzo silna (G4)", cls: "storm" };
  if (k3 >= 20) return { text: "burza silna (G3)", cls: "storm" };
  if (k3 >= 17) return { text: "burza umiarkowana (G2)", cls: "storm" };
  if (k3 >= 14) return { text: "słaba burza (G1)", cls: "storm" };
  if (k3 >= 11) return { text: "pole niespokojne", cls: "unsettled" };
  return { text: "spokojnie", cls: "quiet" };
}

function hoursAgo(endMs) {
  const h = Math.max(0, Math.round((Date.now() - endMs) / 3600000));
  if (h < 1) return "przed chwilą";
  if (h === 1) return "godzinę temu";
  const d = h % 10, dd = h % 100;
  const word = d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14) ? "godziny" : "godzin";
  return `${h} ${word} temu`;
}

// ---------- Glob ----------
function ring(latFrom, latTo) {
  const circle = (lat) => d3.geoCircle().center(GEOMAG_POLE).radius(90 - Math.min(lat, 89.5)).precision(2)().coordinates[0];
  return { type: "Polygon", coordinates: [circle(latFrom), circle(latTo).slice().reverse()] };
}

function buildGlobe(container, land) {
  container.innerHTML = "";
  const size = Math.max(240, Math.min(container.clientWidth || 360, 460));
  const pad = 14;
  const projection = d3.geoOrthographic()
    .rotate([-5, -60])
    .fitExtent([[pad, pad], [size - pad, size - pad]], { type: "Sphere" })
    .precision(0.3);
  const path = d3.geoPath(projection);
  const [cx, cy] = projection.translate();
  const r = projection.scale();
  const uid = Math.random().toString(36).slice(2, 7);

  const svg = d3.select(container).append("svg")
    .attr("viewBox", `0 0 ${size} ${size}`)
    .attr("width", size).attr("height", size)
    .attr("role", "img")
    .attr("aria-labelledby", `globe-desc-${uid}`);
  svg.append("desc").attr("id", `globe-desc-${uid}`)
    .text("Stylizowany glob z półkulą północną i pierścieniem owalu zorzy wokół bieguna geomagnetycznego. Zaznaczona Polska. To przybliżenie, nie pomiar.");

  const defs = svg.append("defs");
  const ocean = defs.append("radialGradient").attr("id", `ocean-${uid}`).attr("cx", "40%").attr("cy", "35%").attr("r", "70%");
  ocean.append("stop").attr("offset", "0%").attr("stop-color", "#13274A");
  ocean.append("stop").attr("offset", "100%").attr("stop-color", "#081020");
  const halo = defs.append("radialGradient").attr("id", `halo-${uid}`);
  halo.append("stop").attr("offset", "80%").attr("stop-color", "rgba(120,170,255,0.16)");
  halo.append("stop").attr("offset", "100%").attr("stop-color", "rgba(120,170,255,0)");
  const blur = defs.append("filter").attr("id", `blur-${uid}`).attr("x", "-20%").attr("y", "-20%").attr("width", "140%").attr("height", "140%");
  blur.append("feGaussianBlur").attr("stdDeviation", Math.max(3, size / 70));
  defs.append("clipPath").attr("id", `clip-${uid}`).append("circle").attr("cx", cx).attr("cy", cy).attr("r", r);

  svg.append("circle").attr("cx", cx).attr("cy", cy).attr("r", r * 1.07).attr("fill", `url(#halo-${uid})`);
  svg.append("path").datum({ type: "Sphere" }).attr("d", path).attr("fill", `url(#ocean-${uid})`);
  svg.append("path").datum(d3.geoGraticule10()).attr("d", path).attr("class", "globe-graticule");
  if (land) svg.append("path").datum(land).attr("d", path).attr("class", "globe-land");

  const aurora = svg.append("g").attr("clip-path", `url(#clip-${uid})`).style("mix-blend-mode", "screen");
  const violet = aurora.append("path").attr("class", "oval-violet").attr("filter", `url(#blur-${uid})`);
  const greenGlow = aurora.append("path").attr("class", "oval-green-glow").attr("filter", `url(#blur-${uid})`);
  const green = aurora.append("path").attr("class", "oval-green");

  svg.append("path").datum({ type: "Sphere" }).attr("d", path).attr("class", "globe-edge");

  const [px, py] = projection([POLAND.lon, POLAND.lat]);
  const place = svg.append("g").attr("class", "globe-place").attr("transform", `translate(${px},${py})`);
  place.append("circle").attr("r", 4.5);
  place.append("text").attr("x", 9).attr("y", 4).text(POLAND.name);

  function setKp(kpValue) {
    const edge = ovalEdge(kpValue);
    const w = ovalWidth(kpValue);
    green.attr("d", path(ring(edge, edge + w * 0.55)));
    greenGlow.attr("d", path(ring(edge - 0.8, edge + w * 0.6)));
    violet.attr("d", path(ring(edge + w * 0.4, edge + w)));
  }
  return { setKp };
}

// ---------- Ostatnie 24 godziny ----------
function renderRecent(el, recent, intervalLabel) {
  const fmtH = d3.utcFormat("%H");
  const items = recent.map((r) => {
    const t = new Date(r.t.replace("Z", ":00Z"));
    const cls = r.k >= AURORA_PL ? "aurora" : r.k >= STORM ? "storm" : "";
    const h = Math.max(4, (r.k / 27) * 100);
    return `<li class="${cls}" title="${intervalLabel(t)}: Kp ${kpBoth(r.k)}">
        <span class="bar" style="height:${h}%"></span>
        <span class="v">${kpSymbol(r.k)}</span><span class="h">${fmtH(t)}</span></li>`;
  }).join("");
  const desc = recent.map((r) => `${d3.utcFormat("%H")(new Date(r.t.replace("Z", ":00Z")))}:00 Kp ${kpSymbol(r.k)}`).join(", ");
  el.innerHTML = `<p class="mini-title">Ostatnie 24 godziny (godziny UTC)</p>
    <ul class="recent-bars" role="img" aria-label="Kp w ostatnich 24 godzinach pomiarów: ${desc}">${items}</ul>`;
}

function rangeText(k3) {
  const edge = ovalEdge(k3 / 3);
  const where = k3 >= AURORA_PL
    ? "To co najmniej próg <strong>Kp ≥ 6-</strong>, od którego zorza <strong>bywa</strong> widoczna w Polsce – nisko nad północnym horyzontem, jeśli niebo jest ciemne i bezchmurne."
    : "To poniżej progu <strong>Kp ≥ 6-</strong>, od którego zorza bywa widoczna w Polsce.";
  return `Przy Kp ${kpBoth(k3)} brzeg owalu sięga w naszym przybliżeniu ok. ${nf0.format(edge)}° szerokości geomagnetycznej. ${where}`;
}

function renderDetails(el, recent, intervalLabel) {
  const rows = recent.map((r) => `<tr><td>${intervalLabel(new Date(r.t.replace("Z", ":00Z")))}</td>
      <td>${kpBoth(r.k)}</td><td>${r.s === "definitive" ? "definitywny" : "wstępny"}</td></tr>`).join("");
  el.innerHTML = `
    <div class="table-wrap"><table>
      <caption>Kp zmierzony w ostatnich 24 godzinach pomiarów</caption>
      <thead><tr><th scope="col">Przedział (UT)</th><th scope="col">Kp</th><th scope="col">Pomiar</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p><strong>Źródło pomiarów:</strong> GFZ Helmholtz Centre for Geosciences, indeks Kp (CC BY 4.0). Pomiary „wstępne”
      mogą się jeszcze nieznacznie zmienić, zanim GFZ opublikuje wartości definitywne.</p>
    <p><strong>Owal zorzy to nasze przybliżenie</strong>, a nie pomiar ani prognoza. Rysujemy pierścień wokół bieguna
      geomagnetycznego (ok. 80,8° N, 72,7° W), którego brzeg leży na szerokości geomagnetycznej 66,5° − 2,05° × Kp.
      Prawdziwy owal nie jest okręgiem i zmienia się z minuty na minutę. To, czy zorzę widać nad danym miejscem,
      zależy też od zachmurzenia, ciemności nieba i pory dnia.</p>
    <p><strong>Glob 3D:</strong> zdjęcia NASA Earth Observatory – Blue Marble: Next Generation (grudzień 2004, Reto Stöckli)
      i Earth at Night / Black Marble 2016 (domena publiczna), zmniejszone przez nas. Granicę dnia i nocy liczymy
      z przybliżonego położenia Słońca w środku ostatniego przedziału pomiaru (dokładność kilka stopni).
      <strong>Wersja płaska</strong> (gdy przeglądarka nie obsługuje WebGL): kontury lądów Natural Earth (domena publiczna).</p>`;
}

// ---------- Start sekcji ----------
export async function setupNow(data, { intervalLabel, whenVisible, onResize, reduceMotion }) {
  const recent = data.recent_observed || [];
  const globeEl = document.getElementById("now-globe");
  const kpEl = document.getElementById("now-kp");
  const range = document.getElementById("kp-range");
  const out = document.getElementById("kp-range-out");
  const text = document.getElementById("kp-range-text");
  const reset = document.getElementById("kp-reset");
  if (!globeEl || !recent.length) return;

  const last = recent[recent.length - 1];
  const lastStart = new Date(last.t.replace("Z", ":00Z"));
  const lastEnd = lastStart.getTime() + 3 * 3600 * 1000;
  const lv = level(last.k);
  const max24 = recent.reduce((m, r) => (r.k > m.k ? r : m), recent[0]);

  kpEl.innerHTML = `
    <p class="mini-title">Ostatni zmierzony Kp</p>
    <p class="big"><span class="value">${kpSymbol(last.k)}</span><span class="num">${nf2.format(last.k / 3)}</span></p>
    <p class="level ${lv.cls}">${lv.text}</p>
    <p class="when">${intervalLabel(lastStart)} · pomiar ${last.s === "definitive" ? "definitywny" : "wstępny"} GFZ<br>
      <span class="muted">koniec przedziału: ${hoursAgo(lastEnd)}. Strona aktualizuje się raz dziennie, więc to nie jest Kp z tej chwili.</span></p>
    <p class="max24">Najwyższy Kp w tych 24 godzinach: <strong>${kpBoth(max24.k)}</strong></p>`;
  renderRecent(document.getElementById("now-recent"), recent, intervalLabel);
  renderDetails(document.getElementById("now-details"), recent, intervalLabel);

  let land = null;
  try {
    const res = await fetch("data/land-110m.json");
    if (res.ok) land = await res.json();
  } catch { /* bez konturów lądów glob nadal działa */ }

  let current = last.k;           // wartość w „trzecich częściach”
  let globe = buildGlobe(globeEl, land);

  const show = (k3) => {
    current = k3;
    range.value = String(k3);
    out.textContent = kpBoth(k3);
    range.setAttribute("aria-valuetext", `Kp ${kpBoth(k3)}`);
    text.innerHTML = rangeText(k3);
    reset.hidden = k3 === last.k;
    globe.setKp(k3 / 3);
  };

  globe.setKp(0);
  show(last.k);
  globe.setKp(0);
  let is3d = false;
  whenVisible(globeEl, async (animate) => {
    // Próba zamiany płaskiego globu na 3D (zdjęcia NASA wczytujemy dopiero teraz).
    const g3 = await createGlobe3D(globeEl, {
      pole: GEOMAG_POLE, ovalEdge, ovalWidth, place: POLAND,
      sunTime: new Date(lastStart.getTime() + 1.5 * 3600 * 1000),   // środek ostatniego przedziału pomiaru
      reduceMotion: !animate,
      description: "Glob Ziemi ze zdjęć NASA: strona dzienna i nocna w chwili ostatniego pomiaru Kp oraz świecący pierścień owalu zorzy wokół bieguna geomagnetycznego. Zaznaczona Polska. Owal to przybliżenie, nie pomiar.",
    });
    if (g3) {
      globe = g3;
      is3d = true;
      document.getElementById("now-globe-note").hidden = false;
    }
    if (!animate) { globe.setKp(current / 3); if (is3d) globe.skipIntro(); return; }
    const target = current / 3;
    d3.select(globeEl).transition().duration(2200).ease(d3.easeCubicOut)
      .tween("kp", () => (t) => { globe.setKp(target * t); if (is3d) globe.intro(t); });
  });

  range.addEventListener("input", () => {
    d3.select(globeEl).interrupt();
    show(Number(range.value));
  });
  reset.addEventListener("click", () => show(last.k));
  onResize(globeEl, () => {
    if (is3d) { globe.resize(); return; }
    globe = buildGlobe(globeEl, land);
    globe.setKp(current / 3);
  });
}

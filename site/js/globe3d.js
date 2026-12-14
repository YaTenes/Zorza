// Glob 3D w sekcji „Teraz” – własny kod WebGL, bez bibliotek.
//
// Jak to działa (w skrócie):
// - Na kwadratowym <canvas> rysujemy jeden prostokąt. Dla każdego piksela karta graficzna
//   sprawdza, czy trafia on w kulę, a jeśli tak – który to punkt Ziemi (długość i szerokość).
// - Kolor bierzemy z dwóch zdjęć NASA: Blue Marble (dzień) i Black Marble (noc, światła miast).
//   Granica dnia i nocy odpowiada położeniu Słońca w chwili ostatniego pomiaru Kp (przybliżenie).
// - Owal zorzy to NASZE PRZYBLIŻENIE (ten sam wzór co w płaskiej wersji): pierścień wokół bieguna
//   geomagnetycznego, którego brzeg leży na szerokości geomagnetycznej 66,5° − 2,05° × Kp.
//   Lekkie „falowanie” owalu to tylko efekt wizualny, nie dane.
// - Glob można obracać myszą, palcem (w poziomie) albo strzałkami na klawiaturze.
//
// Gdy przeglądarka nie obsługuje WebGL albo zdjęcia się nie wczytają, funkcja zwraca null,
// a sekcja zostaje przy płaskim globie z now.js.

const DEG = Math.PI / 180;
const TEXTURES = { day: "img/earth-day.jpg", night: "img/earth-night.jpg" };

// Punkt na kuli jako wektor 3D: x → (0° dł., 0° szer.), y → (90° E), z → biegun północny
const vec = (lon, lat) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Punkt podsłoneczny (gdzie Słońce jest w zenicie) – proste przybliżenie, dokładność ok. 1–2°:
// deklinacja z cosinusa roku, długość z godziny UTC (bez „równania czasu”, czyli do ok. ±4°).
export function subsolarPoint(date) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = (date.getTime() - start) / 86400000;
  const decl = -23.44 * Math.cos((2 * Math.PI / 365.24) * (dayOfYear + 10));
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60;
  let lon = -15 * (hours - 12);
  if (lon < -180) lon += 360;
  return [lon, decl];
}

const VERTEX = `
attribute vec2 aPos;
varying vec2 vPos;
void main() { vPos = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
varying vec2 vPos;
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform mat3 uRot;        // obrót: widok → Ziemia
uniform vec3 uSun;        // kierunek do Słońca (układ Ziemi)
uniform vec3 uPole;       // biegun geomagnetyczny (układ Ziemi)
uniform float uR;         // promień kuli w jednostkach ekranu
uniform float uEdge;      // równikowy brzeg owalu (stopnie, szer. geomagnetyczna)
uniform float uWidth;     // grubość owalu (stopnie)
uniform float uTime;
const float PI = 3.14159265;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float band(float x, float c, float s) { float d = (x - c) / s; return exp(-d * d); }

// Jasność owalu w punkcie e (wektor na kuli). Zielony bliżej równika, fioletowy bliżej bieguna.
vec3 aurora(vec3 e) {
  float mlat = asin(clamp(dot(e, uPole), -1.0, 1.0)) * 180.0 / PI;
  vec3 ax = normalize(cross(uPole, vec3(0.0, 0.0, 1.0)));
  vec3 ay = cross(uPole, ax);
  float mlon = atan(dot(e, ay), dot(e, ax));
  float shimmer = 0.6 + 0.4 * noise(vec2(mlon * 9.0 + uTime * 0.25, uTime * 0.15))
                      * (0.7 + 0.3 * noise(vec2(mlon * 31.0 - uTime * 0.4, 3.0)));
  float green = band(mlat, uEdge + uWidth * 0.28, uWidth * 0.22);
  float violet = band(mlat, uEdge + uWidth * 0.78, uWidth * 0.2);
  return (vec3(0.29, 0.89, 0.63) * green * 1.15 + vec3(0.78, 0.49, 1.0) * violet * 0.75) * shimmer;
}

void main() {
  vec2 p = vPos / uR;
  float rr = dot(p, p);
  if (rr > 1.0) {
    // Poświata atmosfery wokół kuli
    float d = sqrt(rr) - 1.0;
    float glow = exp(-d * 28.0) * 0.55;
    gl_FragColor = vec4(vec3(0.35, 0.55, 1.0) * glow, glow);
    return;
  }
  vec3 v = vec3(p, sqrt(1.0 - rr));       // punkt na kuli w układzie widoku
  vec3 e = normalize(uRot * v);           // ten sam punkt w układzie Ziemi
  float lat = asin(e.z);
  float lon = atan(e.y, e.x);
  vec2 uv = vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI);

  vec3 day = texture2D(uDay, uv).rgb;
  vec3 night = texture2D(uNight, uv).rgb;
  float sunDot = dot(e, uSun);
  float dayAmt = smoothstep(-0.08, 0.12, sunDot);
  vec3 lit = day * (0.18 + 0.82 * clamp(sunDot, 0.0, 1.0)) + day * 0.12;
  vec3 dark = night * vec3(1.15, 1.0, 0.85) + vec3(0.012, 0.02, 0.045);
  vec3 col = mix(dark, lit, dayAmt);

  col += aurora(e);
  // Rozjaśnienie przy krawędzi (atmosfera widziana „pod kątem”)
  float rim = pow(1.0 - v.z, 3.0);
  col += vec3(0.25, 0.45, 1.0) * rim * 0.45;
  // Gładka krawędź kuli
  float edgeAA = smoothstep(1.0, 0.985, sqrt(rr));
  gl_FragColor = vec4(col * edgeAA + vec3(0.35, 0.55, 1.0) * 0.55 * (1.0 - edgeAA), 1.0);
}`;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Nie wczytano ${src}`));
    img.src = src;
  });
}

function compile(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

// Tworzy glob 3D w `container`. Zwraca obiekt sterujący albo null (brak WebGL / błąd zdjęć).
export async function createGlobe3D(container, { pole, ovalEdge, ovalWidth, place, sunTime, reduceMotion, description }) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: true, alpha: true });
  if (!gl) return null;

  let images;
  try {
    images = await Promise.all([loadImage(TEXTURES.day), loadImage(TEXTURES.night)]);
  } catch {
    return null;
  }

  let program;
  try {
    program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (err) {
    console.warn("Glob 3D niedostępny:", err);
    return null;
  }
  gl.useProgram(program);

  // Jeden prostokąt na cały canvas
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  images.forEach((img, i) => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  });
  const u = (name) => gl.getUniformLocation(program, name);
  gl.uniform1i(u("uDay"), 0);
  gl.uniform1i(u("uNight"), 1);
  gl.uniform3fv(u("uPole"), vec(pole[0], pole[1]));
  const [sunLon, sunLat] = subsolarPoint(sunTime);
  gl.uniform3fv(u("uSun"), vec(sunLon, sunLat));
  const R = 0.9;   // promień kuli (reszta to miejsce na poświatę)
  gl.uniform1f(u("uR"), R);

  // ---------- Elementy strony ----------
  container.innerHTML = "";
  container.classList.add("globe3d");
  const stage = document.createElement("div");      // „scena” o rozmiarze globu – znacznik liczymy względem niej
  stage.className = "globe-stage";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", description);
  canvas.tabIndex = 0;
  stage.appendChild(canvas);
  const marker = document.createElement("div");
  marker.className = "globe-marker";
  marker.setAttribute("aria-hidden", "true");
  marker.innerHTML = `<span class="dot"></span><span class="label">${place.name}</span>`;
  stage.appendChild(marker);
  container.appendChild(stage);
  const hint = document.createElement("p");
  hint.className = "globe-hint";
  hint.textContent = "Przeciągnij albo użyj strzałek, żeby obrócić Ziemię";
  container.appendChild(hint);

  // ---------- Stan ----------
  let view = { lon: place.lon - 70, lat: 58 };   // start: obrócone na zachód, potem obrót do Polski
  let kp = 0;
  let time = 0;
  let size = 0;
  let visible = false;
  let raf = 0;
  const animateAurora = !reduceMotion;

  function rotationMatrix() {
    const c = vec(view.lon, view.lat);
    const east = [-Math.sin(view.lon * DEG), Math.cos(view.lon * DEG), 0];
    const north = [-Math.sin(view.lat * DEG) * Math.cos(view.lon * DEG), -Math.sin(view.lat * DEG) * Math.sin(view.lon * DEG), Math.cos(view.lat * DEG)];
    return { c, east, north };
  }

  function resize() {
    const css = Math.max(240, Math.min(container.clientWidth || 360, 460));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    size = css;
    stage.style.width = stage.style.height = `${css}px`;
    canvas.style.width = canvas.style.height = `${css}px`;
    canvas.width = canvas.height = Math.round(css * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function draw() {
    const { c, east, north } = rotationMatrix();
    gl.uniformMatrix3fv(u("uRot"), false, new Float32Array([...east, ...north, ...c]));
    gl.uniform1f(u("uEdge"), ovalEdge(kp));
    gl.uniform1f(u("uWidth"), ovalWidth(kp));
    gl.uniform1f(u("uTime"), time);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Znacznik Polski – ta sama geometria co w shaderze, ale w JavaScripcie
    const e = vec(place.lon, place.lat);
    const x = dot(e, east), y = dot(e, north), z = dot(e, c);
    const half = size / 2;
    marker.style.transform = `translate(${half + x * R * half}px, ${half - y * R * half}px)`;
    marker.style.opacity = z > 0.08 ? "1" : "0";
  }

  function loop(t) {
    time = t / 1000;
    draw();
    raf = visible && animateAurora ? requestAnimationFrame(loop) : 0;
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const redraw = () => { if (!raf) draw(); };

  // Animacja (falowanie owalu) działa tylko, gdy glob jest na ekranie
  const io = new IntersectionObserver((entries) => {
    visible = entries.some((en) => en.isIntersecting);
    if (visible && animateAurora) kick();
  });
  io.observe(canvas);

  // ---------- Obracanie ----------
  let drag = null;
  canvas.addEventListener("pointerdown", (ev) => {
    drag = { x: ev.clientX, y: ev.clientY, lon: view.lon, lat: view.lat, touch: ev.pointerType === "touch" };
    canvas.setPointerCapture(ev.pointerId);
    hint.classList.add("used");
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const k = 180 / (size * R);
    view.lon = drag.lon - (ev.clientX - drag.x) * k;
    // Na telefonie ruch w pionie przewija stronę, więc tam obracamy tylko w poziomie
    if (!drag.touch) view.lat = Math.max(-30, Math.min(88, drag.lat + (ev.clientY - drag.y) * k));
    redraw();
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("keydown", (ev) => {
    const step = 10;
    const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (!keys[ev.key]) return;
    ev.preventDefault();
    view.lon += keys[ev.key][0];
    view.lat = Math.max(-30, Math.min(88, view.lat + keys[ev.key][1]));
    redraw();
  });

  resize();
  draw();

  return {
    setKp(value) { kp = value; redraw(); },
    // Obrót od zachodu do Polski przy pierwszym pokazaniu (t od 0 do 1)
    intro(t) { view.lon = place.lon - 70 * (1 - t); redraw(); },
    skipIntro() { view.lon = place.lon; redraw(); },
    resize() { resize(); draw(); },
  };
}

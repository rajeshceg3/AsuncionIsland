import {createSoundscape} from './soundscape.js';
import {SOUND_PLACES} from './sound-places.js';
import * as THREE from "three";
import { createShoreWorld, shoreAt, STATIONS } from "./shore.js";

/* ---------- tiny spring tween ---------- */
const springs = [];
function spring(obj, key, to, { stiffness = 60, damping = 11 } = {}) {
  let s = springs.find((e) => e.obj === obj && e.key === key);
  if (!s) { s = { obj, key, v: 0 }; springs.push(s); }
  s.to = to; s.stiffness = stiffness; s.damping = damping;
}
function stepSprings(dt) {
  for (let i = springs.length - 1; i >= 0; i--) {
    const s = springs[i];
    const x = s.obj[s.key];
    const F = -s.stiffness * (x - s.to) - s.damping * s.v;
    s.v += F * dt;
    s.obj[s.key] = x + s.v * dt;
    if (Math.abs(s.v) < 0.0004 && Math.abs(s.obj[s.key] - s.to) < 0.0004) {
      s.obj[s.key] = s.to; springs.splice(i, 1);
    }
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
const lerpColor = (c, target, t) => { c.r = lerp(c.r, target.r, t); c.g = lerp(c.g, target.g, t); c.b = lerp(c.b, target.b, t); };

/* ---------- renderer ---------- */
const canvas = document.getElementById("island");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
camera.position.set(0, 0, 10);
scene.fog = new THREE.FogExp2(0xf6d3a3, 0.014);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  applyCameraMode();
}
function applyCameraMode() {
  if (worldMode) {
    camera.fov = camera.aspect < 0.75 ? 75 : 62;
    camera.far = 1800;
  } else {
    camera.fov = 55; camera.far = 200;
    camera.position.z = camera.aspect < 0.75 ? 13.5 : 10;
  }
  camera.updateProjectionMatrix();
}
let worldMode = false;
addEventListener("resize", resize); resize();

/* ---------- sky ---------- */
const skyMat = new THREE.ShaderMaterial({
  depthWrite: false,
  uniforms: { top: { value: new THREE.Color("#ffedd2") }, bottom: { value: new THREE.Color("#f6d3a3") }, uWorld: { value: 0 }, uHorizon: { value: 0.5 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }",
  fragmentShader: "uniform vec3 top; uniform vec3 bottom; uniform float uWorld; uniform float uHorizon; varying vec2 vUv; void main(){ float flat_ = smoothstep(0.15, 0.85, vUv.y); float world_ = smoothstep(0.0, 0.62, vUv.y - uHorizon); gl_FragColor = vec4(mix(bottom, top, mix(flat_, world_, uWorld)), 1.0); gl_FragColor = mix(gl_FragColor, linearToOutputTexel(gl_FragColor), uWorld); }",
});
const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10;
scene.add(sky);

/* ---------- helpers ---------- */
function ridgeShape(width, base, amp, freq, phase) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, -30);
  for (let x = -width / 2; x <= width / 2; x += 2) {
    s.lineTo(x, base + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 2.3 + phase * 1.7) * amp * 0.4);
  }
  s.lineTo(width / 2, -30);
  s.closePath();
  return s;
}
function layer(shape, color, z, opacity = 1) {
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity }));
  m.position.z = z;
  scene.add(m);
  return m;
}

/* ridges: far jungle wall, mid slope, near ground */
const ridgeFar = layer(ridgeShape(240, 0.4, 2.6, 0.045, 1.3), "#9a8874", -42);
const ridgeMid = layer(ridgeShape(230, -1.8, 2.0, 0.06, 3.7), "#7a6a56", -26);
const ridgeNear = layer(ridgeShape(220, -4.2, 1.5, 0.075, 5.2), "#5f5346", -15);

/* black sand foreground (shore) */
const sand = layer(ridgeShape(240, -5.6, 0.7, 0.05, 2.1), "#221e1b", -10, 0);

/* ocean band (shore) */
const waterGeo = new THREE.PlaneGeometry(240, 20, 1, 1);
const waterMat = new THREE.MeshBasicMaterial({ color: "#2f6f74", transparent: true, opacity: 0 });
const water = new THREE.Mesh(waterGeo, waterMat);
water.position.set(0, -3.2, -13);
scene.add(water);

/* foam lines (shore) */
const foamMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0 });
const foamMat2 = foamMat.clone();
const foamMat3 = foamMat.clone();
const foam1 = layer(ridgeShape(240, -1.4, 0.5, 0.5, 0.4), "#ffffff", -12.5, 0); foam1.material = foamMat;
const foam2 = layer(ridgeShape(240, -2.9, 0.4, 0.42, 2.2), "#ffffff", -12.4, 0); foam2.material = foamMat2;
const foam3 = layer(ridgeShape(240, -4.4, 0.35, 0.36, 4.4), "#ffffff", -12.3, 0); foam3.material = foamMat3;

/* ripples (tap the water) */
const ripples = [];
function ripple(x, y) {
  const g = new THREE.RingGeometry(0.42, 0.5, 48);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  m.position.set(x, y, -12.2); m.scale.y = 0.3;
  scene.add(m);
  ripples.push({ m, t: 0 });
}
/* a ring on the sea itself, flat on the water */
function rippleSea(x, z) {
  const g = new THREE.RingGeometry(0.42, 0.5, 48);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.09, z);
  scene.add(m);
  ripples.push({ m, t: 0, sea: true });
}

/* ---------- the volcano ---------- */
function volcanoShape() {
  const s = new THREE.Shape();
  s.moveTo(-46, -30);
  s.lineTo(-46, -7.5);
  s.quadraticCurveTo(-22, -6.2, -8.5, 2.2);
  s.quadraticCurveTo(-4.4, 5.6, -2.6, 8.6);   /* left shoulder */
  s.lineTo(-1.5, 8.0);                          /* crater rim */
  s.lineTo(0, 8.35);
  s.lineTo(1.5, 8.0);
  s.lineTo(2.6, 8.6);                           /* right rim */
  s.quadraticCurveTo(4.4, 5.6, 8.5, 2.2);
  s.quadraticCurveTo(22, -6.2, 46, -7.5);
  s.lineTo(46, -30);
  s.closePath();
  return s;
}
const volcanoMat = new THREE.MeshBasicMaterial({ color: "#453b33", transparent: true, opacity: 1 });
const volcano = new THREE.Mesh(new THREE.ShapeGeometry(volcanoShape(), 32), volcanoMat);
volcano.position.set(0, 0, -44);
scene.add(volcano);

/* crater glow */
const glowMat = new THREE.MeshBasicMaterial({ color: "#ff7a2e", transparent: true, opacity: 0 });
const glow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), glowMat);
glow.position.set(0, 8.1, -43.8);
scene.add(glow);

/* steam plume */
const plume = [];
const plumeMat = () => new THREE.MeshBasicMaterial({ color: "#fff4e2", transparent: true, opacity: 0 });
for (let i = 0; i < 9; i++) {
  const p = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16), plumeMat());
  scene.add(p);
  plume.push({ m: p, phase: i / 9, drift: 0.9 + Math.random() * 0.5 });
}

/* ---------- jungle canopy blobs ---------- */
const jungleMat = new THREE.MeshBasicMaterial({ color: "#3c6b40", transparent: true, opacity: 0 });
const jungle = new THREE.Group();
{
  let x = -24;
  while (x < 26) {
    const r = 1.4 + Math.random() * 2.2;
    const b = new THREE.Mesh(new THREE.CircleGeometry(r, 12), jungleMat);
    b.position.set(x, -3.4 + Math.random() * 1.6, -20);
    b.scale.y = 0.75;
    jungle.add(b);
    x += r * (0.9 + Math.random() * 0.7);
  }
}
scene.add(jungle);

/* ---------- birds ---------- */
function gullShape() {
  const s = new THREE.Shape();
  s.moveTo(-1, 0);
  s.quadraticCurveTo(-0.45, 0.5, 0, 0.06);
  s.quadraticCurveTo(0.45, 0.5, 1, 0);
  s.quadraticCurveTo(0.45, 0.3, 0, -0.1);
  s.quadraticCurveTo(-0.45, 0.3, -1, 0);
  s.closePath();
  return new THREE.ShapeGeometry(s, 8);
}
const gull = gullShape();
const birdMat = new THREE.MeshBasicMaterial({ color: "#20242e", transparent: true, opacity: 0.25, side: THREE.DoubleSide });
const birds = [];
for (let i = 0; i < 14; i++) {
  const b = new THREE.Mesh(gull, birdMat);
  scene.add(b);
  birds.push({
    m: b,
    cx: -20 + Math.random() * 40, cy: 4 + Math.random() * 8,
    r: 3 + Math.random() * 6, speed: 0.25 + Math.random() * 0.3,
    phase: Math.random() * 6.28, flap: 2.2 + Math.random() * 2,
  });
}

/* ---------- stars ---------- */
const starGeo = new THREE.BufferGeometry();
{
  const pts = [];
  for (let i = 0; i < 300; i++) pts.push((Math.random() - 0.5) * 170, Math.random() * 50 - 4, -50 + Math.random() * 18);
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
}
const starMat = new THREE.PointsMaterial({ color: "#fff7e6", size: 0.16, transparent: true, opacity: 0, sizeAttenuation: true });
scene.add(new THREE.Points(starGeo, starMat));

/* ---------- drifting motes (ash, spores, spray) ---------- */
const moteGeo = new THREE.BufferGeometry();
{
  const pts = [];
  for (let i = 0; i < 130; i++) pts.push((Math.random() - 0.5) * 90, (Math.random() - 0.5) * 26, -30 + Math.random() * 24);
  moteGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
}
const moteMat = new THREE.PointsMaterial({ color: "#fff2dc", size: 0.22, transparent: true, opacity: 0.35, sizeAttenuation: true });
const motes = new THREE.Points(moteGeo, moteMat);
scene.add(motes);

/* ---------- the island: every chapter is a real place around the viewer ---------- */
const WORLD_FOG = 0.0023;
const flatObjs = scene.children.filter((c) => c !== sky);
const shore = createShoreWorld(THREE, {
  birdGeometry: gull, birdMaterial: birdMat,
  plumeMaterial: () => new THREE.MeshBasicMaterial({ color: "#fff4e2", transparent: true, opacity: 0, depthWrite: false }),
});
scene.add(shore.group);
const mistMat = new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false,
  uniforms: { color: { value: new THREE.Color("#cfe7e4") }, o: { value: 0 } },
  vertexShader: "void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader: "uniform vec3 color; uniform float o; void main(){ gl_FragColor = vec4(color, o); }",
});
const mist = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mistMat);
mist.frustumCulled = false; mist.renderOrder = 100;
scene.add(mist);
let mistTarget = 0;
/* view state for look-around: unbounded azimuth, shallow pitch */
const look = { yaw: 0, pitch: 0.02, vel: 0 };
const PITCH_UP = 0.32, PITCH_DOWN = -0.26;   // Windermere allows a longer look up than down; the caption must stay over ground
function applyStation(i) {
  const s = STATIONS[i];
  camera.position.set(s.x, shore.heightAt(s.x, s.z) + 1.7, s.z);
  look.yaw = s.yaw; look.pitch = s.pitch; look.vel = 0;
}
function applyMode(on) {
  worldMode = on;
  flatObjs.forEach((o) => { o.visible = !on; });
  shore.group.visible = on;
  skyMat.uniforms.uWorld.value = on ? 1 : 0;
  camera.rotation.order = on ? "YXZ" : "XYZ";
  camera.rotation.set(0, 0, 0);
  if (on) {
    applyStation(chapter);
  } else {
    camera.position.set(0, 0, 0);
  }
  resize();
}

/* ---------- chapters ---------- */
const CHAPTERS = [
  { skyTop: "#ffedd2", skyBot: "#f6d3a3", fog: ["#f6d3a3", 0.014], far: "#9a8874", mid: "#7a6a56", near: "#5f5346",
    volcano: 1, volcanoC: "#453b33", plume: 0.85, glow: 0.5, jungle: 0, sand: 0, water: 0, foam: 0,
    birds: 0.25, stars: 0, motes: ["#fff2dc", 0.3], night: false, tint: "#ffd2a8", sun: 0.9,
    caption: "Sulphur on the wind. The ground still warm.", whisper: "No roads, no voices. Only the mountain, breathing." },
  { skyTop: "#eef7ea", skyBot: "#d4ead9", fog: ["#d4ead9", 0.03], far: "#8ab48a", mid: "#5d8f5f", near: "#3c6b40",
    volcano: 0, volcanoC: "#4c5f4a", plume: 0, glow: 0, jungle: 0.9, sand: 0, water: 0, foam: 0,
    birds: 0.3, stars: 0, motes: ["#f4ffef", 0.5], night: false, tint: "#eef3e2", sun: 0.7,
    caption: "The jungle keeps what the rain gives.", whisper: "Green on green on green." },
  { skyTop: "#fdf6e8", skyBot: "#cfe7e4", fog: ["#cfe7e4", 0.01], far: "#b9cdc6", mid: "#7d9a90", near: "#4c6660",
    volcano: 0.16, volcanoC: "#5e6a66", plume: 0.25, glow: 0, jungle: 0, sand: 1, water: 0.95, foam: 0.55,
    birds: 0.45, stars: 0, motes: ["#ffffff", 0.22], night: true, brightSky: true, tint: "#ffffff", sun: 0.85,
    caption: "Black sand. White water. No footprints.", whisper: "Every black grain was once mountain." },
  { skyTop: "#0a0f24", skyBot: "#1b2340", fog: ["#1b2340", 0.028], far: "#232c4e", mid: "#1d2542", near: "#161c33",
    volcano: 0.4, volcanoC: "#20263f", plume: 0.2, glow: 0.75, jungle: 0, sand: 0, water: 0.35, foam: 0.18,
    birds: 1, stars: 1, motes: ["#d8d2c0", 0.4], night: true, tint: "#39456e", sun: 0,
    caption: "Ten thousand wings own the night.", whisper: "No keeper for three hundred years." },
];
let chapter = 0;
const ambience=createSoundscape(SOUND_PLACES);window.islandSound=ambience;
const soundButton=document.getElementById('sound');soundButton.onclick=()=>{const on=ambience.toggle(chapter);soundButton.textContent=on?'Sound off':'Sound on';soundButton.setAttribute('aria-pressed',String(on));soundButton.setAttribute('aria-label',on?'Turn environmental sound off':'Turn environmental sound on');wakeChrome()};
const target = {
  skyTop: new THREE.Color(CHAPTERS[0].skyTop), skyBot: new THREE.Color(CHAPTERS[0].skyBot),
  fog: new THREE.Color(CHAPTERS[0].fog[0]), far: new THREE.Color(CHAPTERS[0].far),
  mid: new THREE.Color(CHAPTERS[0].mid), near: new THREE.Color(CHAPTERS[0].near),
  volcanoC: new THREE.Color(CHAPTERS[0].volcanoC), motes: new THREE.Color(CHAPTERS[0].motes[0]),
  fogN: CHAPTERS[0].fog[1], volcano: 1, plume: 0.85, glow: 0.5, jungle: 0, sand: 0,
  water: 0, foam: 0, birds: 0.25, stars: 0, motesO: 0.3,
  tint: new THREE.Color(CHAPTERS[0].tint), sunO: CHAPTERS[0].sun,
};

/* ---------- chrome ---------- */
const veil = document.getElementById("veil");
const caption = document.getElementById("caption");
const whisper = document.getElementById("whisper");
const dots = [...document.querySelectorAll(".dot")];
let idleTimer, whisperTimer, shoreCueTimer, shoreCueFirst;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const GREET = 2600;
const chromeUI = [document.getElementById("masthead"), document.getElementById("dock")];
const pinBtn = document.getElementById("pin-chrome");
const hintBtn = document.getElementById("chrome-hint");
let chromePinned = false, chromeZone = false, switching = false, engaged = false;   // controls stay up until the first interaction
try { chromePinned = localStorage.getItem("asuncion-chrome-pin") === "1"; } catch (_) {}
const chromeHeld = () => chromeZone || chromeUI.some((el) => el.matches(":focus-within") || el.matches(":hover"));
function blurInChrome() { const a = document.activeElement; if (a && chromeUI.some((el) => el.contains(a))) a.blur(); }
function retireChrome() {
  if (chromePinned) return;
  if (chromeHeld()) { idleTimer = setTimeout(retireChrome, GREET); return; }
  document.body.classList.remove("chrome-on"); blurInChrome();
}
function wakeChrome() {
  clearTimeout(idleTimer);
  document.body.classList.add("chrome-on");
  if (!chromePinned && engaged) idleTimer = setTimeout(retireChrome, GREET);
}
/* any tap, key or wheel engages the idle-retire; the wake never swallows the tap */
const engage = () => { engaged = true; wakeChrome(); };
addEventListener("pointerdown", engage, true);
addEventListener("wheel", engage, { passive: true });
addEventListener("keydown", (e) => { if (e.key.startsWith("Arrow") || e.key === "Tab") engage(); });
function setChromePin(v) {
  chromePinned = v; pinBtn.setAttribute("aria-pressed", String(v));
  try { localStorage.setItem("asuncion-chrome-pin", v ? "1" : "0"); } catch (_) {}
  if (v) { clearTimeout(idleTimer); document.body.classList.add("chrome-on"); } else wakeChrome();
}
pinBtn.addEventListener("click", () => setChromePin(!chromePinned));
pinBtn.setAttribute("aria-pressed", String(chromePinned));
hintBtn.addEventListener("click", () => { wakeChrome(); pinBtn.focus({ preventScroll: true }); });
addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  chromeZone = e.clientY < 96 || e.clientY > innerHeight - 150;
  if (chromeZone) wakeChrome();
});
document.addEventListener("pointerleave", () => { chromeZone = false; });
/* global Left/Right step the faces (same wrap as Drift on). The dock and the
   focused canvas keep their own arrow handling. */
addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.defaultPrevented) return;
  const t = e.target;
  if (t === canvas || (dock && dock.contains(t))) return;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (document.querySelector('dialog[open], [role="dialog"]:not([hidden]), [aria-modal="true"]')) return;
  setChapter((chapter + (e.key === "ArrowRight" ? 1 : CHAPTERS.length - 1)) % CHAPTERS.length);
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !chromePinned) { chromeZone = false; clearTimeout(idleTimer); document.body.classList.remove("chrome-on"); blurInChrome(); }
  else if (e.key === "Tab") wakeChrome();
});
chromeUI.forEach((el) => el.addEventListener("pointerdown", () => { if (!chromePinned) wakeChrome(); }));
document.body.classList.add("chrome-on");
document.getElementById("next-face").addEventListener("click", () => setChapter((chapter + 1) % CHAPTERS.length));
function setChapter(i) {
  if (i === chapter) return;
  chapter = i; ambience.setPlace(i);
  const c = CHAPTERS[i];
  target.skyTop.set(c.skyTop); target.skyBot.set(c.skyBot); target.fog.set(c.fog[0]);
  target.far.set(c.far); target.mid.set(c.mid); target.near.set(c.near);
  target.volcanoC.set(c.volcanoC); target.motes.set(c.motes[0]);
  target.fogN = c.fog[1]; target.volcano = c.volcano; target.plume = c.plume;
  target.glow = c.glow; target.jungle = c.jungle; target.sand = c.sand;
  target.water = c.water; target.foam = c.foam; target.birds = c.birds;
  target.stars = c.stars; target.motesO = c.motes[1];
  target.tint.set(c.tint); target.sunO = c.sun;
  if (worldMode) switching = true;   // cross to the new station under a wash of mist
  document.body.classList.toggle("night", c.night);
  document.body.classList.toggle("in-shore", chapter === 2);
  document.body.classList.toggle("bright-sky", !!c.brightSky);
  dots.forEach((d, j) => {
    const on = j === i;
    d.classList.toggle("active", on);
    if (on) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current");
  });
  caption.classList.remove("show"); whisper.classList.remove("show");
  clearTimeout(whisperTimer);
  clearTimeout(shoreCueFirst); clearInterval(shoreCueTimer);
  if (!reduceMotion) {
    shoreCueFirst = setTimeout(() => shoreCue(), 2400);
    shoreCueTimer = setInterval(() => shoreCue(), 5200);
  }
  setTimeout(() => { caption.textContent = c.caption; caption.classList.add("show"); }, 1100);
  whisperTimer = setTimeout(() => { whisper.textContent = c.whisper; whisper.classList.add("show"); }, 3200);
  wakeChrome();
}
dots.forEach((d, i) => d.addEventListener("click", () => setChapter(i)));

/* a quiet ring on the water, somewhere in the view the viewer is facing */
function shoreCue() {
  if (!worldMode) return;
  const a = look.yaw + (Math.random() - 0.5) * 0.9, dist = 14 + Math.random() * 34;
  const x = camera.position.x - Math.sin(a) * dist, z = camera.position.z - Math.cos(a) * dist;
  if (z < shoreAt(x) - 2) rippleSea(x, z);
}

/* ---------- dock gestures: swipe to change face, arrows to step ---------- */
const dock = document.getElementById("dock");
let dockDownX = 0, dockDownY = 0, dockSwiping = false, dockGestureId = null, suppressDockClick = false;
dock.addEventListener("pointerdown", (e) => {
  dockDownX = e.clientX; dockDownY = e.clientY; dockSwiping = false; dockGestureId = e.pointerId;
});
dock.addEventListener("pointermove", (e) => {
  if (dockGestureId !== e.pointerId) return;
  const dx = e.clientX - dockDownX, dy = e.clientY - dockDownY;
  if (!dockSwiping && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
    dockSwiping = true;
    try { dock.setPointerCapture(e.pointerId); } catch (_) {}
  }
});
dock.addEventListener("pointerup", (e) => {
  if (dockGestureId !== e.pointerId) return;
  const dx = e.clientX - dockDownX;
  dockGestureId = null;
  if (dockSwiping) {
    suppressDockClick = true;
    if (dx <= -48) setChapter((chapter + 1) % CHAPTERS.length);
    else if (dx >= 48) setChapter((chapter + CHAPTERS.length - 1) % CHAPTERS.length);
  }
  dockSwiping = false;
});
dock.addEventListener("pointercancel", () => { dockGestureId = null; dockSwiping = false; });
dock.addEventListener("click", (e) => {
  if (suppressDockClick) { e.preventDefault(); e.stopPropagation(); suppressDockClick = false; }
}, true);
dock.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  if (document.querySelector('dialog[open], [role="dialog"]:not([hidden]), [aria-modal="true"]')) return;
  if (e.key === "ArrowRight") {
    e.preventDefault();
    setChapter((chapter + 1) % CHAPTERS.length);
    dots[chapter] && dots[chapter].focus();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    setChapter((chapter + CHAPTERS.length - 1) % CHAPTERS.length);
    dots[chapter] && dots[chapter].focus();
  }
});

/* ---------- pointer ---------- */
let px = 0, py = 0, dragging = false, moved = 0, downX = 0, downY = 0;
let dockPointer = null;
let lookPointer = null, lookX = 0, lookY = 0, lookT = 0;
const lookRay = new THREE.Raycaster();
addEventListener("pointerdown", (e) => {
  dragging = true; moved = 0; downX = e.clientX; downY = e.clientY;
  dockPointer = e.target.closest && e.target.closest("#dock") ? e.pointerId : null;
  if (worldMode && dockPointer === null && lookPointer === null) {
    lookPointer = e.pointerId; lookX = e.clientX; lookY = e.clientY; lookT = performance.now(); look.vel = 0;
  }
});
addEventListener("pointermove", (e) => {
  if (dragging) { moved += Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY); }
  if (dockPointer === e.pointerId) return; // dock gestures never move the scene
  px = (e.clientX / innerWidth) * 2 - 1;
  py = (e.clientY / innerHeight) * 2 - 1;
  if (worldMode && lookPointer === e.pointerId) {
    /* the world follows the finger: azimuth is unbounded, pitch stays shallow */
    const vf = camera.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    const gain = camera.aspect < 0.75 ? 1.8 : 1;   // a narrow phone screen covers little of the circle, so a swipe turns further
    const dyaw = (e.clientX - lookX) * (hf / innerWidth) * gain, dpitch = (e.clientY - lookY) * (vf / innerHeight) * gain;
    look.yaw += dyaw;
    look.pitch = Math.max(PITCH_DOWN, Math.min(PITCH_UP, look.pitch + dpitch));
    const now = performance.now(), dtm = Math.max(8, now - lookT) / 1000;
    look.vel = lerp(look.vel, dyaw / dtm, 0.35);
    lookX = e.clientX; lookY = e.clientY; lookT = now;
  }
});
addEventListener("pointercancel", (e) => {
  if (dockPointer === e.pointerId) dockPointer = null;
  if (lookPointer === e.pointerId) { lookPointer = null; look.vel = 0; }
});
addEventListener("pointerup", (e) => {
  dragging = false;
  if (lookPointer === e.pointerId) {
    lookPointer = null;
    if (reduceMotion || performance.now() - lookT > 90) look.vel = 0; // direct control, no glide
    look.vel = Math.max(-2.2, Math.min(2.2, look.vel));
  }
  if (dockPointer === e.pointerId) { dockPointer = null; return; } // dock taps never ripple the shore
  if (moved < 12 && worldMode && e.clientY > innerHeight * 0.3 && e.clientY < innerHeight * 0.86) {
    /* tap the sea: cast through the tap to the water plane */
    lookRay.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1)), camera);
    const dir = lookRay.ray.direction;
    if (dir.y < -0.002) {
      const t = (0.05 - camera.position.y) / dir.y;
      const hx = camera.position.x + dir.x * t, hz = camera.position.z + dir.z * t;
      if (t < 160 && hz < shoreAt(hx) - 1.5) rippleSea(hx, hz);
    }
  } else if (moved < 12 && chapter === 2 && !worldMode && e.clientY > innerHeight * 0.4 && e.clientY < innerHeight * 0.86) {
    const v = new THREE.Vector3((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1), 0.5).unproject(camera);
    const dir = v.sub(camera.position).normalize();
    const t = (-13 - camera.position.z) / dir.z;
    const hit = camera.position.clone().add(dir.multiplyScalar(t));
    ripple(hit.x, hit.y);
  }
});
/* keyboard look-around: the world is focusable; arrows turn the view */
canvas.tabIndex = 0;
canvas.addEventListener("keydown", (e) => {
  if (!worldMode) return;
  const step = 0.16;
  if (e.key === "ArrowLeft") look.yaw += step;
  else if (e.key === "ArrowRight") look.yaw -= step;
  else if (e.key === "ArrowUp") look.pitch = Math.min(PITCH_UP, look.pitch + 0.06);
  else if (e.key === "ArrowDown") look.pitch = Math.max(PITCH_DOWN, look.pitch - 0.06);
  else return;
  e.preventDefault(); look.vel = 0; wakeChrome();
});

/* ---------- loop ---------- */
const clock = new THREE.Clock();
let updMs = 0;
let camX = 0, camY = 0;
function tick() {
  const rawDt = Math.max(0, clock.getDelta());
  const dt = Math.min(rawDt, 0.05);
  const t = clock.elapsedTime;
  const tA = reduceMotion ? 0 : t;

  /* entering the island, and every station change, crosses a wash of mist,
     so the camera never jumps in view */
  const wantWorld = true;
  mistTarget = wantWorld !== worldMode || switching ? 1 : 0;
  mistMat.uniforms.o.value = lerp(mistMat.uniforms.o.value, mistTarget, 1 - Math.exp(-(reduceMotion ? 14 : 7) * Math.min(rawDt, 0.4)));  // wall-clock, so a slow frame rate cannot stretch the wash
  mistMat.uniforms.color.value.copy(scene.fog.color);
  if (mistTarget === 1 && mistMat.uniforms.o.value > 0.97) {
    if (wantWorld !== worldMode) applyMode(wantWorld);
    if (switching) { applyStation(chapter); switching = false; }
  }
  canvas.dataset.mist = mistMat.uniforms.o.value.toFixed(2);

  if (worldMode) {
    if (lookPointer === null && !reduceMotion) {
      look.yaw += look.vel * dt;
      look.vel *= Math.exp(-3.6 * dt);
      if (Math.abs(look.vel) < 0.002) look.vel = 0;
    }
    camera.rotation.set(look.pitch, look.yaw - 0.72, 0);
    const horizon = 0.5 - 0.5 * Math.tan(look.pitch) / Math.tan(camera.fov * Math.PI / 360);
    skyMat.uniforms.uHorizon.value = horizon;
    const u0 = performance.now();
    shore.update(tA, camera);
    updMs = updMs * 0.95 + (performance.now() - u0) * 0.05;
    canvas.dataset.updateMs = updMs.toFixed(3);
    canvas.dataset.yaw = look.yaw.toFixed(3); canvas.dataset.pitch = look.pitch.toFixed(3);
  } else {
    delete canvas.dataset.yaw; delete canvas.dataset.pitch;
    camX = lerp(camX, reduceMotion ? 0 : px * 1.1, 1 - Math.exp(-3.2 * dt));
    camY = lerp(camY, reduceMotion ? 0 : -py * 0.5, 1 - Math.exp(-3.2 * dt));
    camera.position.x = camX; camera.position.y = camY + 0.4;
    camera.lookAt(camX * 0.4, camY * 0.3 + 0.6, -20);
  }

  // wall-clock easing: slow frame rates (software GL) must still settle the palette
  const k = 1 - Math.exp(-1.6 * Math.min(rawDt, 0.5));
  lerpColor(skyMat.uniforms.top.value, target.skyTop, k);
  lerpColor(skyMat.uniforms.bottom.value, target.skyBot, k);
  lerpColor(scene.fog.color, target.fog, k);
  scene.fog.density = lerp(scene.fog.density, worldMode ? WORLD_FOG : target.fogN, k);
  lerpColor(ridgeFar.material.color, target.far, k);
  lerpColor(ridgeMid.material.color, target.mid, k);
  lerpColor(ridgeNear.material.color, target.near, k);
  lerpColor(volcanoMat.color, target.volcanoC, k);
  lerpColor(moteMat.color, target.motes, k);
  volcanoMat.opacity = lerp(volcanoMat.opacity, target.volcano, k);
  jungleMat.opacity = lerp(jungleMat.opacity, target.jungle, k);
  sand.material.opacity = lerp(sand.material.opacity, target.sand, k);
  waterMat.opacity = lerp(waterMat.opacity, target.water, k);
  foamMat.opacity = lerp(foamMat.opacity, target.foam, k);
  foamMat2.opacity = lerp(foamMat2.opacity, target.foam * 0.7, k);
  foamMat3.opacity = lerp(foamMat3.opacity, target.foam * 0.5, k);
  starMat.opacity = lerp(starMat.opacity, target.stars, k);
  birdMat.opacity = lerp(birdMat.opacity, target.birds, k);
  moteMat.opacity = lerp(moteMat.opacity, target.motesO, k);
  glowMat.opacity = lerp(glowMat.opacity, target.glow * (0.7 + Math.sin(tA * 2.1) * 0.3), k);

  /* world palette: day-to-night tint, sun, stars and the crater glow */
  lerpColor(shore.tint.value, target.tint, k);
  shore.sunMat.opacity = lerp(shore.sunMat.opacity, target.sunO, k);
  shore.starMatW.opacity = lerp(shore.starMatW.opacity, target.stars, k);
  shore.glowMatW.opacity = lerp(shore.glowMatW.opacity, target.glow * (0.7 + Math.sin(tA * 2.1) * 0.3), k);

  /* steam plume: rise, drift with wind, fade, loop */
  for (const p of plume) {
    const life = (tA * 0.09 * p.drift + p.phase) % 1;
    p.m.position.set(life * 7.5, 8.2 + life * 6.5, -43.7);
    const s = 0.4 + life * 2.6;
    p.m.scale.setScalar(s);
    p.m.material.opacity = target.plume * Math.sin(life * Math.PI) * 0.55;
  }

  /* foam lines breathe in and out */
  foam1.position.x = Math.sin(tA * 0.5) * 3;
  foam2.position.x = Math.sin(tA * 0.5 + 2.1) * 4;
  foam3.position.x = Math.sin(tA * 0.45 + 4.2) * 5;
  foam1.position.y = Math.sin(tA * 0.8) * 0.25;
  foam2.position.y = Math.sin(tA * 0.7 + 1.4) * 0.2;

  /* birds wheel */
  for (const b of birds) {
    const a = tA * b.speed + b.phase;
    const x = b.cx + Math.cos(a) * b.r;
    const y = b.cy + Math.sin(a * 0.9) * b.r * 0.32;
    b.m.position.set(x, y, -30);
    b.m.rotation.z = Math.cos(a) * 0.35;
    const flap = 1 + Math.sin(tA * b.flap + b.phase) * 0.28;
    b.m.scale.set(0.62, 0.62 * flap, 1);
  }

  if (!reduceMotion) {
    const pos = moteGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i) + dt * (0.35 + (i % 5) * 0.08);
      if (x > 46) x = -46;
      pos.setX(i, x);
    }
    pos.needsUpdate = true;
  }

  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i];
    r.t += dt;
    const s = 1 + r.t * 7;
    if (r.sea) r.m.scale.set(s, s, 1); else r.m.scale.set(s, s * 0.3, 1);
    r.m.material.opacity = Math.max(0, 0.85 - r.t * 0.75);
    if (r.t > 1.2) { scene.remove(r.m); r.m.geometry.dispose(); ripples.splice(i, 1); }
  }

  stepSprings(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();

/* ---------- veil ---------- */
setTimeout(() => {
  veil.classList.add("gone");
  dots[0].classList.add("active");
  dots[0].setAttribute("aria-current", "true");
  caption.textContent = CHAPTERS[0].caption;
  setTimeout(() => caption.classList.add("show"), 900);
  whisper.textContent = CHAPTERS[0].whisper;
  whisperTimer = setTimeout(() => whisper.classList.add("show"), 3000);
  wakeChrome();
}, 2100);

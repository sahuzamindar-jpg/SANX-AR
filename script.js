const $ = (id) => document.getElementById(id);
const show = (v) => ["lobby", "wait", "game", "over"].forEach((x) => ($(x).hidden = x !== v));
let ws, model, stream, isHost = false, live = false, solo = false, busy = false;
let roomCode, myId, target, players = [], cur = 0, nextShot = 0, scanMs = 0, ticking = false, kills = 0, ac;
const cv = document.createElement("canvas"), cx = cv.getContext("2d");
const W = 320; // scan frame width: small frame = fast scan = no lag

// mag = bullets, rl = full reload seconds (when mag is empty), d = solo damage range
const G = [
  { k: "smg", n: "SMG", mag: 12, rl: 0.8, d: [6, 9] },
  { k: "ar", n: "AR", mag: 8, rl: 1.4, d: [10, 14] },
  { k: "shotgun", n: "Shotgun", mag: 4, rl: 2.2, d: [25, 35] },
  { k: "sniper", n: "Sniper", mag: 3, rl: 2.5, d: [40, 50] },
];
G.forEach((g) => { g.ammo = g.mag; g.rt = 0; });

// Small side-view gun pictures drawn as SVG (no image files, so nothing to load).
const ICON = {
  smg: '<rect x="18" y="16" width="12" height="5" rx="1"/><rect x="30" y="14" width="50" height="12" rx="2"/><rect x="44" y="10" width="14" height="4"/><rect x="80" y="17" width="26" height="5"/><rect x="104" y="15" width="7" height="9" rx="1"/><rect x="52" y="26" width="9" height="16" rx="1"/><polygon points="36,26 46,26 42,40 34,40"/>',
  ar: '<polygon points="4,14 26,16 26,28 4,30"/><rect x="26" y="14" width="44" height="13" rx="2"/><rect x="38" y="9" width="22" height="5" rx="1"/><rect x="70" y="15" width="26" height="10" rx="1"/><rect x="96" y="18" width="18" height="4"/><rect x="112" y="16" width="6" height="8" rx="1"/><polygon points="48,27 58,27 62,41 52,41"/><polygon points="32,27 40,27 38,40 31,40"/>',
  shotgun: '<polygon points="2,16 28,18 28,28 6,35"/><rect x="28" y="16" width="22" height="11" rx="2"/><rect x="50" y="16" width="66" height="6"/><rect x="50" y="23" width="56" height="4"/><rect x="68" y="24" width="20" height="8" rx="3"/><polygon points="36,27 43,27 41,37 34,37"/><rect x="112" y="12" width="3" height="4"/>',
  sniper: '<polygon points="0,16 30,17 30,28 6,33"/><rect x="30" y="17" width="26" height="9" rx="1"/><rect x="38" y="6" width="38" height="7" rx="3.5"/><rect x="45" y="13" width="3" height="4"/><rect x="66" y="13" width="3" height="4"/><rect x="56" y="19" width="56" height="4"/><rect x="110" y="17" width="8" height="8" rx="1"/><rect x="44" y="26" width="7" height="9" rx="1"/><polygon points="36,26 42,26 40,37 34,37"/><polygon points="88,23 91,23 84,41 81,41"/><polygon points="94,23 97,23 103,41 100,41"/>',
};

function goFull() {
  try {
    const e = document.documentElement;
    const p = (e.requestFullscreen || e.webkitRequestFullscreen).call(e);
    p && p.catch && p.catch(() => {});
  } catch (err) {}
}

async function scan() {
  const v = $("cam");
  cv.width = W; cv.height = Math.round((W * (v.videoHeight || 240)) / (v.videoWidth || 320));
  cx.drawImage(v, 0, 0, cv.width, cv.height);
  return model.detect(cv, 5, 0.55);
}

async function prep() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    $("cam").srcObject = stream;
    await tf.ready();
    model = await cocoSsd.load({ base: "lite_mobilenet_v2" });
    await scan(); // warm-up so the first real shot isn't slow
    $("ld").textContent = "Ready";
    if (solo) begin();
  } catch (e) { $("ld").textContent = "Allow camera access and reload the page"; }
}

// ---------- target list: "None" + every other living player ----------
function renderPl() {
  const o = players.filter((p) => p.id !== myId && p.alive);
  if (target !== "none" && !o.some((p) => p.id === target)) target = o[0] ? o[0].id : "none";
  const box = $("pl");
  box.innerHTML = "";
  if (solo) return;
  const add = (id, name) => {
    const b = document.createElement("button");
    b.textContent = name; if (id === target) b.className = "sel";
    b.onclick = () => { target = id; renderPl(); };
    box.appendChild(b);
  };
  add("none", "None");
  o.forEach((p) => add(p.id, p.name));
}

function toast(t) {
  const e = $("toast");
  e.textContent = t; e.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (e.hidden = true), 2500);
}

function connect(code) {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws?room=" + code);
  ws.onopen = () => {
    roomCode = code;
    ws.send(JSON.stringify({ t: "name", name: $("name").value.trim() || "Player" }));
  };
  ws.onerror = () => ($("msg").textContent = "Connection failed");
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "full" || m.t === "busy") {
      $("msg").textContent = m.t === "full" ? "Room is full" : "Game already started";
      try { ws.close(); } catch (e) {}
    }
    if (m.t === "you") {
      myId = m.id; enterRoom();
      $("rc").textContent = roomCode; show("wait"); prep();
    }
    if (m.t === "kill") { kills++; $("kills").textContent = "Kills " + kills; }
    if (m.t === "list") { isHost = m.host === myId; $("start").hidden = !isHost; players = m.list; $("cnt").textContent = players.length + (players.length === 1 ? " player" : " players"); renderPl(); }
    if (m.t === "start") begin();
    if (m.t === "dmg") { dmgText("-" + m.d); hitMarker(); }
    if (m.t === "out") toast(m.name + " was eliminated");
    if (m.t === "hp") {
      const c = Math.round((255 * m.hp) / 100);
      $("hpb").style.width = m.hp + "%";
      $("hpb").style.background = `rgb(255,${c},${c})`;
      $("hpt").textContent = m.hp;
      $("game").classList.remove("flash"); void $("game").offsetWidth; $("game").classList.add("flash");
      navigator.vibrate && navigator.vibrate(120);
    }
    if (m.t === "over") {
      live = false; document.body.classList.remove("live", "room");
      $("res").textContent = m.win ? "You won" : "You lost"; show("over");
    }
  };
}

// "Rotate your phone" notice: shown in portrait once you are inside a room.
function enterRoom() { document.body.classList.add("room"); }
$("rotok").onclick = () => document.body.classList.add("rotok");

$("create").onclick = () => {
  goFull();
  connect(Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join(""));
};
$("join").onclick = () => {
  const c = $("code").value.trim().toUpperCase();
  if (c.length !== 4) return ($("msg").textContent = "Enter a 4-character code");
  goFull(); connect(c);
};
$("solo").onclick = () => {
  goFull(); solo = true; enterRoom();
  $("rc").textContent = "Practice"; $("cnt").hidden = true; $("start").hidden = true;
  show("wait"); prep();
};
$("start").onclick = () => {
  if (!model) return ($("ld").textContent = "Still loading, wait a moment...");
  goFull(); ws.send(JSON.stringify({ t: "start" }));
};
// Two taps to exit, so you can't leave a match by accident.
$("again").onclick = () => { show("wait"); enterRoom(); };
$("exit").onclick = () => {
  const b = $("exit");
  if (b.dataset.arm) return location.reload();
  b.dataset.arm = 1; b.textContent = "Tap again";
  setTimeout(() => { delete b.dataset.arm; b.textContent = "Exit"; }, 2000);
};

function begin() {
  if (!model || live) return;
  live = true; show("game");
  document.body.classList.remove("rotok"); document.body.classList.add("live");
  G.forEach((g) => { g.ammo = g.mag; g.rt = 0; });
  nextShot = 0; kills = 0; $("kills").textContent = "Kills 0"; $("kills").hidden = solo;
  $("hpb").style.width = "100%"; $("hpb").style.background = "#fff"; $("hpt").textContent = 100;
  ui(); renderPl();
  if (!ticking) { ticking = true; setInterval(ui, 100); }
  try { screen.orientation.lock("landscape").catch(() => {}); } catch (e) {}
}

// ---------- gun switching: only changes a variable, so it is instant ----------
function swapGun(d) { cur = (cur + d + G.length) % G.length; ui(); }
$("gun").onclick = () => swapGun(1);
(function swipe() {
  const a = $("gsw-area");
  let x0 = null;
  a.addEventListener("pointerdown", (e) => { x0 = e.clientX; });
  a.addEventListener("pointerup", (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 28) {
      swapGun(dx < 0 ? 1 : -1);
      a.classList.add("nudge"); setTimeout(() => a.classList.remove("nudge"), 120);
    }
  });
  a.addEventListener("pointercancel", () => (x0 = null));
})();

function reload(g) {
  g.rt = Date.now() + g.rl * 1000;
  setTimeout(() => { g.ammo = g.mag; g.rt = 0; ui(); }, g.rl * 1000);
}

let lastIcon = "";
function ui() {
  const g = G[cur], now = Date.now(), left = g.rt - now, r = g.rt && left > 0;
  if (lastIcon !== g.k) { $("gico").innerHTML = ICON[g.k]; lastIcon = g.k; }
  $("gname").textContent = g.n;
  $("gammo").textContent = r ? "Reloading" : g.ammo + "/" + g.mag;
  $("fire").classList.toggle("lock", !!r || now < nextShot);
  $("rl").hidden = !r;
  if (r) {
    $("rl").style.background = `conic-gradient(#ffffffb3 ${(1 - left / (g.rl * 1000)) * 100}%,#0006 0)`;
    $("rlt").textContent = (left / 1000).toFixed(1);
  }
}

function aimPoint() {
  const v = $("cam"), sw = innerWidth, sh = innerHeight;
  const s = Math.max(sw / v.videoWidth, sh / v.videoHeight);
  return [(sw / 2 - (sw - v.videoWidth * s) / 2) / s, (sh / 2 - (sh - v.videoHeight * s) / 2) / s];
}

function dmgText(t) {
  const d = document.createElement("div");
  d.className = "dmg"; d.textContent = t;
  d.style.marginLeft = (Math.random() * 60 - 30) + "px";
  $("game").appendChild(d);
  setTimeout(() => d.remove(), 800);
}

// Muzzle flash at the crosshair (CSS only, removed right after).
function flash(k) {
  const f = document.createElement("div");
  f.className = "mf " + k; $("game").appendChild(f);
  setTimeout(() => f.remove(), 160);
}
// White X on the crosshair when a shot really hits a person.
function hitMarker() {
  const h = $("hm");
  h.classList.remove("on"); void h.getBoundingClientRect(); h.classList.add("on");
}
// Gun sounds are made in code (WebAudio), so there is nothing to download.
const SND = { smg: [0.07, 2600, 0.35, 160], ar: [0.11, 1800, 0.45, 130], shotgun: [0.28, 900, 0.7, 70], sniper: [0.4, 3200, 0.6, 55] };
const noise = {};
function sfx(k) {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === "suspended") ac.resume();
    const [dur, fc, vol, f0] = SND[k], t = ac.currentTime;
    if (!noise[k]) {
      const n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      noise[k] = buf;
    }
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise[k]; f.type = "lowpass"; f.frequency.value = fc; g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(ac.destination); s.start(t);
    const o = ac.createOscillator(), og = ac.createGain();
    o.frequency.setValueAtTime(f0 * 2, t); o.frequency.exponentialRampToValueAtTime(f0 / 2, t + dur);
    og.gain.setValueAtTime(vol, t); og.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(og); og.connect(ac.destination); o.start(t); o.stop(t + dur);
  } catch (e) {}
}

// Pause between shots: 0.5s, or longer on a slow phone (1.5x its measured scan time).
const gap = () => Math.max(500, Math.round(scanMs * 1.5));

// Detection runs only when you fire, one scan at a time, so the camera stays smooth.
$("fire").addEventListener("pointerdown", async () => {
  const v = $("cam"), g = G[cur], now = Date.now();
  if (!live || busy || !v.videoWidth || g.rt || now < nextShot) return;
  if (!document.fullscreenElement) goFull();
  busy = true; g.ammo--; nextShot = now + gap();
  if (g.ammo <= 0) reload(g);
  ui();
  sfx(g.k); flash(g.k);
  const k = W / v.videoWidth, [px, py] = aimPoint(), x = px * k, y = py * k;
  let r = [];
  try {
    const t0 = performance.now();
    r = await scan();
    const dt = performance.now() - t0;
    scanMs = scanMs ? scanMs * 0.6 + dt * 0.4 : dt;
  } catch (e) {}
  busy = false;
  const hit = r.some((o) => o.class === "person" && x > o.bbox[0] && x < o.bbox[0] + o.bbox[2] && y > o.bbox[1] && y < o.bbox[1] + o.bbox[3]);
  if (hit && live) {
    if (solo) { dmgText("-" + (g.d[0] + Math.floor(Math.random() * (g.d[1] - g.d[0] + 1)))); hitMarker(); }
    else if (target && target !== "none") ws.send(JSON.stringify({ t: "hit", target, gun: g.k }));
  }
});

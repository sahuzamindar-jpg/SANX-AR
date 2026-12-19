const $ = (id) => document.getElementById(id);
const show = (v) => ["lobby", "wait", "game", "over"].forEach((x) => ($(x).hidden = x !== v));
let ws, model, stream, isHost = false, live = false, cool = false, solo = false;
const cv = document.createElement("canvas"), cx = cv.getContext("2d");
const W = 320;

function goFull() {
  try {
    const e = document.documentElement;
    const p = (e.requestFullscreen || e.webkitRequestFullscreen).call(e);
    p && p.catch && p.catch(() => {});
  } catch (err) {}
}

// Small frame + one warm-up run keeps shots fast.
async function scan() {
  const v = $("cam");
  cv.width = W; cv.height = Math.round((W * (v.videoHeight || 240)) / (v.videoWidth || 320));
  cx.drawImage(v, 0, 0, cv.width, cv.height);
  return model.detect(cv, 5, 0.4);
}

async function prep() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    $("cam").srcObject = stream;
    await tf.ready();
    model = await cocoSsd.load({ base: "lite_mobilenet_v2" });
    await scan();
    $("ld").textContent = "Ready";
    if (solo) begin();
  } catch (e) { $("ld").textContent = "Allow camera access and reload the page"; }
}

function connect(code) {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws?room=" + code);
  ws.onopen = () => { $("rc").textContent = code; show("wait"); prep(); };
  ws.onerror = () => ($("msg").textContent = "Connection failed");
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "you") { isHost = m.host; $("start").hidden = !isHost; }
    if (m.t === "n") $("cnt").textContent = m.n + (m.n === 1 ? " player" : " players");
    if (m.t === "start") begin();
    if (m.t === "dmg") dmgText("-" + m.d);
    if (m.t === "hp") {
      const c = Math.round((255 * m.hp) / 100);
      $("hpb").style.width = m.hp + "%";
      $("hpb").style.background = `rgb(255,${c},${c})`;
      $("hpt").textContent = m.hp;
      $("game").classList.remove("flash"); void $("game").offsetWidth; $("game").classList.add("flash");
      navigator.vibrate && navigator.vibrate(120);
    }
    if (m.t === "over") { live = false; $("res").textContent = m.win ? "You won!" : "You lost"; show("over"); }
  };
}

$("create").onclick = () => {
  goFull();
  const c = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  connect(c);
};
$("join").onclick = () => {
  const c = $("code").value.trim().toUpperCase();
  if (c.length !== 4) return ($("msg").textContent = "Enter a 4-character code");
  goFull(); connect(c);
};
$("solo").onclick = () => {
  goFull(); solo = true;
  $("rc").textContent = "Practice"; $("cnt").hidden = true; $("start").hidden = true;
  show("wait"); prep();
};
$("start").onclick = () => {
  if (!model) return ($("ld").textContent = "Still loading, wait a moment...");
  goFull(); ws.send(JSON.stringify({ t: "start" }));
};
$("exit").onclick = () => location.reload();

function begin() {
  if (!model) return;
  live = true; show("game");
  try { screen.orientation.lock("landscape").catch(() => {}); } catch (e) {}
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

$("fire").addEventListener("pointerdown", async () => {
  const v = $("cam");
  if (!live || cool || !v.videoWidth) return;
  if (!document.fullscreenElement) goFull();
  cool = true; setTimeout(() => (cool = false), 450);
  const b = document.createElement("div");
  b.className = "bullet"; $("game").appendChild(b);
  setTimeout(() => b.remove(), 200);
  const k = W / v.videoWidth, [px, py] = aimPoint(), x = px * k, y = py * k;
  const r = await scan();
  const hit = r.some((o) => o.class === "person" && x > o.bbox[0] && x < o.bbox[0] + o.bbox[2] && y > o.bbox[1] && y < o.bbox[1] + o.bbox[3]);
  if (hit && live) {
    if (solo) dmgText("-" + (10 + Math.floor(Math.random() * 11)));
    else ws.send(JSON.stringify({ t: "hit" }));
  }
});

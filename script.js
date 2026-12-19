const $ = (id) => document.getElementById(id);
const show = (v) => ["lobby", "wait", "game", "over"].forEach((x) => ($(x).hidden = x !== v));
let ws, model, stream, isHost = false, live = false, cool = false;

async function prep() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    $("cam").srcObject = stream;
    model = await cocoSsd.load({ base: "lite_mobilenet_v2" });
    $("ld").textContent = "Ready";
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
  const c = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  connect(c);
};
$("join").onclick = () => {
  const c = $("code").value.trim().toUpperCase();
  if (c.length !== 4) return ($("msg").textContent = "Enter a 4-character code");
  connect(c);
};
$("start").onclick = () => {
  if (!model) return ($("ld").textContent = "Still loading, wait a moment...");
  ws.send(JSON.stringify({ t: "start" }));
};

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

// Detection runs only when you fire, so the camera stays smooth.
$("fire").addEventListener("pointerdown", async () => {
  if (!live || cool) return;
  cool = true; setTimeout(() => (cool = false), 450);
  const b = document.createElement("div");
  b.className = "bullet"; $("game").appendChild(b);
  setTimeout(() => b.remove(), 200);
  const [px, py] = aimPoint();
  const r = await model.detect($("cam"), 5, 0.4);
  const hit = r.some((o) => o.class === "person" && px > o.bbox[0] && px < o.bbox[0] + o.bbox[2] && py > o.bbox[1] && py < o.bbox[1] + o.bbox[3]);
  if (hit && live) ws.send(JSON.stringify({ t: "hit" }));
});

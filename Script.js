const $ = (id) => document.getElementById(id);
const show = (v) => ["lobby", "wait", "game", "over"].forEach((x) => ($(x).hidden = x !== v));
let ws, model, stream, isHost = false, live = false, cool = false, boxes = [], tBox = 0;

async function prep() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    $("cam").srcObject = stream;
    model = await cocoSsd.load({ base: "lite_mobilenet_v2" });
    $("ld").textContent = "तैयार";
  } catch (e) { $("ld").textContent = "कैमरे की अनुमति दो और पेज रीलोड करो"; }
}

function connect(code) {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws?room=" + code);
  ws.onopen = () => { $("rc").textContent = code; show("wait"); prep(); };
  ws.onerror = () => ($("msg").textContent = "कनेक्शन नहीं बना");
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "you") { isHost = m.host; $("start").hidden = !isHost; }
    if (m.t === "n") $("cnt").textContent = m.n + " खिलाड़ी";
    if (m.t === "start") begin();
    if (m.t === "dmg") dmgText("-" + m.d);
    if (m.t === "hp") {
      $("hpb").style.width = m.hp + "%"; $("hpt").textContent = m.hp;
      $("game").classList.remove("flash"); void $("game").offsetWidth; $("game").classList.add("flash");
      navigator.vibrate && navigator.vibrate(120);
    }
    if (m.t === "over") { live = false; $("res").textContent = m.win ? "तुम जीत गए!" : "तुम हार गए"; show("over"); }
  };
}

$("create").onclick = () => {
  const c = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  connect(c);
};
$("join").onclick = () => {
  const c = $("code").value.trim().toUpperCase();
  if (c.length !== 4) return ($("msg").textContent = "4 अक्षर का कोड डालो");
  connect(c);
};
$("start").onclick = () => {
  if (!model) return ($("ld").textContent = "थोड़ा रुको, लोड हो रहा है…");
  ws.send(JSON.stringify({ t: "start" }));
};

function begin() {
  if (!model) return;
  live = true; show("game"); loop();
}

async function loop() {
  if (!live) return;
  const v = $("cam");
  if (v.videoWidth) {
    const r = await model.detect(v, 5, 0.4);
    boxes = r.filter((o) => o.class === "person").map((o) => o.bbox);
    tBox = Date.now();
  }
  setTimeout(loop, 120);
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

$("fire").onclick = () => {
  if (!live || cool) return;
  cool = true; setTimeout(() => (cool = false), 350);
  const b = document.createElement("div");
  b.className = "bullet"; $("game").appendChild(b);
  setTimeout(() => b.remove(), 200);
  const [px, py] = aimPoint();
  const hit = Date.now() - tBox < 800 && boxes.some(([x, y, w, h]) => px > x && px < x + w && py > y && py < y + h);
  if (hit) ws.send(JSON.stringify({ t: "hit" }));
};

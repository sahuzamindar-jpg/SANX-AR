export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === "/ws") {
      const code = (u.searchParams.get("room") || "").toUpperCase().slice(0, 4);
      if (code.length !== 4) return new Response("bad room", { status: 400 });
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

export class Room {
  constructor() { this.players = new Map(); this.on = false; this.host = null; }
  all() { return [...this.players.values()]; }
  send(p, m) { try { p.ws.send(JSON.stringify(m)); } catch {} }
  cast(m) { this.all().forEach((q) => this.send(q, m)); }
  list() {
    this.cast({ t: "list", host: this.host, p: this.all().map(({ id, name, alive, ready }) => ({ id, name, alive, ready })) });
  }

  async fetch(req) {
    const u = new URL(req.url);
    if (!this.players.size && !u.searchParams.has("new")) return new Response("no room", { status: 404 });
    if (this.on) return new Response("game running", { status: 409 });
    const [c, s] = Object.values(new WebSocketPair());
    s.accept();
    const id = crypto.randomUUID();
    const p = { id, ws: s, name: (u.searchParams.get("name") || "Player").slice(0, 10), hp: 100, alive: true, ready: false, last: 0 };
    this.players.set(id, p);
    if (!this.host) this.host = id;
    this.send(p, { t: "you", id });
    this.list();
    s.addEventListener("message", (e) => this.msg(p, e.data));
    s.addEventListener("close", () => this.leave(p));
    s.addEventListener("error", () => this.leave(p));
    return new Response(null, { status: 101, webSocket: c });
  }

  msg(p, raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (m.t === "ready") { p.ready = true; this.list(); }
    else if (m.t === "start") {
      if (p.id !== this.host || this.on) return;
      const a = this.all();
      if (a.length < 2) return this.send(p, { t: "msg", m: "Need at least 2 players" });
      if (!a.every((q) => q.ready)) return this.send(p, { t: "msg", m: "Waiting for everyone's scanner to load" });
      this.on = true;
      a.forEach((q) => { q.hp = 100; q.alive = true; });
      this.cast({ t: "start" });
      this.list();
    } else if (m.t === "hit") {
      const q = this.players.get(m.to), now = Date.now();
      if (!this.on || !p.alive || !q || q === p || !q.alive || now - p.last < 450) return;
      p.last = now;
      const d = 10 + Math.floor(Math.random() * 11);
      q.hp = Math.max(0, q.hp - d);
      this.send(p, { t: "dmg", d });
      this.send(q, { t: "hp", hp: q.hp });
      if (!q.hp) { q.alive = false; this.send(q, { t: "over", win: false }); this.check(); }
      this.list();
    }
  }

  check() {
    const a = this.all().filter((q) => q.alive);
    if (this.on && a.length <= 1) { this.on = false; a.forEach((x) => this.send(x, { t: "over", win: true })); }
  }

  leave(p) {
    if (!this.players.delete(p.id)) return;
    if (this.host === p.id) this.host = this.players.keys().next().value || null;
    if (!this.players.size) this.on = false;
    this.check();
    this.list();
  }
}

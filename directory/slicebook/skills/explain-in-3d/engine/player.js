// The player: turns a lesson into a model you can scrub, turn, tap and be tested on.

const $ = (id) => document.getElementById(id);
const FOV = (25 * Math.PI) / 180;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const turnMix = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

const THEMES = {
  day: { paper: [0.933, 0.949, 0.957], ink: '#16263a', soft: '#52657a', accent: '#bf3a26', edge: [0.09, 0.15, 0.23], edgeAlpha: 0.62, shadow: [0.09, 0.15, 0.23], shadowAlpha: 0.3, line: 1.15, night: 0 },
  night: { paper: [0.075, 0.106, 0.157], ink: '#e8eff5', soft: '#9fb0c2', accent: '#ff8a6b', edge: [0.02, 0.04, 0.08], edgeAlpha: 0.75, shadow: [0, 0, 0], shadowAlpha: 0.5, line: 1.15, night: 1 },
};

class Player {
  constructor(lesson) {
    this.lesson = lesson;
    this.gl = new Renderer($('scene'));
    this.ink = $('ink').getContext('2d');
    this.p = 0; this.angles = new Map(); this.orbit = { yaw: 0, pitch: 0, zoom: 1 }; this.dirty = 4;
    this.voice = 'speechSynthesis' in window; this.labelPos = new Map(); this.picked = null; this.quiz = null; this.clock = 0;
    this.prepare(); this.buildPage(); this.listen(); this.theme({ dark: 'night', light: 'day' }[document.documentElement.dataset.theme] || (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day'));
    // A page shown inside Claude may not save files.
    if (self.claude) $('save').hidden = true;
    this.resize(); this.goto(0);
    this.swing = calm ? 0 : 1;
    this.last = performance.now();
    requestAnimationFrame((t) => this.tick(t));
  }

  // ---- The model over time ----

  prepare() {
    const { objects, steps } = this.lesson;
    this.byId = new Map();
    const firstShown = new Set();
    for (const o of objects) for (const s of steps) { if (s.hide.includes(o.id)) break; if (s.show.includes(o.id)) { if (s !== steps[0]) firstShown.add(o.id); break; } }
    this.items = objects.map((o, index) => {
      const shape = buildShape(o);
      const it = { o, index, shape, mesh: this.gl.upload(shape), glass: o.glass, cap: o.cap ? [...rgb(o.cap.color), Math.max(1e-3, o.cap.above)] : [0, 0, 0, 0], mid: V.mul(V.add(shape.lo, shape.hi), 0.5), hi: new Float32Array(MAX_LAYERS).fill(1) };
      if (o.shape === 'stream') { it.path = smoothPath(o.path); it.cum = [0]; it.path.forEach((p, i) => i && it.cum.push(it.cum[i - 1] + V.len(V.sub(p, it.path[i - 1])))); }
      this.byId.set(o.id, it);
      return it;
    });
    for (const it of this.items) it.up = it.o.parent ? this.byId.get(it.o.parent) : null;
    this.order = []; // parents before children
    const add = (it) => { if (this.order.includes(it)) return; if (it.up) add(it.up); this.order.push(it); };
    this.items.forEach(add);

    const state = new Map(objects.map((o) => [o.id, { at: o.at, turn: o.turn, scale: o.scale, fold: 0, spin: o.spin, alpha: o.hidden || firstShown.has(o.id) ? 0 : 1 }]));
    let look = LOOKS.iso;
    this.frames = steps.map((s) => {
      for (const id of s.show) if (state.has(id)) state.set(id, { ...state.get(id), alpha: 1 });
      for (const id of s.hide) if (state.has(id)) state.set(id, { ...state.get(id), alpha: 0 });
      for (const [id, m] of Object.entries(s.move)) state.set(id, { ...state.get(id), ...m });
      look = s.look || look;
      const focus = new Set(s.focus);
      const hi = new Map(this.items.map((it) => {
        let on = !focus.size;
        for (let q = it; q; q = q.up) if (focus.has(q.o.id)) on = true;
        return [it.o.id, Array.from({ length: MAX_LAYERS }, (_, l) => (on || focus.has(it.o.layers?.[l]?.id) ? 1 : 0))];
      }));
      return { state: new Map(state), look, hi, focus, close: s.close };
    });
    for (const f of this.frames) this.frameBounds(f);

    this.labels = [];
    for (const it of this.items) {
      const own = [];
      (it.o.layers || []).forEach((l, i) => { if (l.label) own.push({ key: l.id, text: l.label, about: l.about, it, layer: i }); });
      if (it.o.label) own.push({ key: it.o.id, text: it.o.label, about: it.o.about, it, layer: own.length ? 0 : -1 });
      this.labels.push(...own);
    }
    const seen = new Set();
    this.labels = this.labels.filter((l) => !seen.has(l.text.toLowerCase()) && seen.add(l.text.toLowerCase()));
  }

  matrices(stateOf, spin) {
    const world = new Map();
    for (const it of this.order) {
      const s = stateOf(it.o.id);
      let m = M4.trs(s.at, s.turn, Math.max(1e-4, s.scale));
      const a = spin ? this.angles.get(it.o.id) || 0 : 0;
      if (a) m = M4.mul(m, M4.trs([0, 0, 0], { x: [a, 0, 0], y: [0, a, 0], z: [0, 0, a] }[it.o.spinAxis], 1));
      const up = it.up && world.get(it.up);
      world.set(it, { m: up ? M4.mul(up.m, m) : m, alpha: s.alpha * (up ? up.alpha : 1) });
    }
    return world;
  }

  corners(it, m, fold) {
    // The box of a folding part covers both shapes; that is fine for framing.
    const { lo, hi } = it.shape;
    return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => M4.point(m, [k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]]));
  }

  frameBounds(f) {
    const world = this.matrices((id) => f.state.get(id), false);
    let all = [], near = [];
    for (const it of this.items) {
      const w = world.get(it);
      if (w.alpha < 0.05 || it.o.shape === 'group') continue;
      const c = this.corners(it, w.m);
      all = all.concat(c);
      if (f.hi.get(it.o.id).some((h) => h) && f.focus.size) near = near.concat(c);
    }
    if (!all.length) all = [[-1, 0, -1], [1, 1, 1]];
    const box = (pts) => [0, 1, 2].map((i) => [Math.min(...pts.map((p) => p[i])), Math.max(...pts.map((p) => p[i]))]);
    const b = box(all);
    f.floor = b[1][0];
    f.radius = Math.max(0.5, Math.hypot(...b.map(([l, h]) => h - l)) / 2);
    f.whole = b.map(([l, h]) => (l + h) / 2);
    f.points = f.close && near.length ? near : all;
    f.center = box(f.points).map(([l, h]) => (l + h) / 2);
  }

  at(p) {
    const n = this.frames.length - 1, i = Math.min(n, Math.floor(p)), j = Math.min(n, i + 1), t = p - i;
    return [this.frames[i], this.frames[j], t, t < 0.5 ? i : j];
  }

  // ---- Camera ----

  camera(view) {
    const [A, B, t] = this.at(this.p);
    const yaw = turnMix(A.look[0], B.look[0], t) + this.orbit.yaw, pitch = Math.max(-88, Math.min(88, lerp(A.look[1], B.look[1], t) + this.orbit.pitch));
    const center = V.mix(A.center, B.center, t);
    const [y, x] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
    const back = [Math.sin(y) * Math.cos(x), Math.sin(x), Math.cos(y) * Math.cos(x)];
    const right = [Math.cos(y), 0, -Math.sin(y)], up = V.cross(back, right);
    const { w, h } = view, bare = this.quiz?.hideLabels ? 0.45 : 1; // no labels, so less margin
    const safe = { ...view.safe, t: view.safe.t * bare, b: view.safe.b * bare + view.floor };
    const ty = Math.tan(FOV / 2), tx = (ty * w) / h, roomX = (w - safe.l - safe.r) / w, roomY = (h - safe.t - safe.b) / h;
    const fit = (f) => Math.max(...f.points.map((p) => { const d = V.sub(p, center), z = V.dot(d, back); return Math.max(Math.abs(V.dot(d, right)) / (tx * roomX), Math.abs(V.dot(d, up)) / (ty * roomY)) + z; }));
    const want = lerp(fit(A), fit(B), t) * 1.04;
    const dist = Math.max(0.2, want / this.orbit.zoom), eye = V.add(center, V.mul(back, dist));
    const radius = lerp(A.radius, B.radius, t);
    const proj = M4.perspective(FOV, w / h, Math.max(0.05, dist - radius * 3.2), dist + radius * 4);
    proj[8] = -(safe.l - safe.r) / w; proj[9] = (safe.t - safe.b) / h;
    return { vp: M4.mul(proj, M4.look(eye, center, Math.abs(pitch) > 86 ? [-Math.sin(y), 0, -Math.cos(y)] : [0, 1, 0])), eye, center: V.mix(A.whole, B.whole, t), radius, floor: lerp(A.floor, B.floor, t), cssHeight: h };
  }

  // ---- Drawing one picture ----

  render(view) {
    const [A, B, t] = this.at(this.p);
    const blend = (id) => {
      const a = A.state.get(id), b = B.state.get(id);
      return { at: V.mix(a.at, b.at, t), turn: V.mix(a.turn, b.turn, t), scale: lerp(a.scale, b.scale, t), fold: lerp(a.fold, b.fold, t), spin: lerp(a.spin, b.spin, t), alpha: lerp(a.alpha, b.alpha, Math.min(1, t / 0.4)) };
    };
    const states = new Map(this.items.map((it) => [it.o.id, blend(it.o.id)]));
    const world = this.matrices((id) => states.get(id), true);
    this.live = false;
    const draw = [];
    for (const it of this.items) {
      const w = world.get(it), s = states.get(it.o.id);
      it.matrix = w.m; it.alpha = w.alpha * (it.glass ? 0.34 : 1); it.shown = w.alpha; it.fold = s.fold;
      if (Math.abs(s.spin) > 0.01) this.live = true;
      const ha = A.hi.get(it.o.id), hb = B.hi.get(it.o.id);
      const only = this.spot;
      for (let l = 0; l < MAX_LAYERS; l++) it.hi[l] = only ? (only.it === it && (only.layer < 0 || !it.o.layers || only.layer === l) ? 1 : 0) : lerp(ha[l], hb[l], t);
      it.copies = this.copies(it);
      if (it.o.shape !== 'group' && it.alpha > 0.01) draw.push(it);
    }
    const cam = this.camera(view);
    this.gl.draw(draw, cam, this.colors, Math.round(view.w * view.dpr), Math.round(view.h * view.dpr), this.spot ? 1 : lerp(A.focus.size ? 1 : 0, B.focus.size ? 1 : 0, t));
    this.drawn = draw; this.cam = cam;
    this.drawLabels(view, cam);
  }

  copies(it) {
    const o = it.o;
    if (o.shape !== 'stream' && o.shape !== 'dots') return null;
    this.live = true;
    const time = this.clock, out = [];
    if (o.shape === 'dots') {
      for (let i = 0; i < o.count; i++) out.push(M4.mul(it.matrix, M4.trs([0, 1, 2].map((k) => {
        const rate = (0.12 + 0.2 * hash(i, k + 5)) * o.speed, x = (hash(i, k) * 2 + time * rate) % 2;
        return (Math.abs(x - 1) - 0.5) * Math.max(0, o.size[k] - o.r * 2);
      }), [0, 0, 0], 1)));
      return out;
    }
    const total = it.cum[it.cum.length - 1];
    for (let i = 0; i < o.count; i++) {
      const f = (((i / o.count + time * 0.12 * o.speed) % 1) + 1) % 1, d = f * total;
      let k = 0; while (k < it.cum.length - 2 && it.cum[k + 1] < d) k++;
      const q = V.mix(it.path[k], it.path[k + 1], (d - it.cum[k]) / (it.cum[k + 1] - it.cum[k] || 1));
      out.push(M4.mul(it.matrix, M4.trs(q, [0, 0, 0], Math.max(0.01, Math.min(1, Math.sin(f * Math.PI) * 5)))));
    }
    return out;
  }

  project(p, view, cam) {
    const q = M4.point(cam.vp, p), w = M4.w(cam.vp, p);
    return [((q[0] / w) * 0.5 + 0.5) * view.w, (0.5 - (q[1] / w) * 0.5) * view.h];
  }

  // A small map of which part is in front where, refreshed a few times a second, so labels point at what you can see.
  survey(view, cam) {
    if (this.map && !this.fresh && this.frameNo - this.map.frame < 9) { if (this.dirty < 1) this.dirty = 1; return; }
    const w = 360, h = Math.max(60, Math.round((w * view.h) / view.w));
    if (this.map && this.map.eye === cam.eye.join() && this.map.p === this.p && !this.fresh) return;
    this.map = { w, h, frame: this.frameNo, eye: cam.eye.join(), p: this.p, px: this.gl.parts(this.drawn, cam, w, h, false) };
  }

  inView(l, p, view, cam) {
    const m = this.map, [x, y] = this.project(p, view, cam), i = this.drawn.indexOf(l.it) + 1;
    const cx = Math.round((x / view.w) * m.w), cy = Math.round((1 - y / view.h) * m.h);
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = ((cy + dy) * m.w + cx + dx) * 4;
      if (m.px[k] === i && (l.layer < 0 || !l.it.o.layers || m.px[k + 1] === l.layer)) return true;
    }
    return false;
  }

  // Labels sit in rows above and below the model and point in with a straight line.
  drawLabels(view, cam) {
    const c = this.ink, cv = c.canvas, W = Math.round(view.w * view.dpr), H = Math.round(view.h * view.dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); c.clearRect(0, 0, view.w, view.h);
    this.hits = [];
    let top = 1e9, bottom = -1e9;
    for (const it of this.drawn) if (it.shown > 0.3) for (const p of this.corners(it, it.matrix)) { const y = this.project(p, view, cam)[1]; top = Math.min(top, y); bottom = Math.max(bottom, y); }
    const size = view.w < 560 ? 17 : view.rec ? 27 : 21, gap = size * 0.9, mid = (top + bottom) / 2;
    c.font = `${size}px Slicebook Hand, "Segoe Print", "Bradley Hand", "Chalkboard SE", sans-serif`; c.textBaseline = 'middle'; c.textAlign = 'left';
    this.survey(view, cam);
    const L = [];
    for (const l of this.labels) {
      if (l.it.shown < 0.35 || (this.quiz && this.quiz.hideLabels && this.spot !== l)) continue;
      const lit = l.layer < 0 ? Math.max(...l.it.hi) : l.it.hi[l.layer];
      let best = null;
      for (const a of l.it.shape.anchors) {
        if (l.layer >= 0 && l.it.o.layers && a.part !== l.layer) continue;
        const p = M4.point(l.it.matrix, V.mix(a.p, a.p2, l.it.fold)), n = V.norm(M4.dir(l.it.matrix, a.n));
        const score = V.dot(n, V.norm(V.sub(cam.eye, p))) + (l.anchor === a ? 0.18 : 0) + (this.inView(l, p, view, cam) ? 1.2 : 0);
        if (!best || score > best.score) best = { a, p, score };
      }
      if (!best) continue;
      l.anchor = best.a;
      const [x, y] = this.project(best.p, view, cam);
      L.push({ l, x, y, w: c.measureText(l.text).width, lit });
    }
    const room = view.w < 560 ? 7 : 12;
    if (L.length > room) { L.sort((a, b) => b.lit - a.lit); L.length = room; }
    const rows = [[], []];
    for (const q of L) {
      const was = q.l.row, slack = (bottom - top) * 0.08;
      q.l.row = q.y < mid + (was === 0 ? slack : was === 1 ? -slack : 0) ? 0 : 1;
      rows[q.l.row].push(q);
    }
    const left = 14, right = view.w - 14, span = right - left;
    const need = (r) => r.reduce((s, q) => s + q.w + gap, -gap);
    for (const [r, o] of [[0, 1], [1, 0]]) while (need(rows[r]) > span && need(rows[o]) + rows[r][0].w < span) {
      const k = rows[r].reduce((b, q, i) => (Math.abs(q.y - mid) < Math.abs(rows[r][b].y - mid) ? i : b), 0);
      rows[o].push(...rows[r].splice(k, 1));
    }
    rows.forEach((row, r) => {
      const lines = Math.max(1, Math.ceil(need(row) / span)), sorted = row.sort((a, b) => a.x - b.x);
      for (let line = 0; line < lines; line++) {
        const R = sorted.filter((_, i) => i % lines === line);
        R.forEach((q) => { q.tx = q.x; });
        for (let k = 0; k < 24; k++) {
          for (let i = 1; i < R.length; i++) { const push = (R[i - 1].w + R[i].w) / 2 + gap - (R[i].tx - R[i - 1].tx); if (push > 0) { R[i - 1].tx -= push / 2; R[i].tx += push / 2; } }
          for (const q of R) q.tx = Math.max(left + q.w / 2, Math.min(right - q.w / 2, q.tx));
        }
        const y = r === 0 ? Math.max(view.safe.t * 0.36 + size * (lines - 1) * 1.25, top - size * 1.9) : Math.min(view.h - view.floor - view.safe.b * 0.36 - size * (lines - 1) * 1.25, bottom + size * 1.9);
        R.forEach((q) => { q.ty = y + (r === 0 ? -1 : 1) * line * size * 1.25; });
      }
    });
    const jump = 1 - Math.exp(-Math.max(0.016, this.step || 0) * 15);
    for (const q of L) {
      let s = this.labelPos.get(q.l.key);
      if (!s || calm || this.fresh) { s = { x: q.tx, y: q.ty, a: s && !this.fresh ? s.a : this.fresh ? 1 : 0 }; this.labelPos.set(q.l.key, s); }
      s.x = lerp(s.x, q.tx, jump); s.y = lerp(s.y, q.ty, jump); s.a = lerp(s.a, 1, 0.2); s.seen = this.frameNo;
      if (Math.abs(s.x - q.tx) + Math.abs(s.y - q.ty) > 0.4 || s.a < 0.98) this.dirty = Math.max(this.dirty, 2);
      const strong = this.spot === q.l || (this.at(this.p)[0].focus.size > 0 && q.lit > 0.6);
      const below = s.y > q.y, color = strong ? this.colors.accent : this.colors.ink;
      c.globalAlpha = s.a * Math.min(1, q.l.it.shown * 1.4) * (0.34 + 0.66 * q.lit);
      c.strokeStyle = color; c.fillStyle = color; c.lineWidth = view.rec ? 2 : 1.5; c.lineCap = 'round';
      c.beginPath(); c.moveTo(s.x, s.y + (below ? -size * 0.62 : size * 0.62)); c.lineTo(q.x, q.y); c.stroke();
      c.beginPath(); c.arc(q.x, q.y, view.rec ? 4 : 2.8, 0, 7); c.fill();
      c.lineJoin = 'round'; c.lineWidth = size * 0.32; c.strokeStyle = `rgb(${this.colors.paper.map((v) => Math.round(v * 255))})`;
      c.strokeText(q.l.text, s.x - q.w / 2, s.y); c.fillText(q.l.text, s.x - q.w / 2, s.y);
      this.hits.push({ l: q.l, x0: s.x - q.w / 2 - 8, x1: s.x + q.w / 2 + 8, y0: s.y - size, y1: s.y + size });
    }
    for (const [k, s] of this.labelPos) if (s.seen !== this.frameNo) this.labelPos.delete(k);
    this.fresh = false; c.globalAlpha = 1;
  }

  // ---- Time ----

  tick(now) {
    const real = (now - this.last) / 1000, dt = Math.min(0.05, real); this.last = now; this.step = Math.min(0.5, real); this.frameNo = (this.frameNo || 0) + 1;
    if (this.dirty > 0 && !this.rec) this.pace(real);
    if (this.playing) this.advance(Math.min(0.5, real)); // lesson time follows the clock, not the frame rate
    if (this.swing > 0 && !this.grab) { this.swing = Math.max(0, this.swing - dt / 1.6); this.orbit.yaw = -26 * this.swing ** 3; this.dirty = 2; }
    if (this.live || this.playing || this.grab) this.dirty = Math.max(this.dirty, 1);
    if (this.live && !document.hidden) {
      this.clock += dt;
      const [A, B, t] = this.at(this.p);
      for (const it of this.items) { const s = lerp(A.state.get(it.o.id).spin, B.state.get(it.o.id).spin, t); if (s) this.angles.set(it.o.id, ((this.angles.get(it.o.id) || 0) + s * dt) % 360); }
    }
    // An open card pushes the model up instead of covering it.
    const room = $('card').hidden ? 0 : $('card').offsetHeight + 12, v = this.view;
    if (Math.abs(v.floor - room) > 0.5) { v.floor = calm ? room : lerp(v.floor, room, 1 - Math.exp(-dt * 11)); this.dirty = Math.max(this.dirty, 2); }
    if (this.dirty > 0) { this.dirty--; this.render(this.rec ? this.rec.view : this.view); if (this.rec) this.rec.frame(); }
    requestAnimationFrame((t) => this.tick(t));
  }

  // Slow graphics get fewer pixels, so turning the model stays smooth.
  pace(real) {
    this.slow = real > 0.045 && real < 1 ? (this.slow || 0) + 1 : Math.max(0, (this.slow || 0) - 0.5);
    if (this.slow > 14 && this.view.dpr > 0.75) { this.slow = 0; this.maxDpr = Math.max(0.75, this.view.dpr * 0.72); this.resize(); }
  }

  readTime(i) { const s = this.lesson.steps[i]; return Math.max(3.2, `${s.title} ${s.say}`.split(/\s+/).length * 0.36 + 0.8); }

  advance(dt) {
    const P = this.playing;
    if (P.move < 1) {
      P.move = calm ? 1 : Math.min(1, P.move + dt / 2.1);
      this.setTime(lerp(P.from, P.step, ease(P.move)));
      if (P.move === 1) this.setTime(P.step);
      return;
    }
    P.hold += dt;
    if (P.hold < P.need || (P.speaking && P.hold < P.need * 3)) return;
    if (P.step >= this.frames.length - 1) { this.stop(); if (this.rec) this.rec.finish(); return; }
    this.playFrom(P.step + 1);
  }

  playFrom(step) {
    const same = Math.abs(this.p - step) < 0.01;
    this.playing = { from: this.p, step, move: same ? 1 : 0, hold: 0, need: this.voice && !this.rec ? 2.2 : this.readTime(step) };
    if (!this.rec) { Object.assign(this.orbit, { yaw: this.orbit.yaw * 0.5, pitch: this.orbit.pitch * 0.5 }); this.speak(step); }
    this.showStep(step); this.paintPlay();
  }

  toggle() {
    if (this.playing) { this.stop(); return; }
    const n = this.frames.length - 1, here = Math.round(this.p);
    this.endQuiz(); this.clearSpot();
    if (here >= n && n > 0) this.setTime(0);
    this.playFrom(here >= n ? 0 : here);
  }

  stop() { this.playing = null; if (this.voice) speechSynthesis.cancel(); this.paintPlay(); }

  goto(step, talk) {
    this.stop(); this.clearSpot();
    const go = Math.max(0, Math.min(this.frames.length - 1, step));
    this.showStep(go);
    if (Math.abs(this.p - go) < 0.01 || calm || !this.view) { this.setTime(go); if (talk) this.speak(go); return; }
    this.playing = { from: this.p, step: go, move: 0, hold: 0, need: 0, once: true };
    if (talk) this.speak(go);
    const watch = () => { if (!this.playing?.once) return; if (this.playing.move >= 1) { this.playing = null; this.paintPlay(); } else requestAnimationFrame(watch); };
    requestAnimationFrame(watch);
  }

  setTime(p) { this.p = p; this.dirty = 3; $('time').value = p; $('track').style.setProperty('--at', `${(p / Math.max(1, this.frames.length - 1)) * 100}%`); }

  speak(i) {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    if (!this.voice || this.rec) return;
    const s = this.lesson.steps[i], me = this.playing;
    const parts = (s.say || s.title).match(/[^.!?।。]+[.!?।。]*/g) || [];
    if (!parts.length || !speechSynthesis.getVoices().length) { if (me) me.need = this.readTime(i); return; }
    if (me) me.speaking = true;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(this.lesson.lang.toLowerCase().slice(0, 2)) && (v.localService || v.default));
    parts.forEach((text, k) => {
      const u = new SpeechSynthesisUtterance(text.trim()); u.lang = this.lesson.lang; if (voice) u.voice = voice; u.rate = 0.98;
      if (k === parts.length - 1) u.onend = u.onerror = () => { if (me) { me.speaking = false; me.need = Math.max(me.need, me.hold + 0.7); } };
      speechSynthesis.speak(u);
    });
  }

  // ---- Page ----

  buildPage() {
    const { title, summary, source, steps, lang } = this.lesson, n = steps.length;
    document.title = title; $('title').textContent = title; $('summary').textContent = summary; $('summary').hidden = !summary;
    $('rail').lang = lang;
    if (source.url || source.title) { const a = $('source'); a.hidden = false; a.textContent = `From: ${source.title || source.url.replace(/^https?:\/\/(www\.)?/, '')}`; if (source.url) a.href = source.url; }
    $('steps').replaceChildren(...steps.map((s, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), p = document.createElement('p');
      b.type = 'button'; b.textContent = s.title; b.onclick = () => { this.endQuiz(); this.goto(i, true); }; p.textContent = s.say; li.append(b, p); return li;
    }));
    const time = $('time'); time.max = Math.max(1, n - 1); time.disabled = n < 2;
    $('ticks').replaceChildren(...steps.map((_, i) => { const t = document.createElement('i'); t.style.left = `${(i / Math.max(1, n - 1)) * 100}%`; return t; }));
    const named = this.labels.filter((l) => l.about || l.text);
    $('parts').replaceChildren(...named.map((l) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = l.text; b.onclick = () => { this.endQuiz(); this.select(l); }; return b; }));
    $('partsBox').hidden = !named.length;
    $('test').hidden = named.length < 2 && !this.lesson.quiz.length;
    $('voice').hidden = !this.voice; $('voice').setAttribute('aria-pressed', 'true');
    $('save').hidden = !window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream;
  }

  showStep(i) {
    [...$('steps').children].forEach((li, k) => { li.classList.toggle('now', k === i); li.firstChild.setAttribute('aria-current', k === i ? 'step' : 'false'); });
    const li = $('steps').children[i], box = $('steps');
    if (li && box.scrollHeight > box.clientHeight) box.scrollTo({ top: li.offsetTop - box.offsetTop - 8, behavior: calm ? 'auto' : 'smooth' });
    $('time').setAttribute('aria-valuetext', this.lesson.steps[i].title);
  }

  paintPlay() { const on = !!this.playing && !this.playing.once; $('play').classList.toggle('on', on); $('playWord').textContent = on ? 'Pause' : 'Play'; }

  theme(name) { this.themeName = name; this.colors = THEMES[name]; document.documentElement.dataset.theme = name; $('mode').textContent = name === 'day' ? 'Dark' : 'Light'; this.dirty = 2; }

  resize() {
    const box = $('stage').getBoundingClientRect(), w = Math.max(200, box.width), h = Math.max(200, box.height), small = w < 560;
    this.view = { w, h, floor: this.view?.floor || 0, dpr: Math.min(this.maxDpr || 2, window.devicePixelRatio || 1), safe: { l: small ? 18 : 48, r: small ? 18 : 48, t: small ? 62 : 92, b: small ? 62 : 92 } };
    this.dirty = 3; this.fresh = true;
  }

  listen() {
    new ResizeObserver(() => this.resize()).observe($('stage'));
    $('play').onclick = () => this.toggle();
    $('time').oninput = (e) => { this.stop(); this.endQuiz(); this.clearSpot(); this.setTime(+e.target.value); this.showStep(Math.round(this.p)); };
    $('voice').onclick = () => { this.voice = !this.voice; $('voice').setAttribute('aria-pressed', this.voice); if (!this.voice) speechSynthesis.cancel(); else if (this.playing) this.speak(this.playing.step); };
    $('mode').onclick = () => this.theme(this.themeName === 'day' ? 'night' : 'day');
    $('reset').onclick = () => { this.orbit = { yaw: 0, pitch: 0, zoom: 1 }; $('reset').hidden = true; this.dirty = 3; };
    $('test').onclick = () => (this.quiz ? this.endQuiz() : this.startQuiz());
    $('save').onclick = () => (this.rec ? this.rec.cancel() : this.record());
    $('cardClose').onclick = () => { this.endQuiz(); this.clearSpot(); };
    addEventListener('keydown', (e) => {
      if (e.target.closest('button, input, textarea, a, summary')) return;
      if (e.key === ' ') { e.preventDefault(); this.toggle(); }
      if (e.key === 'ArrowRight') this.goto(Math.round(this.p) + 1, true);
      if (e.key === 'ArrowLeft') this.goto(Math.round(this.p) - 1, true);
      if (e.key === 'Escape') { this.endQuiz(); this.clearSpot(); }
    });
    const el = $('ink'), fingers = new Map();
    let moved = 0, pinch = 0;
    const turned = () => { $('reset').hidden = false; this.swing = 0; this.dirty = 3; };
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; this.grab = true; pinch = 0; });
    el.addEventListener('pointermove', (e) => {
      const from = fingers.get(e.pointerId);
      if (!from) { if (e.pointerType === 'mouse') el.style.cursor = this.labelAt(e.offsetX, e.offsetY) ? 'pointer' : 'grab'; return; }
      const dx = e.clientX - from[0], dy = e.clientY - from[1]; fingers.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
      if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(d / pinch); pinch = d; turned(); return; }
      if (moved < 5) return;
      this.orbit.yaw -= dx * 0.38; this.orbit.pitch = Math.max(-110, Math.min(110, this.orbit.pitch + dy * 0.3)); turned();
    });
    const up = (e) => { if (!fingers.delete(e.pointerId)) return; pinch = 0; this.grab = fingers.size > 0; if (e.type === 'pointerup' && moved < 5) this.tap(e.offsetX, e.offsetY); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0014)); turned(); }, { passive: false });
  }

  zoom(by) { this.orbit.zoom = Math.max(0.5, Math.min(5, this.orbit.zoom * by)); }

  // ---- Parts ----

  labelAt(x, y) { return (this.hits || []).find((h) => x > h.x0 && x < h.x1 && y > h.y0 && y < h.y1)?.l; }

  partAt(x, y, glass) {
    const w = Math.round(this.view.w), h = Math.round(this.view.h);
    const hit = this.gl.parts(this.drawn, this.cam, w, h, glass, Math.round(x), Math.round(h - y), 1, 1);
    this.dirty = 2;
    if (!hit[0]) return null;
    const it = this.drawn[hit[0] - 1];
    for (let q = it; q; q = q.up) { const own = this.labels.filter((l) => l.it === q); const l = own.find((k) => k.layer === hit[1] && q === it) || own.find((k) => k.layer < 0) || (q !== it ? own[0] : null); if (l) return l; }
    return null;
  }

  // A fingertip is wider than a pixel: near enough to the part counts.
  near(l, x, y) {
    const w = Math.round(this.view.w), h = Math.round(this.view.h), r = 14, n = r * 2 + 1, i = this.drawn.indexOf(l.it) + 1;
    const px = this.gl.parts(this.drawn, this.cam, w, h, l.it.glass, Math.round(x) - r, Math.round(h - y) - r, n, n);
    this.dirty = 2;
    for (let k = 0; k < px.length; k += 4) if (px[k] === i && (l.layer < 0 || !l.it.o.layers || px[k + 1] === l.layer)) return true;
    return false;
  }

  tap(x, y) {
    // Glass is see-through to a tap as well: what is inside wins, then the glass itself.
    const inside = this.partAt(x, y, false), glass = this.partAt(x, y, true);
    if (this.quiz) { const want = this.quiz.items[this.quiz.k]?.find; this.quizTap(want && this.near(want, x, y) ? want : inside || glass); return; }
    const l = this.labelAt(x, y) || inside || glass;
    if (l && l !== this.spot) this.select(l); else this.clearSpot();
  }

  select(l) { if (this.playing) this.stop(); this.spot = l; this.dirty = 3; this.card(l.text, l.about || 'No note for this part.'); if (l.it.shown < 0.35) { const k = this.frames.findIndex((f) => f.state.get(l.it.o.id).alpha > 0.5); if (k >= 0) { this.setTime(k); this.showStep(k); } } }

  clearSpot() { this.spot = null; this.dirty = 3; if (!this.quiz) $('card').hidden = true; }

  card(head, body, buttons = []) {
    $('cardHead').textContent = head; $('cardBody').textContent = body;
    $('cardButtons').replaceChildren(...buttons.map(([word, fn, cls]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = word; b.className = cls || ''; b.onclick = fn; return b; }));
    $('card').hidden = false;
  }

  // ---- Test me: find the part, then the lesson's own questions ----

  startQuiz() {
    this.stop(); this.clearSpot();
    const count = this.frames.map((f) => this.labels.filter((l) => { for (let q = l.it; q; q = q.up) if (f.state.get(q.o.id).alpha < 0.5) return false; return true; }).length);
    const where = count.lastIndexOf(Math.max(...count));
    this.setTime(where); this.showStep(where); this.fresh = true; this.render(this.view);
    const on = (l) => { for (let q = l.it; q; q = q.up) if (this.frames[where].state.get(q.o.id).alpha < 0.5) return false; return true; };
    const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((p, q) => p[0] - q[0]).map((v) => v[1]);
    const find = shuffle(this.labels.filter((l) => on(l) && !['stream', 'dots'].includes(l.it.o.shape) && (l.it.glass || l.it.shape.anchors.some((a) => (l.layer < 0 || a.part === l.layer) && this.inView(l, M4.point(l.it.matrix, V.mix(a.p, a.p2, l.it.fold)), this.view, this.cam))))).slice(0, 4).map((l) => ({ find: l }));
    this.quiz = { items: [...(find.length > 1 ? find : []), ...this.lesson.quiz], k: 0, right: 0, hideLabels: true };
    $('test').textContent = 'End test'; this.ask();
  }

  ask() {
    const Q = this.quiz, q = Q.items[Q.k];
    this.spot = null; this.dirty = 3; Q.open = true;
    if (!q) { Q.hideLabels = false; this.card(`${Q.right} of ${Q.items.length} right`, Q.right === Q.items.length ? 'You know this one.' : 'Scrub back through the steps, then try again.', [['Test me again', () => this.startQuiz()], ['Done', () => this.endQuiz()]]); return; }
    Q.hideLabels = !!q.find;
    if (q.find) this.card(`Tap the ${q.find.text}`, 'Turn the model if you need a better view.', [['Show me', () => this.quizTap(null)]]);
    else this.card(q.q, '', q.options.map((o, i) => [o, () => this.answer(i === q.answer, i === q.answer ? 'Right.' : `It is: ${q.options[q.answer]}`, q.why), 'option']));
  }

  quizTap(l) {
    const Q = this.quiz, q = Q.items[Q.k];
    if (!Q.open || !q?.find) return;
    this.spot = q.find;
    this.answer(l === q.find, l === q.find ? `Yes, that is the ${q.find.text}.` : l ? `That was the ${l.text}. This is the ${q.find.text}.` : `This is the ${q.find.text}.`, q.find.about);
  }

  answer(ok, head, body) { const Q = this.quiz; Q.open = false; if (ok) Q.right++; Q.k++; this.dirty = 3; this.card(head, body || '', [[Q.k < Q.items.length ? 'Next' : 'See score', () => this.ask()]]); }

  endQuiz() { if (!this.quiz) return; this.quiz = null; $('test').textContent = 'Test me'; $('card').hidden = true; this.clearSpot(); }

  // ---- Save video: plays the lesson once into a 1080p recording with captions ----

  record() {
    const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return;
    this.stop(); this.endQuiz(); this.clearSpot(); this.orbit = { yaw: 0, pitch: 0, zoom: 1 }; this.swing = 0;
    const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080;
    const c = cv.getContext('2d'), stream = cv.captureStream(30), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 9e6 }), chunks = [];
    const total = this.lesson.steps.reduce((s, _, i) => s + this.readTime(i) + (i ? 2.1 : 0), 0), began = performance.now();
    let cancelled = false;
    const done = () => { this.rec = null; this.stop(); $('save').textContent = 'Save video'; $('ink').style.visibility = $('scene').style.visibility = ''; $('busy').hidden = true; this.resize(); };
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      if (cancelled) return;
      const blob = new Blob(chunks, { type }), a = document.createElement('a'); this.video = blob;
      a.href = URL.createObjectURL(blob); a.download = `${this.lesson.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60)}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    };
    this.rec = {
      view: { w: 1920, h: 1080, dpr: 1, floor: 0, rec: true, safe: { l: 130, r: 130, t: 170, b: 270 } },
      frame: () => {
        c.drawImage($('scene'), 0, 0); c.drawImage($('ink'), 0, 0);
        const s = this.lesson.steps[this.playing ? this.playing.step : Math.round(this.p)], K = this.colors;
        c.textBaseline = 'alphabetic'; c.fillStyle = K.soft; c.font = '34px Slicebook Hand, sans-serif'; c.textAlign = 'left'; c.fillText(this.lesson.title, 64, 78);
        c.textAlign = 'center'; c.fillStyle = K.ink; c.font = '600 38px system-ui, sans-serif'; const lines = [];
        let line = '';
        for (const w of s.say.split(' ')) { if (c.measureText(`${line} ${w}`).width > 1560 && line) { lines.push(line); line = w; } else line = line ? `${line} ${w}` : w; }
        lines.push(line);
        // Long narration turns its pages as it is read.
        const pages = Math.ceil(lines.length / 2), P = this.playing, at = P ? Math.min(pages - 1, Math.floor((P.hold / P.need) * pages)) : pages - 1;
        lines.slice(at * 2, at * 2 + 2).forEach((l, i) => c.fillText(l, 960, 940 + i * 54));
        $('busyWord').textContent = `Recording: ${Math.min(Math.round((performance.now() - began) / 1000), Math.round(total))} of about ${Math.round(total)} seconds. Keep this tab open.`;
      },
      finish: () => { rec.stop(); done(); }, cancel: () => { cancelled = true; rec.stop(); done(); },
    };
    $('save').textContent = 'Stop recording'; $('busy').hidden = false; $('ink').style.visibility = $('scene').style.visibility = 'hidden';
    this.fresh = true; this.setTime(0); this.render(this.rec.view); this.rec.frame(); rec.start(1000); this.playFrom(0);
  }
}

// ---- Opening: a built lesson starts at once; an empty player asks for one ----

function openLesson(raw) {
  const { lesson, errors } = normalizeLesson(typeof raw === 'string' ? extractJson(raw) : raw);
  if (errors.length) throw new Error(errors.join(' '));
  $('paste').hidden = true; $('app').hidden = false;
  window.slicebook = new Player(lesson);
}

async function start() {
  const raw = $('lesson').textContent.trim();
  try { await document.fonts.load('20px "Slicebook Hand"'); } catch { /* the fallback font will do */ }
  const fail = (e) => { $('app').hidden = true; $('paste').hidden = false; $('pasteError').textContent = e.message; $('pasteError').hidden = false; };
  $('copyAsk').onclick = async () => {
    const focus = $('focus').value.replace(/\s+/g, ' ').trim().slice(0, 600), ask = $('ask');
    const words = ask.textContent.trim().replace('\n', focus ? `\nFocus on: ${focus}\n` : '\n');
    try { await navigator.clipboard.writeText(words); $('copyAsk').textContent = 'Copied'; setTimeout(() => { $('copyAsk').textContent = 'Copy the question'; }, 2500); } catch {
      ask.textContent = words; ask.hidden = false; getSelection().selectAllChildren(ask); $('copyAsk').textContent = 'Press Ctrl+C or ⌘C to copy';
    }
  };
  $('pasteOpen').onclick = () => { try { openLesson($('pasteText').value); } catch (e) { fail(e); } };
  if (raw) { try { openLesson(raw); } catch (e) { fail(e); } } else { $('app').hidden = true; $('paste').hidden = false; }
}
start();

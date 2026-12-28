// Geometry. Every shape becomes triangles, ink edges and label anchors.
// Vertices carry two positions, "before" and "after", so a part can fold or bend on screen.
// Vertex: position, normal, position after, normal after, colour, layer number = 16 floats.
// Edge:   a, b, a after, b after, which end, which side, layer number = 15 floats.

const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// Repeatable noise, so a mountain looks the same every time the lesson opens.
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

class Mesh {
  constructor() { this.verts = []; this.edges = []; this.anchors = []; this.lo = [1e9, 1e9, 1e9]; this.hi = [-1e9, -1e9, -1e9]; this.place = null; }

  grow(p) { for (let i = 0; i < 3; i++) { if (p[i] < this.lo[i]) this.lo[i] = p[i]; if (p[i] > this.hi[i]) this.hi[i] = p[i]; } }

  vert(p, n, p2, n2, c, part) {
    if (this.place) { p = this.place(p); p2 = this.place(p2); n = this.place(n, true); n2 = this.place(n2, true); }
    this.grow(p); this.grow(p2);
    this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], p2[0], p2[1], p2[2], n2[0], n2[1], n2[2], c[0], c[1], c[2], part);
  }

  // Flat triangle: one normal for the whole face.
  tri(a, b, c, col, part = 0, a2 = a, b2 = b, c2 = c) {
    const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    const n2 = V.norm(V.cross(V.sub(b2, a2), V.sub(c2, a2)));
    this.vert(a, n, a2, n2, col, part); this.vert(b, n, b2, n2, col, part); this.vert(c, n, c2, n2, col, part);
  }

  quad(a, b, c, d, col, part = 0, a2 = a, b2 = b, c2 = c, d2 = d) {
    this.tri(a, b, c, col, part, a2, b2, c2); this.tri(a, c, d, col, part, a2, c2, d2);
  }

  // Curved patch: a grid of points with their own normals.
  patch(nu, nv, at, col, part = 0) {
    const g = [];
    for (let i = 0; i <= nu; i++) { g.push([]); for (let j = 0; j <= nv; j++) g[i].push(at(i / nu, j / nv)); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const q = [g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) this.vert(q[k][0], q[k][1], q[k][0], q[k][1], col, part);
    }
  }

  edge(a, b, part = 0, a2 = a, b2 = b) {
    if (this.place) { a = this.place(a); b = this.place(b); a2 = this.place(a2); b2 = this.place(b2); }
    for (const [end, side] of [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]]) this.edges.push(...a, ...b, ...a2, ...b2, end, side, part);
  }

  line(pts, part = 0, closed = false, pts2 = pts) {
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) this.edge(pts[i], pts[(i + 1) % n], part, pts2[i], pts2[(i + 1) % n]);
  }

  anchor(p, n, part = 0, p2 = p) {
    if (this.place) { p = this.place(p); p2 = this.place(p2); n = this.place(n, true); }
    this.anchors.push({ p, p2, n, part });
  }
}

// Laying a part on its side keeps its cut-out facing up and towards the viewer.
const AXIS_TURN = { x: (p) => [p[1], p[2], p[0]], y: (p) => p, z: (p) => [p[2], p[0], p[1]] };

function layerBands(o) {
  const ls = o.layers || [{ color: o.color, thick: 1 }];
  const sum = ls.reduce((a, l) => a + l.thick, 0);
  let acc = 0;
  return ls.map((l, i) => { const from = acc / sum; acc += l.thick; return { from, to: acc / sum, col: rgb(l.color), part: i }; });
}

function smoothPath(pts, per = 14) {
  if (pts.length < 3) return pts.length === 2 ? Array.from({ length: 9 }, (_, i) => V.mix(pts[0], pts[1], i / 8)) : pts;
  const out = [];
  const closed = V.len(V.sub(pts[0], pts[pts.length - 1])) < 1e-4;
  const n = pts.length;
  const get = (i) => (closed ? pts[(i + n - 1) % (n - 1)] : i < 0 ? V.sub(V.mul(pts[0], 2), pts[1]) : i >= n ? V.sub(V.mul(pts[n - 1], 2), pts[n - 2]) : pts[i]);
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)));
    }
  }
  out.push(pts[n - 1]);
  return out;
}

// A round tube along a line. The frame is carried along the curve so the tube never twists.
function sweep(m, pts, radius, col, part = 0, sides = 12, caps = true) {
  let t = V.norm(V.sub(pts[1], pts[0]));
  let u = V.norm(V.cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const rings = pts.map((p, i) => {
    const next = V.norm(V.sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]));
    u = V.norm(V.sub(u, V.mul(next, V.dot(u, next)))); t = next;
    const w = V.cross(t, u), r = typeof radius === 'function' ? radius(i / (pts.length - 1)) : radius;
    return Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2, n = V.add(V.mul(u, Math.cos(a)), V.mul(w, Math.sin(a)));
      return [V.add(p, V.mul(n, r)), n];
    });
  });
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) {
    const q = [rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]];
    for (const j of [0, 1, 2, 0, 2, 3]) m.vert(q[j][0], q[j][1], q[j][0], q[j][1], col, part);
  }
  if (caps) for (const [ring, p, flip] of [[rings[0], pts[0], 1], [rings[rings.length - 1], pts[pts.length - 1], 0]]) {
    for (let k = 0; k < sides; k++) flip ? m.tri(p, ring[k + 1][0], ring[k][0], col, part) : m.tri(p, ring[k][0], ring[k + 1][0], col, part);
    m.line(ring.map((r) => r[0]), part);
  }
  for (const f of [0.5, 0.25, 0.75]) {
    const i = Math.round(f * (pts.length - 1));
    for (const k of [0, 1, 2, 3].map((q) => Math.round((q * sides) / 4))) m.anchor(rings[i][k][0], rings[i][k][1], part);
  }
}

function arrowHead(m, pts, r, col) {
  const end = pts[pts.length - 1], dir = V.norm(V.sub(end, pts[Math.max(0, pts.length - 3)]));
  const total = pts.slice(1).reduce((a, p, i) => a + V.len(V.sub(p, pts[i])), 0);
  const headLen = Math.min(r * 5, total * 0.45);
  const neck = V.sub(end, V.mul(dir, headLen));
  const body = pts.filter((p) => V.dot(V.sub(p, neck), dir) < 0);
  sweep(m, body.length ? [...body, neck] : [pts[0], neck], r, col);
  sweep(m, [neck, end], (t) => (1 - t) * r * 2.4 + 1e-4, col, 0, 18);
}

function triangulate(poly) {
  const area = poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  let idx = poly.map((_, i) => i);
  if (area < 0) idx.reverse();
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 4000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const [ia, ib, ic] = [idx[(i + idx.length - 1) % idx.length], idx[i], idx[(i + 1) % idx.length]];
      const [a, b, c] = [poly[ia], poly[ib], poly[ic]];
      if (side(a, b, c) <= 1e-9) continue;
      if (idx.some((k) => k !== ia && k !== ib && k !== ic && side(a, b, poly[k]) >= 0 && side(b, c, poly[k]) >= 0 && side(c, a, poly[k]) >= 0)) continue;
      out.push([ia, ib, ic]); idx.splice(i, 1); clipped = true; break;
    }
    if (!clipped) idx.splice(0, 1);
  }
  if (idx.length === 3) out.push(idx);
  return { tris: out, ccw: area >= 0 };
}

function resample(poly, n) {
  const cum = [0];
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  return Array.from({ length: n }, (_, k) => {
    const d = (k / n) * cum[poly.length];
    let i = 0; while (i < poly.length - 1 && cum[i + 1] < d) i++;
    const t = (d - cum[i]) / (cum[i + 1] - cum[i] || 1), a = poly[i], b = poly[(i + 1) % poly.length];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  });
}

const BUILD = {
  group() {},

  block(m, o) {
    const [w, h, d] = o.size.map((v) => v / 2);
    const corner = (x, y, z) => [x * w, y, z * d];
    for (const b of layerBands(o)) {
      const top = h - b.from * 2 * h, bot = h - b.to * 2 * h, c = b.col, p = b.part;
      const T = [corner(-1, top, 1), corner(1, top, 1), corner(1, top, -1), corner(-1, top, -1)];
      const B = [corner(-1, bot, 1), corner(1, bot, 1), corner(1, bot, -1), corner(-1, bot, -1)];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; m.quad(B[i], B[j], T[j], T[i], c, p); m.edge(B[i], T[i], p); }
      if (b.from === 0) { m.quad(T[0], T[1], T[2], T[3], c, p); m.anchor([0, top, 0], [0, 1, 0], p); m.anchor([w * 0.6, top, 0], [0.3, 1, 0], p); }
      if (b.to > 0.999) m.quad(B[3], B[2], B[1], B[0], c, p);
      m.line(T, p, true); m.line(B, p, true);
      const y = (top + bot) / 2;
      m.anchor([0, y, d], [0, 0, 1], p); m.anchor([w, y, 0], [1, 0, 0], p); m.anchor([-w, y, 0], [-1, 0, 0], p); m.anchor([0, y, -d], [0, 0, -1], p);
    }
  },

  // A block of ground with a height line. Its layers bend with the surface and show on the cut faces.
  terrain(m, o) {
    const [w, , d] = o.size, nx = 46, nz = 16;
    const read = (prof, u) => { const x = u * (prof.length - 1), i = Math.min(prof.length - 2, Math.floor(x)); let t = x - i; t = t * t * (3 - 2 * t); return prof[i] + (prof[i + 1] - prof[i]) * t; };
    const surface = (prof, floor) => {
      const low = Math.min(...prof), span = Math.max(...prof) - low;
      const relief = span > 1e-3 ? span : 0;
      return {
        steep: (u) => (relief ? Math.max(0, (read(prof, u) - low) / relief) : 0),
        height: (u, v) => {
          const s = relief ? Math.max(0, (read(prof, u) - low) / relief) : 0;
          const ridge = 1 - Math.abs(2 * noise(u * 9 + 3.1, v * 4.2 + 7.7) - 1), fine = noise(u * 23 + 1.3, v * 11 + 4.1) - 0.5;
          return Math.max(0.03, read(prof, u) + o.rough * relief * s * ((ridge - 0.62) * 0.75 + fine * 0.35) + o.rough * 0.03 * fine);
        },
        floor: (u) => (floor ? read(floor, u) : 0),
      };
    };
    const A = surface(o.profile, o.floor), B = o.profile2 || o.floor2 ? surface(o.profile2 || o.profile, o.floor2 || o.floor) : A;
    const bands = layerBands(o);
    const depthAt = (S, u, v, f) => {
      const F = S.floor(u), H = Math.max(0.02, S.height(u, v) - F);
      if (f <= 0) return F + H; if (f >= 0.999) return F;
      const bend = Math.sin(u * 34 + f * 2.2) * S.steep(u) * Math.sin(f * Math.PI) * 0.13 * H;
      return F + Math.max(0.01, Math.min(H * 0.985, H * (1 - f) + bend));
    };
    const P = (S, i, j, f) => { const u = i / nx, v = j / nz; return [(u - 0.5) * w, depthAt(S, u, v, f), (v - 0.5) * d]; };
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const a = P(A, i, j, 0), b = P(A, i, j + 1, 0), c = P(A, i + 1, j + 1, 0), e = P(A, i + 1, j, 0);
      const a2 = P(B, i, j, 0), b2 = P(B, i, j + 1, 0), c2 = P(B, i + 1, j + 1, 0), e2 = P(B, i + 1, j, 0);
      m.tri(a, b, c, bands[0].col, 0, a2, b2, c2);
      m.tri(a, c, e, bands[0].col, 0, a2, c2, e2);
    }
    for (const b of bands) {
      for (const [j, flip] of [[nz, false], [0, true]]) {
        for (let i = 0; i < nx; i++) {
          const q = [P(A, i, j, b.to), P(A, i + 1, j, b.to), P(A, i + 1, j, b.from), P(A, i, j, b.from)];
          const q2 = [P(B, i, j, b.to), P(B, i + 1, j, b.to), P(B, i + 1, j, b.from), P(B, i, j, b.from)];
          if (flip) { q.reverse(); q2.reverse(); }
          m.quad(...q, b.col, b.part, ...q2);
        }
        for (const f of [b.from, b.to]) m.line(Array.from({ length: nx + 1 }, (_, i) => P(A, i, j, f)), b.part, false, Array.from({ length: nx + 1 }, (_, i) => P(B, i, j, f)));
      }
      for (const [i, flip] of [[0, false], [nx, true]]) {
        for (let j = 0; j < nz; j++) {
          const q = [P(A, i, j, b.to), P(A, i, j + 1, b.to), P(A, i, j + 1, b.from), P(A, i, j, b.from)];
          const q2 = [P(B, i, j, b.to), P(B, i, j + 1, b.to), P(B, i, j + 1, b.from), P(B, i, j, b.from)];
          if (flip) { q.reverse(); q2.reverse(); }
          m.quad(...q, b.col, b.part, ...q2);
        }
        for (const f of [b.from, b.to]) m.line(Array.from({ length: nz + 1 }, (_, j) => P(A, i, j, f)), b.part, false, Array.from({ length: nz + 1 }, (_, j) => P(B, i, j, f)));
        for (const j of [0, nz]) m.edge(P(A, i, j, b.from), P(A, i, j, b.to), b.part, P(B, i, j, b.from), P(B, i, j, b.to));
      }
      const peak = o.profile2 || o.profile, top = peak.indexOf(Math.max(...peak)) / (peak.length - 1);
      const mid = (b.from + b.to) / 2, ui = Math.round(Math.min(0.92, Math.max(0.08, top)) * nx);
      const ref = b.from === 0 && bands.length === 1 ? 0.5 : mid;
      for (const [i, j, n] of [[ui, nz, [0, 0, 1]], [ui, 0, [0, 0, -1]], [0, nz / 2, [-1, 0, 0]], [nx, nz / 2, [1, 0, 0]]]) m.anchor(P(A, i, j, ref), n, b.part, P(B, i, j, ref));
      if (b.from === 0) m.anchor(P(A, ui, nz / 2, 0), [0, 1.3, 0.4], 0, P(B, ui, nz / 2, 0));
    }
    const last = bands[bands.length - 1];
    for (let i = 0; i < nx; i++) m.quad(P(A, i, 0, 1), P(A, i + 1, 0, 1), P(A, i + 1, nz, 1), P(A, i, nz, 1), last.col, last.part, P(B, i, 0, 1), P(B, i + 1, 0, 1), P(B, i + 1, nz, 1), P(B, i, nz, 1));
  },

  slab(m, o) {
    const soften = (poly) => {
      if (!o.round) return poly;
      const closed = smoothPath([...poly, poly[0]].map((p) => [p[0], p[1], 0]), 8);
      return closed.slice(0, -1).map((p) => [p[0], p[1]]);
    };
    let A = soften(o.outline), B = o.outline2 ? soften(o.outline2) : A;
    if (A.length !== B.length) { const n = Math.max(A.length, B.length, 48); A = resample(A, n); B = resample(B, n); }
    const z = o.depth / 2, col = rgb(o.color), n = A.length;
    const F = (p, s) => [p[0], p[1], s * z];
    const { tris, ccw } = triangulate(A);
    for (const [a, b, c] of tris) {
      m.tri(F(A[a], 1), F(A[b], 1), F(A[c], 1), col, 0, F(B[a], 1), F(B[b], 1), F(B[c], 1));
      m.tri(F(A[c], -1), F(A[b], -1), F(A[a], -1), col, 0, F(B[c], -1), F(B[b], -1), F(B[a], -1));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [s, t] = ccw ? [i, j] : [j, i];
      m.quad(F(A[s], 1), F(A[s], -1), F(A[t], -1), F(A[t], 1), col, 0, F(B[s], 1), F(B[s], -1), F(B[t], -1), F(B[t], 1));
      const h = (i + n - 1) % n, v1 = V.norm([A[i][0] - A[h][0], A[i][1] - A[h][1], 0]), v2 = V.norm([A[j][0] - A[i][0], A[j][1] - A[i][1], 0]);
      if (V.dot(v1, v2) < 0.85) m.edge(F(A[i], 1), F(A[i], -1), 0, F(B[i], 1), F(B[i], -1));
    }
    for (const s of [1, -1]) m.line(A.map((p) => F(p, s)), 0, true, B.map((p) => F(p, s)));
    // Labels sit on the biggest triangles, which are always inside the outline.
    const size = ([a, b, c]) => Math.abs((A[b][0] - A[a][0]) * (A[c][1] - A[a][1]) - (A[b][1] - A[a][1]) * (A[c][0] - A[a][0]));
    for (const t of tris.slice().sort((p, q) => size(q) - size(p)).slice(0, 2)) {
      const mid = (P) => [0, 1].map((k) => (P[t[0]][k] + P[t[1]][k] + P[t[2]][k]) / 3);
      for (const s of [1, -1]) m.anchor(F(mid(A), s), [0, 0, s], 0, F(mid(B), s));
    }
  },

  ball(m, o) {
    const bands = layerBands(o), span = o.cut ? Math.PI * 1.5 : Math.PI * 2;
    const at = (r, a, b) => [r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)];
    const start = Math.PI / 2;
    m.patch(o.cut ? 42 : 56, 28, (u, v) => { const n = at(1, start + u * span, v * Math.PI); return [V.mul(n, o.r), n]; }, bands[0].col, 0);
    if (o.cut) {
      // The two cut faces: half-discs, one ring per layer.
      for (const [ang, nrm] of [[start, [1, 0, 0]], [start + span, [0, 0, 1]]]) {
        for (const b of bands) {
          const r1 = o.r * (1 - b.from), r0 = b.to > 0.999 ? 0 : o.r * (1 - b.to), k = 40;
          for (let i = 0; i < k; i++) {
            const t0 = (i / k) * Math.PI, t1 = ((i + 1) / k) * Math.PI;
            const q = [at(r0, ang, t0), at(r1, ang, t0), at(r1, ang, t1), at(r0, ang, t1)];
            const face = V.dot(V.cross(V.sub(q[1], q[0]), V.sub(q[2], q[0])), nrm) > 0 ? q : q.reverse();
            m.quad(...face, b.col, b.part);
          }
          m.line(Array.from({ length: k + 1 }, (_, i) => at(r1, ang, (i / k) * Math.PI)), b.part);
          const mid = b.to > 0.999 ? r1 * 0.45 : (r0 + r1) / 2;
          for (const t of [0.5, 0.36, 0.64]) m.anchor(at(mid, ang, t * Math.PI), nrm, b.part);
        }
      }
      m.edge([0, o.r, 0], [0, -o.r, 0], bands.length - 1);
    } else for (const b of bands) for (let i = 0; i < 8; i++) for (const t of [0.35, 0.6]) { const n = at(1, (i / 8) * Math.PI * 2, t * Math.PI); m.anchor(V.mul(n, o.r), n, b.part); }
  },

  cylinder(m, o) {
    const bands = layerBands(o), h = o.h / 2, span = o.cut ? Math.PI * 1.5 : Math.PI * 2, start = Math.PI / 2, k = o.cut ? 42 : 56;
    const R = (y, f) => (y > 0 ? o.r2 : o.r) * (1 - f * (1 - o.hole));
    const at = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
    const lean = V.norm([o.h, o.r - o.r2, 0]);
    const wall = (f, inward, col, part) => m.patch(k, 1, (u, v) => {
      const a = start + u * span, y = inward ? (v - 0.5) * o.h : (0.5 - v) * o.h, s = inward ? -1 : 1;
      return [at(R(y, f), a, y), [s * lean[0] * Math.cos(a), s * lean[1], s * lean[0] * Math.sin(a)]];
    }, col, part);
    wall(0, false, bands[0].col, 0);
    if (o.hole > 0) wall(1, true, bands[bands.length - 1].col, bands.length - 1);
    for (const b of bands) {
      for (const s of [1, -1]) {
        const y = s * h, r1 = R(y, b.from), r0 = R(y, b.to);
        for (let i = 0; i < k; i++) {
          const a0 = start + ((i + 1) / k) * span, a1 = start + (i / k) * span;
          const q = [at(r0, a0, y), at(r1, a0, y), at(r1, a1, y), at(r0, a1, y)];
          m.quad(...(s > 0 ? q : q.reverse()), b.col, b.part);
        }
        for (const r of [r1, r0]) if (r > 1e-3) m.line(Array.from({ length: k + 1 }, (_, i) => at(r, start + (i / k) * span, y)), b.part);
        for (const a of o.cut ? [0.7, 0.9, 1.2] : [0.25, 0.75, 1.25, 1.75]) m.anchor(at((r0 + r1) / 2, start + a * Math.PI, y), [0, s * 0.9, 0], b.part);
      }
      if (o.cut) for (const [a, nrm] of [[start, [1, 0, 0]], [start + span, [0, 0, 1]]]) {
        const q = [at(R(-h, b.to), a, -h), at(R(-h, b.from), a, -h), at(R(h, b.from), a, h), at(R(h, b.to), a, h)];
        m.line(q, b.part, true);
        m.quad(...(V.dot(V.cross(V.sub(q[1], q[0]), V.sub(q[2], q[0])), nrm) > 0 ? q : q.slice().reverse()), b.col, b.part);
        m.anchor(V.mul(V.add(V.add(q[0], q[1]), V.add(q[2], q[3])), 0.25), nrm, b.part);
      }
    }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; if (!o.cut || Math.cos(a) < 0.1 || Math.sin(a) < 0.1) m.anchor(at((o.r + o.r2) / 2, a, 0), [Math.cos(a), 0, Math.sin(a)], 0); }
  },

  ring(m, o) {
    const col = rgb(o.color);
    m.patch(64, 16, (u, v) => {
      const a = -u * Math.PI * 2, b = v * Math.PI * 2, n = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)];
      return [V.add([o.r * Math.cos(a), 0, o.r * Math.sin(a)], V.mul(n, o.thick)), n];
    }, col);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; m.anchor([(o.r + o.thick) * Math.cos(a), 0, (o.r + o.thick) * Math.sin(a)], [Math.cos(a), 0.2, Math.sin(a)]); }
  },

  helix(m, o) {
    const n = Math.ceil(o.turns * 26), col = rgb(o.color);
    const at = (t, s) => { const a = t * o.turns * Math.PI * 2 + (s / o.strands) * Math.PI * 2; return [o.r * Math.cos(a), (t - 0.5) * o.h, o.r * Math.sin(a)]; };
    for (let s = 0; s < o.strands; s++) sweep(m, Array.from({ length: n + 1 }, (_, i) => at(i / n, s)), o.thick, s ? V.mix(col, [0.12, 0.2, 0.32], 0.45) : col, 0, 10);
    if (o.strands === 2) {
      const rungs = Math.round(o.turns * 9);
      for (let i = 0; i < rungs; i++) {
        const t = (i + 0.5) / rungs, a = at(t, 0), b = at(t, 1), c = V.mix(a, b, 0.5), pair = i % 2 ? ['#edaf45', '#5b9a5f'] : ['#c8432f', '#3d78b8'];
        sweep(m, [a, c], o.thick * 0.5, rgb(pair[0]), 0, 6, false); sweep(m, [c, b], o.thick * 0.5, rgb(pair[1]), 0, 6, false);
      }
    }
  },

  gear(m, o) {
    const col = rgb(o.color), z = o.depth / 2, tooth = Math.min(o.r * 0.22, (o.r * 3.2) / o.teeth), pts = [];
    for (let i = 0; i < o.teeth; i++) for (const [f, r] of [[0, o.r - tooth], [0.22, o.r - tooth], [0.34, o.r], [0.62, o.r], [0.74, o.r - tooth]]) {
      const a = ((i + f) / o.teeth) * Math.PI * 2; pts.push([r * Math.cos(a), r * Math.sin(a), a]);
    }
    const hole = Math.max(o.hole, 0.001) * o.r, inner = pts.map((p) => [hole * Math.cos(p[2]), hole * Math.sin(p[2])]);
    const at = (p, s) => [p[0], p[1], s * z];
    pts.forEach((p, i) => {
      const j = (i + 1) % pts.length, q = pts[j], a = inner[i], b = inner[j];
      m.quad(at(a, 1), at(p, 1), at(q, 1), at(b, 1), col); m.quad(at(b, -1), at(q, -1), at(p, -1), at(a, -1), col);
      m.quad(at(p, 1), at(p, -1), at(q, -1), at(q, 1), col); m.quad(at(b, 1), at(b, -1), at(a, -1), at(a, 1), col);
      if (i % 5) m.edge(at(p, 1), at(p, -1));
    });
    for (const s of [1, -1]) {
      m.line(pts.map((p) => at(p, s)), 0, true); if (o.hole > 0) m.line(inner.map((p) => at(p, s)), 0, true);
      for (const a of [1.1, 2.6, 4.2, 5.6]) m.anchor([0.62 * o.r * Math.cos(a), 0.62 * o.r * Math.sin(a), s * z], [0, 0, s]);
    }
  },

  pipe(m, o) { sweep(m, smoothPath(o.path), o.r, rgb(o.color), 0, 14); },
  arrow(m, o) { arrowHead(m, smoothPath(o.path), o.r, rgb(o.color)); },

  // Streams and dots are one small ball drawn many times; the player moves the copies.
  stream(m, o) {
    m.patch(12, 8, (u, v) => { const a = -u * Math.PI * 2, b = v * Math.PI, n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]; return [V.mul(n, o.r), n]; }, rgb(o.color));
    const pts = smoothPath(o.path);
    for (const p of pts) m.grow(p);
    for (const f of [0.5, 0.2, 0.8]) m.anchor(pts[Math.round(f * (pts.length - 1))], [0, 0.5, 0.5]);
  },
  dots(m, o) {
    BUILD.stream(m, { ...o, path: [[0, 0, 0], [0, 0, 0]] });
    m.anchors = [];
    m.grow(o.size.map((v) => v / 2)); m.grow(o.size.map((v) => -v / 2));
    m.anchor([0, 0, 0], [0, 0.5, 0.5]); m.anchor([o.size[0] * 0.25, o.size[1] * 0.25, 0], [0, 0.5, 0.4]);
  },
};

function buildShape(o) {
  const m = new Mesh();
  const axis = AXIS_TURN[o.axis || 'y'];
  const spots = [];
  if (o.repeat?.ring) {
    for (let i = 0; i < o.repeat.ring; i++) {
      const a = (i / o.repeat.ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), R = o.repeat.radius;
      const turn = { y: (p) => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c], x: (p) => [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c], z: (p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]] }[o.repeat.axis];
      const out = o.repeat.axis === 'x' ? [0, R, 0] : [R, 0, 0];
      spots.push((p, dir) => turn(dir ? axis(p) : V.add(axis(p), out)));
    }
  } else if (o.repeat) {
    const [nx, ny, nz] = o.repeat.count, g = o.repeat.gap;
    for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) {
      const off = [(x - (nx - 1) / 2) * g[0], (y - (ny - 1) / 2) * g[1], (z - (nz - 1) / 2) * g[2]];
      spots.push((p, dir) => (dir ? axis(p) : V.add(axis(p), off)));
    }
  } else spots.push((p) => axis(p));
  for (const place of spots) { m.place = place; BUILD[o.shape](m, o); }
  if (m.lo[0] > m.hi[0]) { m.lo = [0, 0, 0]; m.hi = [0, 0, 0]; }
  return { verts: new Float32Array(m.verts), edges: new Float32Array(m.edges), anchors: m.anchors, lo: m.lo, hi: m.hi };
}

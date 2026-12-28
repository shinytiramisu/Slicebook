// The lesson format: reading it, forgiving it, and checking it.
// Used by the builder in Node and by the player in the browser, so it has no imports.

export const SHAPES = ['block', 'terrain', 'slab', 'ball', 'cylinder', 'ring', 'helix', 'gear', 'pipe', 'arrow', 'stream', 'dots', 'group'];

const SHAPE_ALIASES = {
  box: 'block', cube: 'block', cuboid: 'block', plate: 'block', plane: 'block', sheet: 'block',
  mountain: 'terrain', landscape: 'terrain', strata: 'terrain', heightmap: 'terrain',
  extrude: 'slab', polygon: 'slab', prism: 'slab', profile: 'slab',
  sphere: 'ball', planet: 'ball', orb: 'ball',
  cone: 'cylinder', disc: 'cylinder', disk: 'cylinder', rod: 'cylinder', wheel: 'cylinder', tube: 'cylinder',
  torus: 'ring', donut: 'ring', loop: 'ring',
  spiral: 'helix', spring: 'helix', coil: 'helix', dna: 'helix',
  cog: 'gear', wire: 'pipe', curve: 'pipe', path: 'pipe', line: 'pipe',
  vector: 'arrow', flow: 'stream', particles: 'dots', gas: 'dots', points: 'dots', empty: 'group',
};

export const COLORS = {
  red: '#c8432f', crimson: '#9c2a2a', rust: '#a4512d', orange: '#e58a3c', amber: '#edaf45', yellow: '#f0cf58',
  sand: '#e3c08d', tan: '#cc9d6b', brown: '#8a5a3c', earth: '#6f4a35', cream: '#f0e4c8',
  green: '#5b9a5f', leaf: '#83b559', olive: '#8c8f4a', teal: '#2f8f8b', mint: '#9ed2bd',
  blue: '#3d78b8', sky: '#86bfe0', navy: '#2c4a78', ice: '#d6ebf3', water: '#5aa5cf',
  purple: '#7d62ab', violet: '#a88ed0', pink: '#e39ab0', magenta: '#b8487f',
  white: '#f7f8f8', silver: '#c3cbd2', grey: '#929ba4', gray: '#929ba4', slate: '#5f6e7d', steel: '#8193a5', black: '#2b3038',
  gold: '#d6a53a', copper: '#bd7146', glass: '#b9dbe6',
};
const CYCLE = ['orange', 'blue', 'teal', 'red', 'amber', 'purple', 'green', 'slate'];

export const LOOKS = {
  front: [0, 10], 'front-left': [-32, 22], 'front-right': [32, 22], iso: [-38, 28],
  left: [-82, 14], right: [82, 14], back: [180, 14], top: [-18, 74], below: [-28, -18],
};

const num = (v, d) => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) ? n : d; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const text = (v, max) => (v == null ? '' : String(v)).replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const slug = (v) => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

function vec(v, d) {
  if (typeof v === 'number') return [v, v, v];
  if (v && !Array.isArray(v) && typeof v === 'object') v = [v.x, v.y, v.z];
  if (!Array.isArray(v)) return d && d.slice();
  return [0, 1, 2].map((i) => clamp(num(v[i], d ? d[i] : 0), -1000, 1000));
}

function color(v, fallback) {
  const s = String(v ?? '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + [...s.slice(1)].map((c) => c + c).join('');
  if (COLORS[s]) return COLORS[s];
  const word = s.split(/[\s_-]+/).reverse().find((w) => COLORS[w]);
  return word ? COLORS[word] : fallback;
}

// ---- Reading: notebooks wrap JSON in prose, fences, citations and curly quotes ----

export function extractJson(raw) {
  let s = String(raw ?? '').replace(/^\uFEFF/, '').replace(/\u00a0/g, ' ');
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1].includes('{')) s = fence[1];
  const start = s.indexOf('{');
  if (start < 0) throw new Error('No lesson found: the text has no { … } block in it.');
  s = s.slice(start);
  try { return JSON.parse(s.slice(0, s.lastIndexOf('}') + 1)); } catch { /* fall through to the repair pass */ }
  return JSON.parse(repair(s));
}

function repair(s) {
  let out = '';
  const stack = [], whole = []; // whole: the places where the text so far could be closed and still be valid
  let i = 0;
  const mark = () => whole.push([out, [...stack]]);
  const lastMeaning = () => { const m = out.trimEnd(); return m[m.length - 1]; };
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === '\u201c' || c === '\u201d') {
      i++;
      let str = '';
      while (i < s.length) {
        const d = s[i];
        if (d === '\\') { str += /["\\/bfnrtu]/.test(s[i + 1] || '') ? d + s[i + 1] : '\\\\'; i += /["\\/bfnrtu]/.test(s[i + 1] || '') ? 2 : 1; continue; }
        if (d === '"' || d === '\u201d' || d === '\u201c') {
          // A quote ends the string only if what follows is JSON punctuation; otherwise it is speech inside the text.
          const rest = s.slice(i + 1).replace(/^(\s*\[\d+(?:\s*[,–-]\s*\d+)*\])+/, '');
          if (/^\s*([,:}\]]|$)/.test(rest)) { i++; break; }
          str += '\\"'; i++; continue;
        }
        str += d === '\n' ? ' ' : d === '\t' ? ' ' : d === '\r' ? '' : d;
        i++;
      }
      out += '"' + str + '"';
      continue;
    }
    if (c === '[' && /["\d\]}el]/.test(lastMeaning() || '')) {
      const cite = s.slice(i).match(/^\[\d+(?:\s*[,–-]\s*\d+)*\]/);
      if (cite) { i += cite[0].length; continue; }
    }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    if (c === '}' || c === ']') {
      out = out.replace(/,\s*$/, '');
      while (stack.length && stack[stack.length - 1] !== c) out += stack.pop();
      if (!stack.length) break;
      stack.pop();
      out += c; i++;
      if (!stack.length) return out;
      mark();
      continue;
    }
    if (c === ',') mark();
    out += c; i++;
  }
  // Ran out of text: the answer was cut off. Close it at the last place where that works.
  mark();
  for (const [text, open] of whole.reverse()) {
    const closed = text + open.reverse().join('');
    try { JSON.parse(closed); return closed; } catch { /* go back a little further */ }
  }
  return out;
}

// ---- Checking: anything usable is kept, anything else is dropped with a reason ----

export function normalizeLesson(input) {
  const warnings = [];
  const errors = [];
  const src = input && input.lesson && typeof input.lesson === 'object' ? input.lesson : input || {};
  const ids = new Set();
  const objects = [];

  list(src.objects ?? src.parts ?? src.scene?.objects).slice(0, 60).forEach((o, i) => {
    if (!o || typeof o !== 'object') return;
    const asked = String(o.shape ?? o.type ?? o.kind ?? '').toLowerCase().trim();
    const shape = SHAPES.includes(asked) ? asked : SHAPE_ALIASES[asked];
    if (!shape) { warnings.push(`Object ${o.id ?? i + 1}: "${asked || 'no shape'}" is not a known shape, skipped.`); return; }
    let id = slug(o.id ?? o.name ?? o.label) || `part-${i + 1}`;
    while (ids.has(id)) id += '-2';
    const obj = {
      id, shape,
      label: text(o.label ?? '', 40), about: text(o.about ?? o.description ?? '', 400),
      at: vec(o.at ?? o.position ?? o.pos, [0, 0, 0]), turn: vec(o.turn ?? o.rotation, [0, 0, 0]),
      scale: clamp(num(o.scale, 1), 0.01, 50), spin: clamp(num(o.spin, 0), -1440, 1440),
      spinAxis: /^[xyz]$/.test(o.spinAxis) ? o.spinAxis : 'y',
      color: color(o.color ?? o.colour, COLORS[CYCLE[i % CYCLE.length]]),
      glass: o.glass === true || o.transparent === true,
      parent: o.in ?? o.parent ?? null, hidden: o.hidden === true,
    };
    if (/^[xyz]$/.test(o.axis)) obj.axis = o.axis;
    const problem = readShape(obj, o, asked);
    if (problem) { warnings.push(`Object ${id}: ${problem}, skipped.`); return; }
    ids.add(id);
    list(obj.layers).forEach((l) => { while (ids.has(l.id)) l.id += '-2'; ids.add(l.id); });
    const rep = o.repeat;
    if (rep && typeof rep === 'object') {
      const ring = clamp(Math.round(num(rep.ring, 0)), 0, 60);
      const count = vec(rep.count, [1, 1, 1]).map((n) => clamp(Math.round(n), 1, 12));
      if (ring > 1) obj.repeat = { ring, radius: num(rep.radius, 2), axis: /^[xyz]$/.test(rep.axis) ? rep.axis : 'y' };
      else if (count[0] * count[1] * count[2] > 1) obj.repeat = { count, gap: vec(rep.gap, [1, 1, 1]) };
    }
    objects.push(obj);
  });

  const byId = new Map(objects.map((o) => [o.id, o]));
  for (const o of objects) {
    o.parent = o.parent ? slug(o.parent) : null;
    const seen = new Set([o.id]);
    for (let p = o.parent; p; p = byId.get(p)?.parent && slug(byId.get(p).parent)) {
      if (!byId.has(p) || seen.has(p)) { warnings.push(`Object ${o.id}: its parent "${o.parent}" does not work, placed on its own.`); o.parent = null; break; }
      seen.add(p);
    }
  }
  if (!objects.some((o) => o.shape !== 'group')) errors.push('The lesson has no objects to draw.');

  const known = (v, where) => list(v).map(slug).filter((id) => {
    if (ids.has(id)) return true;
    if (id) warnings.push(`${where}: there is no part called "${id}".`);
    return false;
  });
  const steps = list(src.steps ?? src.scenes).slice(0, 24).filter((s) => s && typeof s === 'object').map((s, i) => {
    const where = `Step ${i + 1}`;
    const move = {};
    for (const [key, m] of Object.entries(s.move ?? s.changes ?? {})) {
      const id = slug(key);
      if (!byId.has(id)) { warnings.push(`${where}: cannot move "${key}", there is no such object.`); continue; }
      if (!m || typeof m !== 'object') continue;
      const c = {};
      if (m.at ?? m.position) c.at = vec(m.at ?? m.position, byId.get(id).at);
      if (m.turn ?? m.rotation) c.turn = vec(m.turn ?? m.rotation, byId.get(id).turn);
      if (m.scale != null) c.scale = clamp(num(m.scale, 1), 0.01, 50);
      if (m.fold ?? m.morph) c.fold = clamp(num(m.fold ?? m.morph, 0), 0, 1); else if (m.fold === 0 || m.morph === 0) c.fold = 0;
      if (m.spin != null) c.spin = clamp(num(m.spin, 0), -1440, 1440);
      move[id] = c;
    }
    const look = Array.isArray(s.look) ? [num(s.look[0], -32), clamp(num(s.look[1], 20), -85, 85)]
      : typeof s.look === 'object' && s.look ? [num(s.look.yaw, -32), clamp(num(s.look.pitch, 20), -85, 85)]
      : LOOKS[String(s.look ?? s.camera ?? '').toLowerCase().trim()] ?? null;
    return {
      title: text(s.title ?? s.name ?? `Step ${i + 1}`, 80), say: text(s.say ?? s.narration ?? s.text ?? '', 700),
      look, close: s.close === true, focus: known(s.focus ?? s.highlight, where), show: known(s.show, where), hide: known(s.hide, where), move,
    };
  });
  if (!steps.length) errors.push('The lesson has no steps.');

  const quiz = list(src.quiz).slice(0, 10).map((q) => {
    const options = list(q?.options ?? q?.choices).map((o) => text(o, 140)).filter(Boolean).slice(0, 5);
    let answer = q?.answer;
    if (typeof answer === 'string' && !/^\d+$/.test(answer)) answer = options.findIndex((o) => o.toLowerCase() === text(q.answer, 140).toLowerCase());
    answer = num(answer, -1);
    return { q: text(q?.q ?? q?.question, 240), options, answer, why: text(q?.why ?? q?.explanation, 300) };
  }).filter((q) => q.q && q.options.length > 1 && q.answer >= 0 && q.answer < q.options.length);

  const url = String(src.source?.url ?? '');
  return {
    errors, warnings,
    lesson: {
      title: text(src.title, 90) || 'Untitled lesson', summary: text(src.summary, 240),
      lang: /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(src.lang ?? '') ? src.lang : 'en',
      source: { title: text(src.source?.title, 120), url: /^https?:\/\//.test(url) ? url.slice(0, 500) : '' },
      objects, steps, quiz,
    },
  };
}

function readLayers(raw, base) {
  return list(raw).slice(0, 10).filter((l) => l).map((l, i) => {
    if (typeof l === 'string') l = { color: l };
    return {
      id: slug(l.id ?? l.label) || `${base.id}-layer-${i + 1}`, label: text(l.label ?? '', 40), about: text(l.about ?? '', 400),
      color: color(l.color ?? l.colour, COLORS[CYCLE[(i * 3 + 1) % CYCLE.length]]), thick: clamp(num(l.thick ?? l.thickness, 1), 0.01, 1000),
    };
  });
}

const path = (raw) => list(raw).filter((p) => Array.isArray(p) || (p && typeof p === 'object')).map((p) => vec(p, [0, 0, 0])).slice(0, 60);
const outline = (raw) => list(raw).filter((p) => Array.isArray(p) && p.length > 1).map((p) => [num(p[0], 0), num(p[1], 0)]).slice(0, 80);
const heights = (raw) => list(raw).map((h) => num(Array.isArray(h) ? h[1] : h, NaN)).filter(Number.isFinite).map((h) => clamp(h, 0.02, 100)).slice(0, 80);

const depths = (raw) => list(raw).map((h) => num(h, NaN)).filter(Number.isFinite).map((h) => clamp(h, -100, 100)).slice(0, 80);

function readShape(obj, o, asked) {
  const size = o.size;
  const r = clamp(num(o.r ?? o.radius ?? (typeof size === 'number' ? size / 2 : undefined), 1), 0.01, 100);
  const layers = readLayers(o.layers, obj);
  if (layers.length) obj.layers = layers;
  switch (obj.shape) {
    case 'block': obj.size = vec(size, [2, 1, 2]).map((v) => Math.max(0.01, Math.abs(v))); return;
    case 'terrain': {
      obj.size = vec(size, [8, 2, 4]).map((v) => Math.max(0.05, Math.abs(v)));
      obj.profile = heights(o.profile ?? o.heights);
      if (obj.profile.length < 2) obj.profile = [obj.size[1], obj.size[1]];
      const second = heights(o.profile2 ?? o.after);
      if (second.length > 1) obj.profile2 = second;
      const floor = depths(o.floor), floor2 = depths(o.floor2);
      if (floor.length > 1) obj.floor = floor;
      if (floor2.length > 1) obj.floor2 = floor2;
      obj.rough = clamp(num(o.rough ?? o.roughness, 0.5), 0, 2);
      if (o.cap && typeof o.cap === 'object') obj.cap = { color: color(o.cap.color, COLORS.white), above: num(o.cap.above, 2) };
      if (!obj.layers) obj.layers = [{ id: `${obj.id}-layer-1`, label: '', about: '', color: obj.color, thick: 1 }];
      return;
    }
    case 'slab': {
      obj.outline = outline(o.outline ?? o.points ?? o.profile);
      if (obj.outline.length < 3) return 'its outline needs at least three points';
      const second = outline(o.outline2 ?? o.after);
      if (second.length > 2) obj.outline2 = second;
      obj.depth = clamp(num(o.depth ?? (Array.isArray(size) ? size[2] : undefined), 2), 0.01, 100);
      obj.round = o.round === true || o.smooth === true;
      delete obj.layers;
      return;
    }
    case 'ball': obj.r = r; obj.cut = o.cut === true; return;
    case 'cylinder': {
      const box = Array.isArray(size) ? vec(size) : null;
      obj.r = box && o.r == null && o.radius == null ? Math.max(0.01, box[0] / 2) : r;
      obj.h = clamp(num(o.h ?? o.height ?? (box ? box[1] : undefined), /^(disc|disk|wheel)$/.test(asked) ? obj.r * 0.2 : 2), 0.01, 200);
      obj.r2 = clamp(num(o.r2 ?? o.top, asked === 'cone' ? 0 : obj.r), 0, 100);
      obj.hole = clamp(num(o.hole, asked === 'tube' ? 0.7 : 0), 0, 0.97);
      obj.cut = o.cut === true;
      return;
    }
    case 'ring': obj.r = r; obj.thick = clamp(num(o.thick ?? o.tube, r * 0.15), 0.005, 50); delete obj.layers; return;
    case 'helix':
      obj.r = r; obj.h = clamp(num(o.h ?? o.height, 4), 0.05, 200); obj.turns = clamp(num(o.turns, 3), 0.25, 20);
      obj.thick = clamp(num(o.thick, r * 0.1), 0.005, 20); obj.strands = clamp(Math.round(num(o.strands, asked === 'dna' ? 2 : 1)), 1, 3);
      delete obj.layers; return;
    case 'gear':
      obj.r = r; obj.teeth = clamp(Math.round(num(o.teeth, 14)), 5, 60); obj.depth = clamp(num(o.depth ?? o.h, r * 0.3), 0.01, 50);
      obj.hole = clamp(num(o.hole, 0.25), 0, 0.8); delete obj.layers; return;
    case 'pipe': case 'arrow': case 'stream': {
      let p = path(o.path ?? o.points);
      if (p.length < 2 && o.from && o.to) p = [vec(o.from, [0, 0, 0]), vec(o.to, [0, 0, 0])];
      if (p.length < 2) return 'it needs a path of at least two points, or "from" and "to"';
      if (Math.hypot(...[0, 1, 2].map((k) => p[0][k] - p[p.length - 1][k])) < 1e-6 && p.length < 3) return 'its two ends are the same point';
      obj.path = p; obj.r = clamp(num(o.r ?? o.radius ?? o.thick, 0.1), 0.005, 20);
      if (obj.shape === 'stream') { obj.count = clamp(Math.round(num(o.count, 10)), 1, 40); obj.speed = clamp(num(o.speed, 1), -10, 10); }
      delete obj.layers; return;
    }
    case 'dots':
      obj.size = vec(size, [2, 2, 2]).map((v) => Math.max(0.01, Math.abs(v))); obj.r = clamp(num(o.r ?? o.radius, 0.1), 0.005, 10);
      obj.count = clamp(Math.round(num(o.count, 20)), 1, 60); obj.speed = clamp(num(o.speed, 1), 0, 10); delete obj.layers; return;
    default: delete obj.layers;
  }
}

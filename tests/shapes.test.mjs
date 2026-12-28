import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const engine = new URL('../plugins/slicebook/skills/explain-in-3d/engine/', import.meta.url), read = (f) => readFileSync(new URL(f, engine), 'utf8');
// The page runs these files as one script, so the test does too.
const { buildShape, normalizeLesson, SHAPES, SHAPE_ALIASES } = new Function(`${read('lesson.mjs').replace(/^export /gm, '')}\n${read('shapes.js')}\nreturn { buildShape, normalizeLesson, SHAPES, SHAPE_ALIASES };`)();

function build(o) {
  const { lesson } = normalizeLesson({ objects: [o, { id: 'other', shape: 'ball' }], steps: [{ say: 'x' }] }), part = lesson.objects.find((p) => p.id !== 'other');
  if (!part) return null; // refused with a reason, which is fine
  const m = buildShape(part), where = JSON.stringify(o).slice(0, 300);
  assert.ok(m.verts.every(Number.isFinite), `verts ${where}`); assert.ok(m.edges.every(Number.isFinite), `edges ${where}`);
  assert.ok(m.anchors.every((a) => [...a.p, ...a.p2].every(Number.isFinite)), `anchors ${where}`);
  if (part.shape !== 'group') assert.ok(m.verts.length && m.anchors.length, `empty ${where}`);
  return m;
}

test('every shape builds from its name alone or is refused', () => { for (const s of [...SHAPES, ...Object.keys(SHAPE_ALIASES)]) build({ shape: s }); });
test('every part of every example builds', () => {
  const dir = new URL('../examples/', import.meta.url);
  for (const f of readdirSync(dir)) for (const o of JSON.parse(readFileSync(new URL(f, dir), 'utf8')).objects) assert.ok(build(o), `${f} ${o.id}`);
});
test('3,000 random parts build without a crash or a broken number', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (...a) => a[Math.floor(rnd() * a.length)], n = () => pick(0, 1, -1, 1e-6, 500, 'x', null, rnd() * 4, rnd() * 4, rnd() * 4), some = (f, k = 5) => Array.from({ length: Math.floor(rnd() * k) }, f), v3 = () => [n(), n(), n()];
  for (let i = 0; i < 3000; i++) {
    const o = { shape: SHAPES[i % SHAPES.length] }, maybe = (k, f) => { if (rnd() < 0.4) o[k] = f(); };
    for (const k of ['r', 'r2', 'h', 'hole', 'thick', 'turns', 'strands', 'teeth', 'depth', 'count', 'rough']) maybe(k, n);
    for (const k of ['profile', 'profile2', 'floor', 'floor2']) maybe(k, () => some(n, 7)); for (const k of ['size', 'from', 'to']) maybe(k, v3);
    maybe('path', () => some(v3)); maybe('outline', () => some(() => [n(), n()], 7)); maybe('outline2', () => some(() => [n(), n()], 7)); maybe('cut', () => true); maybe('round', () => true); maybe('axis', () => pick('x', 'y', 'z')); maybe('cap', () => ({ color: 'white', above: n() }));
    maybe('layers', () => some(() => ({ thick: n(), color: pick('red', 'nope', '#abc') }))); if (rnd() < 0.15) o.repeat = pick({ ring: 5, radius: n(), axis: 'x' }, { count: [2, 1, 2], gap: v3() });
    build(o);
  }
});

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lessonQuestion, LIMIT } from '../plugins/slicebook/skills/explain-in-3d/engine/ask.mjs';
import { buildFromText, page } from '../plugins/slicebook/skills/explain-in-3d/engine/build.mjs';
import { extractJson, normalizeLesson, SHAPES } from '../plugins/slicebook/skills/explain-in-3d/engine/lesson.mjs';

const dir = new URL('../examples/', import.meta.url), examples = readdirSync(dir).map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]);
const small = '"objects":[{"id":"a","shape":"ball"}],"steps":[{"title":"One","say":"Hi."}]';

test('every example is clean, and checking it twice changes nothing', () => {
  for (const [name, raw] of examples) { const a = normalizeLesson(JSON.parse(raw)); assert.deepEqual([a.errors, a.warnings], [[], []], name); assert.deepEqual(normalizeLesson(JSON.parse(JSON.stringify(a.lesson))).lesson, a.lesson, name); }
});
test('the question fits, whatever the focus, and its own example is a valid lesson', () => {
  const q = lessonQuestion({ focus: 'x'.repeat(9000), language: 'y'.repeat(900), problem: 'z'.repeat(9000) });
  assert.ok(q.length < LIMIT - 1000); const guide = lessonQuestion();
  const own = normalizeLesson(JSON.parse(guide.slice(guide.lastIndexOf('\n{"title"')))); assert.deepEqual([own.errors, own.warnings], [[], []]);
  for (const s of SHAPES) assert.match(guide, new RegExp(`- (\\w+, )*${s}:`), s);
});
test('untidy replies are repaired', () => {
  const read = (s) => normalizeLesson(extractJson(s)).lesson;
  assert.equal(read(`Sure:\n\`\`\`json\n{"title":"A",${small}}\n\`\`\`\nBye {x}`).title, 'A');
  assert.equal(read(`{"title":"A" [1, 2],${small.replace('"Hi."', '"Hi." [3]')},}`).steps[0].say, 'Hi.');
  assert.equal(read(`{\u201ctitle\u201d:\u201cA\u201d,${small}}`).title, 'A');
  assert.equal(read(`{"title":"The "big" one",${small}}`).title, 'The "big" one');
  assert.equal(read(`{"title":"A", // note\n${small}}`).title, 'A');
  // Cut off anywhere after the first step: what arrived is kept.
  const long = `{"title":"A",${small.slice(0, -1)},{"title":"Two","say":"More.","look":[10, 20],"move":{"a":{"at":[1, 2, 3]}}}],"quiz":[]}`;
  for (let n = long.indexOf('{"title":"Two"'); n < long.length; n++) assert.equal(read(long.slice(0, n)).steps[0].title, 'One', long.slice(0, n));
  assert.throws(() => read('no lesson'), /No lesson found/);
});
test('odd values are dropped or kept in range, and never crash', () => {
  const { lesson, warnings } = normalizeLesson({ objects: [{ shape: 'ball', r: 1e9, at: ['x', null, 1e99], repeat: { ring: 9999 } }, { shape: 'spaceship' }, { id: 'p', shape: 'group', in: 'q' }, { id: 'q', shape: 'group', in: 'p' }, null, 7], steps: [{ focus: ['ghost'], look: 'sideways' }, 'x'] });
  assert.ok(warnings.length >= 3); assert.ok(lesson.objects[0].repeat.ring <= 60); JSON.stringify(lesson).match(/null(?=,"at)/);
  for (const bad of [null, [], 'x', 4, {}, { objects: 'x', steps: 'y' }]) assert.ok(normalizeLesson(bad).errors.length);
});
test('text from a source cannot become code in the page', () => {
  const evil = '</script><script>alert(1)</script><img src=x onerror=alert(1)>';
  const { page: html } = buildFromText(JSON.stringify({ title: evil, summary: evil, objects: [{ shape: 'ball', label: evil }], steps: [{ title: evil, say: evil }], source: { url: 'javascript:alert(1)' } }), null);
  assert.equal(html.match(/<script/g).length, 2); assert.equal(html.includes('<img src=x'), false); assert.equal(html.includes('javascript:alert'), false);
});
test('the page stands alone: nothing is loaded from elsewhere', () => {
  for (const html of [page(null), buildFromText(examples[0][1], null).page]) { assert.doesNotMatch(html, /<(script|link|img|iframe)[^>]+(src|href)=/); assert.doesNotMatch(html, /\b(fetch|XMLHttpRequest|WebSocket|import)\s*\(/); assert.doesNotMatch(html, /\{\{[A-Z]+\}\}/); }
});

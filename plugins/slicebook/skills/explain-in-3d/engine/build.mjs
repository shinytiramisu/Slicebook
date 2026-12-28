#!/usr/bin/env node
// Turns a lesson file into one HTML page that opens anywhere, offline.
//   node build.mjs lesson.json [out.html]
//   node build.mjs --blank out.html      an empty player with a box to paste a notebook reply into
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lessonQuestion } from './ask.mjs';
import { extractJson, normalizeLesson } from './lesson.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(resolve(here, name), 'utf8');
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function page(lesson) {
  const font = `data:font/woff2;base64,${readFileSync(resolve(here, 'label-font.woff2')).toString('base64')}`;
  const script = `(() => {\n${[read('lesson.mjs').replace(/^export /gm, ''), read('shapes.js'), read('render.js'), read('player.js')].join('\n')}\n})();`;
  const fill = {
    TITLE: escapeHtml(lesson ? lesson.title : 'Slicebook'),
    STYLE: read('player.css').replace('{{FONT}}', font),
    LESSON: lesson ? JSON.stringify(lesson).replace(/</g, '\\u003c') : '',
    SCRIPT: script,
    QUESTION: lesson ? '' : escapeHtml(lessonQuestion()),
  };
  return read('player.html').replace(/\{\{(TITLE|STYLE|LESSON|SCRIPT|QUESTION)\}\}/g, (_, k) => fill[k]);
}

// out: where to write the page, or null to only get it back. source: { title, url } of what the lesson was made from.
export function buildFromText(raw, out, source) {
  const data = extractJson(raw);
  const { lesson, errors, warnings } = normalizeLesson(source ? { ...(data.lesson || data), source } : data);
  if (errors.length) { const e = new Error(errors.join(' ')); e.warnings = warnings; throw e; }
  const html = page(lesson);
  if (!out) return { lesson, warnings, page: html };
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, html);
  return { lesson, warnings, page: html, out: resolve(out) };
}

export function summarize({ lesson, warnings, out }) {
  const parts = lesson.objects.flatMap((o) => [o.label, ...(o.layers || []).map((l) => l.label)]).filter(Boolean);
  return [`Built: ${out}`, `Title: ${lesson.title}`, `Steps: ${lesson.steps.map((s) => s.title).join(' | ')}`, `Parts: ${parts.join(', ')}`,
    ...(warnings.length ? [`Notes: ${warnings.slice(0, 8).join(' ')}`] : [])].join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [a, b] = process.argv.slice(2);
  if (!a || (a === '--blank' && !b)) { console.error('Usage: node build.mjs lesson.json [out.html]  or  node build.mjs --blank out.html'); process.exit(2); }
  try {
    if (a === '--blank') { writeFileSync(b, page(null)); console.log(`Built: ${resolve(b)}`); } else console.log(summarize(buildFromText(readFileSync(a, 'utf8'), b || a.replace(/\.[^.]+$/, '') + '.html')));
  } catch (e) { console.error(`Could not build the lesson: ${e.message}${e.warnings?.length ? `\n${e.warnings.join('\n')}` : ''}`); process.exit(1); }
}

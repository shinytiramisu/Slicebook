import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const full = fileURLToPath(new URL('../plugins/slicebook/', import.meta.url)), listed = fileURLToPath(new URL('../directory/slicebook/', import.meta.url));
const files = (d) => readdirSync(d, { recursive: true }).filter((f) => statSync(join(d, f)).isFile()).sort();

test('the directory version has the same engine as the full one (if not: node scripts/sync.mjs)', () => {
  const engine = 'skills/explain-in-3d/engine';
  assert.deepEqual(files(join(listed, engine)), files(join(full, engine)));
  for (const f of [...files(join(full, engine)).map((x) => join(engine, x)), '.claude-plugin/icon.png', 'LICENSE']) assert.ok(readFileSync(join(full, f)).equals(readFileSync(join(listed, f))), f);
});
test('the directory version runs nothing by itself and reaches nothing', () => {
  for (const f of ['.mcp.json', 'hooks', 'server.mjs', 'google.mjs', 'bin']) assert.equal(existsSync(join(listed, f)), false, f);
  const manifest = JSON.parse(readFileSync(join(listed, '.claude-plugin/plugin.json'))); for (const k of ['mcpServers', 'hooks', 'userConfig']) assert.equal(k in manifest, false, k);
  for (const f of files(listed).filter((x) => /\.(m?js)$/.test(x))) assert.doesNotMatch(readFileSync(join(listed, f), 'utf8'), /\bfetch\(|XMLHttpRequest|WebSocket|node:https?|node:net|child_process|\.\.\//, f);
  assert.doesNotMatch(readFileSync(join(listed, 'skills/explain-in-3d/SKILL.md'), 'utf8'), /make_lesson|build_lesson|connect_notebook/);
});
test('the commands in its skill work', () => {
  const dir = mkdtempSync(join(tmpdir(), 'slicebook-')), skill = join(listed, 'skills/explain-in-3d');
  writeFileSync(join(dir, 'lesson.json'), readFileSync(new URL('../examples/jet-engine.json', import.meta.url))); writeFileSync(join(dir, 'reply.txt'), `Here it is:\n${readFileSync(new URL('../examples/himalayas.json', import.meta.url))}\nEnjoy!`);
  const commands = [...readFileSync(join(skill, 'SKILL.md'), 'utf8').matchAll(/`node "\$\{CLAUDE_SKILL_DIR\}\/(\S+)" ([^`]+)`/g)]; assert.equal(commands.length, 3);
  for (const [, script, args] of commands) { execFileSync(process.execPath, [join(skill, script), ...args.split(' ')], { cwd: dir }); assert.match(readFileSync(join(dir, args.split(' ').pop()), 'utf8'), /^<!doctype html>/); }
});

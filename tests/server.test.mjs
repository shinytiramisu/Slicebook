import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { google, plugin } from './stand-in.mjs';

const lesson = readFileSync(new URL('../examples/himalayas.json', import.meta.url), 'utf8');
const video = 'https://www.youtube.com/watch?v=abcdefghijk';
const wrapped = { answer: `Here you go:\n\`\`\`json\n${lesson}\n\`\`\`\nAll from the video [1, 2].` };
const run = (name, setup, body) => test(name, { timeout: 30000 }, async (t) => { const g = await google(setup), p = plugin(g); t.after(() => { p.close(); g.close(); }); await body(g, p); });

run('a video becomes a page, and little of it reaches Claude', { answers: [wrapped, wrapped] }, async (g, p) => {
  const c = await p.connect();
  assert.equal(c.page, 200); assert.equal(g.auth.get('code_challenge_method'), 'S256'); assert.equal(g.auth.get('scope'), 'https://www.googleapis.com/auth/notebook');
  const r = await p.use('make_lesson', { url: 'https://youtu.be/abcdefghijk?t=42', focus: 'why it folds' });
  assert.equal(r.bad, false, r.text); assert.ok(r.text.length < 700, `${r.text.length} characters`);
  const [page] = r.text.match(/\/\S+\.html/), html = readFileSync(page, 'utf8');
  assert.ok(html.includes('How the Himalayas rose')); assert.ok(html.includes(video));
  assert.deepEqual(g.calls.find((x) => x[0] === 'create_source')[1].source, { webContent: { url: video } });
  const [, asked] = g.calls.find((x) => x[0] === 'ask_notebook');
  assert.ok(asked.query.length <= 10000); assert.match(asked.query, /why it folds/); assert.equal(asked.sources.length, 1);
  assert.ok(p.notes.some((n) => n.method === 'notifications/progress'));
  // The same video again: no second copy in the notebook, no file replaced.
  const again = await p.use('make_lesson', { url: 'https://www.youtube.com/shorts/abcdefghijk' });
  assert.equal(again.bad, false, again.text); assert.equal(g.count('create_source'), 1); assert.equal(g.count('create_notebook'), 1);
  assert.equal(readdirSync(join(p.dir, 'slicebook-lessons')).filter((f) => f.endsWith('.html')).length, 2);
});

run('the saved sign-in is private, never shown, and removed on disconnect', {}, async (g, p) => {
  await p.connect();
  const file = join(p.dir, 'data', 'google-token.json');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.match((await p.use('connect_notebook')).text, /Already/);
  assert.match((await p.use('disconnect_notebook')).text, /withdrawn/);
  assert.equal(existsSync(file), false); assert.deepEqual(g.revoked, ['refresh-1']); assert.doesNotMatch(p.log(), /access-|refresh-|shh/);
});

run('a forged or stale sign-in answer is refused', {}, async (g, p) => {
  const { text } = await p.use('connect_notebook'), back = new URL(text.match(/http\S+/)[0]).searchParams.get('redirect_uri');
  assert.equal((await fetch(`${back}/?code=the-code&state=guess`)).status, 400); assert.equal((await fetch(`${back}/other`)).status, 404); assert.equal(g.grants, 0);
});

run('leaving the notebook box unticked is explained', { scope: 'openid' }, async (g, p) => {
  assert.equal((await p.connect()).page, 400);
  assert.equal((await p.use('ask_notebook', { question: 'x', notebook: 'geology' })).bad, true); assert.equal(existsSync(join(p.dir, 'data', 'google-token.json')), false);
});

run('make_lesson waits for a sign-in that is still open', { answers: [wrapped] }, async (g, p) => {
  const { text } = await p.use('connect_notebook'), making = p.use('make_lesson', { url: video });
  await new Promise((r) => setTimeout(r, 200)); await fetch(text.match(/http\S+/)[0]);
  assert.equal((await making).bad, false);
});

run('a refused token is renewed once, and an ended sign-in says so', { answers: [{ answer: 'Because it is light.' }] }, async (g, p) => {
  await p.connect(); g.dead.add('access-1');
  assert.equal((await p.use('ask_notebook', { question: 'Why?', notebook: 'geology' })).text, 'Because it is light.'); assert.equal(g.grants, 2);
  g.dead.add('access-2'); g.expired = true;
  assert.match((await p.use('ask_notebook', { question: 'Why?', notebook: 'geology' })).text, /run out/);
});

run('an unusable reply is sent back once, then kept on disk', { answers: [{ answer: 'I cannot draw.' }, wrapped, { answer: 'No.' }, { answer: 'Still no.' }] }, async (g, p) => {
  await p.connect();
  assert.equal((await p.use('make_lesson', { url: video })).bad, false);
  assert.match(g.calls.filter((c) => c[0] === 'ask_notebook')[1][1].query, /could not be used/);
  const r = await p.use('make_lesson', { url: video });
  assert.equal(r.bad, true); assert.equal(readFileSync(r.text.match(/\/\S+\.txt/)[0], 'utf8'), 'Still no.');
});

run('a video without captions gets a way forward', { fails: true }, async (g, p) => { await p.connect(); const r = await p.use('make_lesson', { url: video }); assert.equal(r.bad, true); assert.match(r.text, /captions.*transcript_file.*No captions\./s); });

run('a transcript file and an existing notebook both work', { answers: [wrapped, wrapped], stream: true }, async (g, p) => {
  await p.connect(); writeFileSync(join(p.dir, 'talk.srt'), '1\nIndia moved north.');
  assert.equal((await p.use('make_lesson', { transcript_file: 'talk.srt' })).bad, false);
  assert.equal(g.calls.find((c) => c[0] === 'create_source')[1].source.textContent.content, '1\nIndia moved north.');
  assert.equal((await p.use('make_lesson', { notebook: 'geology' })).bad, false);
  assert.deepEqual(Object.keys(g.calls.at(-1)[1]), ['name', 'query']); assert.equal(g.calls.at(-1)[1].name, 'notebooks/geo');
  assert.match((await p.use('make_lesson', { notebook: 'chemistry' })).text, /"Cell biology", "Geology"/);
});

run('a deleted notebook is replaced by a new one', { answers: [wrapped, wrapped] }, async (g, p) => {
  await p.connect(); await p.use('make_lesson', { url: video }); g.notebooks.length = 0; g.sources.clear();
  assert.equal((await p.use('make_lesson', { url: video })).bad, false); assert.equal(g.count('create_notebook'), 2);
});

run('a busy or failing service is tried again, adding a source is not repeated', { trouble: [null, null, null, { status: 503, message: 'x' }, { status: 429, message: 'RESOURCE_EXHAUSTED' }], answers: [wrapped] }, async (g, p) => {
  await p.connect(); assert.equal((await p.use('make_lesson', { url: video })).bad, false); assert.equal(g.count('create_source'), 1);
  g.trouble = [{ status: 503, message: 'x' }]; assert.equal((await p.use('make_lesson', { url: 'https://example.org/a' })).bad, true); assert.equal(g.count('create_source'), 2);
  g.trouble = [{ status: 403, message: 'SERVICE_DISABLED: API has not been used in project 1' }]; assert.match((await p.use('make_lesson', { notebook: 'geology' })).text, /not switched on/);
  g.trouble = [{ status: 404, message: 'Account not found for user.' }]; assert.match((await p.use('make_lesson', { notebook: 'geology' })).text, /never opened/);
  g.trouble = [{ status: 403, message: 'WORKSPACE_ACCOUNT_NOT_SUPPORTED' }]; assert.match((await p.use('make_lesson', { notebook: 'geology' })).text, /personal account/);
});

test('without setup it says so, and still builds from a file', { timeout: 20000 }, async (t) => {
  const p = plugin(null, { set: { SLICEBOOK_CLIENT_ID: '${user_config.google_client_id}', SLICEBOOK_CLIENT_SECRET: '' } }); t.after(p.close);
  for (const [name, args] of [['connect_notebook', {}], ['make_lesson', { url: video }]]) assert.match((await p.use(name, args)).text, /not set up/);
  writeFileSync(join(p.dir, 'a.json'), lesson); assert.equal((await p.use('build_lesson', { file: 'a.json' })).bad, false);
  for (const [args, why] of [[{ url: 'file:///etc/passwd' }, /http/], [{ url: 'https://me:pw@example.org' }, /plain/], [{ url: 'https://youtube.com/@channel' }, /single video/], [{ transcript_file: '/etc/passwd' }, /file type/], [{}, /Give a video/], [{ url: 5 }, /must be a string/], [{ link: 'x' }, /no setting/]]) { const r = await p.use('make_lesson', args); assert.equal(r.bad, true); assert.match(r.text, why); }
});

test('it speaks the protocol', { timeout: 20000 }, async (t) => {
  const p = plugin(null); t.after(p.close);
  const { result } = await p.send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(result.protocolVersion, '2025-06-18');
  const { result: { tools } } = await p.send('tools/list');
  for (const x of tools) { assert.ok(x.title && x.description); for (const k of ['readOnlyHint', 'destructiveHint', 'openWorldHint']) assert.equal(typeof x.annotations[k], 'boolean'); }
  assert.ok(JSON.stringify(tools).length < 4600, String(JSON.stringify(tools).length));
  assert.equal((await p.send('nope')).error.code, -32601); assert.equal((await p.use('nope')).bad, true);
  p.raw('{broken\n'); assert.deepEqual((await p.send('ping')).result, {}); assert.equal(p.notes[0].error.code, -32700);
});

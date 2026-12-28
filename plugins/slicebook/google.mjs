// Signs in to Google and talks to the user's notebooks (Gemini Notebook, formerly NotebookLM).
// Everything goes from this computer straight to Google. There is no server of ours in between.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SCOPE = 'https://www.googleapis.com/auth/notebook';

// Tests run against a stand-in on this machine. Any address other than loopback is ignored.
const stand = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.SLICEBOOK_TEST_ORIGIN || '') ? process.env.SLICEBOOK_TEST_ORIGIN : '';
const AUTH = stand ? `${stand}/auth` : 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = stand ? `${stand}/token` : 'https://oauth2.googleapis.com/token';
const REVOKE = stand ? `${stand}/revoke` : 'https://oauth2.googleapis.com/revoke';
const NOTEBOOKS = stand ? `${stand}/mcp` : 'https://notebook.googleapis.com/mcp';

const SPOKEN = '2026-07-28'; // the protocol version Google's own examples use

const setting = (name) => { const v = (process.env[name] || '').trim(); return v.startsWith('${') ? '' : v; };
const client = () => ({ id: setting('SLICEBOOK_CLIENT_ID'), secret: setting('SLICEBOOK_CLIENT_SECRET') });

const home = setting('SLICEBOOK_DATA') || join(homedir(), '.slicebook');
const tokenFile = join(home, 'google-token.json');

export function readData(name) { try { return JSON.parse(readFileSync(join(home, name), 'utf8')); } catch { return null; } }
export function writeData(name, value) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = join(home, name), draft = `${file}.${process.pid}.tmp`;
  writeFileSync(draft, JSON.stringify(value), { mode: 0o600 });
  renameSync(draft, file);
  try { chmodSync(file, 0o600); } catch { /* Windows keeps its own permissions */ }
}

// An error whose message is written for the person reading it. `code` lets callers react.
export class Problem extends Error { constructor(message, code = '') { super(message); this.code = code; } }

export const SETUP = 'Google sign-in is not set up yet. It needs a Google OAuth client ID and secret in the Slicebook plugin settings (the connect-notebook skill has the steps).';
export const isSetUp = () => Boolean(client().id && client().secret);

// ---- Signing in ----

export function openInBrowser(target) {
  if (process.env.SLICEBOOK_NO_OPEN) return;
  const [cmd, args] = process.platform === 'darwin' ? ['open', [target]]
    : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', target]] : ['xdg-open', [target]];
  try { const p = spawn(cmd, args, { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref(); } catch { /* the link is shown as well */ }
}

let signIn = null; // the sign-in now waiting for the browser: { link, done }

export async function startSignIn() {
  if (!isSetUp()) throw new Problem(SETUP, 'SETUP');
  if (signIn) { openInBrowser(signIn.link); return signIn.link; }
  const { id, secret } = client();
  const verifier = randomBytes(48).toString('base64url'), state = randomBytes(24).toString('base64url');
  let finish, fail;
  const done = new Promise((res, rej) => { finish = res; fail = rej; });
  done.catch(() => {}); // reported to whoever waits for it
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const say = (code, title, line) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', connection: 'close' }); res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:18px/1.5 system-ui;max-width:32em;margin:18vh auto;padding:0 24px"><h1 style="font-size:28px">${title}</h1><p>${line}</p>`); };
    if (url.pathname !== '/') { say(404, 'Not found', 'There is nothing here.'); return; }
    const given = Buffer.from(url.searchParams.get('state') || ''), wanted = Buffer.from(state);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) { say(400, 'This link has expired', 'Go back to Claude and ask to connect again.'); return; }
    try {
      const code = url.searchParams.get('code');
      if (!code) throw new Problem(url.searchParams.get('error') === 'access_denied' ? 'The Google sign-in was cancelled, or this account is not on the test users list of your Google Cloud project.' : 'Google did not finish the sign-in.', 'SIGN_IN');
      const t = await tokenRequest({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect, client_id: id, client_secret: secret });
      if (!String(t.scope || '').split(' ').includes(SCOPE)) throw new Problem('Google signed in, but the box that allows access to your notebooks was left unticked. Connect again and tick it.', 'SIGN_IN');
      keep(t, id);
      say(200, 'Your notebooks are connected', 'You can close this tab and go back to Claude.');
      finish();
    } catch (e) {
      say(400, 'That did not work', 'Go back to Claude to see what happened.');
      fail(e instanceof Problem ? e : new Problem('The Google sign-in could not be finished. Check the internet connection and try again.', 'SIGN_IN'));
    }
  });
  await new Promise((res, rej) => { server.once('error', rej); server.listen(0, '127.0.0.1', res); });
  const redirect = `http://127.0.0.1:${server.address().port}`;
  const link = `${AUTH}?${new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' })}`;
  const limit = setTimeout(() => fail(new Problem('Nobody finished the Google sign-in within 10 minutes. Ask to connect again.', 'SIGN_IN')), 600000);
  limit.unref();
  const mine = signIn = { link, done };
  const tidy = () => { clearTimeout(limit); server.close(); if (signIn === mine) signIn = null; };
  done.then(tidy, tidy);
  openInBrowser(link);
  return link;
}

async function tokenRequest(fields) {
  const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams(fields), signal: AbortSignal.timeout(30000), redirect: 'error' });
  const body = await r.json().catch(() => ({}));
  if (r.ok) return body;
  if (body.error === 'invalid_grant') throw new Problem('The Google sign-in has run out. Connect your notebooks again. (While the Google project is in testing mode this happens every 7 days.)', 'EXPIRED');
  if (body.error === 'invalid_client' || body.error === 'unauthorized_client') throw new Problem('Google does not accept the client ID and secret in the Slicebook settings. Check that both were copied in full, from a client of type "Desktop app".', 'SETUP');
  throw new Problem(`Google refused the sign-in (${String(body.error || r.status).slice(0, 60)}).`, 'SIGN_IN');
}

function keep(t, id, before = {}) {
  writeData('google-token.json', { id, access: t.access_token, refresh: t.refresh_token || before.refresh, until: Date.now() + (Number(t.expires_in) || 3600) * 1000 });
}

const saved = () => { const t = readData('google-token.json'); return t && t.id === client().id ? t : null; };
export const isConnected = () => Boolean(saved());

async function accessToken(renew = false) {
  if (!isSetUp()) throw new Problem(SETUP, 'SETUP');
  let t = saved();
  if (!t && signIn) {
    const waited = await Promise.race([signIn.done.then(() => true), new Promise((r) => setTimeout(r, 120000, false).unref())]);
    if (!waited) throw new Problem('Still waiting for the Google sign-in in the browser. Finish it there, then ask again.', 'SIGN_IN');
    t = saved();
  }
  if (!t) throw new Problem('Your notebooks are not connected yet. Use connect_notebook first.', 'SIGN_IN');
  if (!renew && t.until - Date.now() > 60000) return t.access;
  if (!t.refresh) { rmSync(tokenFile, { force: true }); throw new Problem('The Google sign-in has run out. Connect your notebooks again.', 'EXPIRED'); }
  try {
    const { id, secret } = client();
    keep(await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: id, client_secret: secret }), id, t);
  } catch (e) { if (e.code === 'EXPIRED') rmSync(tokenFile, { force: true }); throw e; }
  return saved().access;
}

export async function disconnect() {
  const t = readData('google-token.json');
  rmSync(tokenFile, { force: true });
  if (!t) return 'nothing';
  try {
    const r = await fetch(REVOKE, { method: 'POST', body: new URLSearchParams({ token: t.refresh || t.access }), signal: AbortSignal.timeout(15000), redirect: 'error' });
    return r.ok ? 'revoked' : 'local';
  } catch { return 'local'; }
}

// ---- Notebooks ----

const wait = (ms, signal) => new Promise((res, rej) => {
  const stop = () => { clearTimeout(t); rej(signal.reason); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); res(); }, stand ? Math.min(ms, 20) : ms);
  signal?.addEventListener('abort', stop, { once: true });
});

// Calls that only read are safe to repeat when Google has a hiccup; calls that add something are not.
const READS = new Set(['list_notebooks', 'list_sources', 'get_source', 'get_notebook', 'ask_notebook']);

async function call(tool, args, signal) {
  let renewed = false;
  for (let turn = 0; ; turn++) {
    const token = await accessToken(renewed === 'now');
    if (renewed === 'now') renewed = true;
    const limit = AbortSignal.timeout(tool === 'ask_notebook' ? 240000 : 60000);
    let r, raw;
    try {
      r = await fetch(NOTEBOOKS, {
        method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, limit]) : limit,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': SPOKEN, 'mcp-method': 'tools/call', 'mcp-name': tool },
        body: JSON.stringify({ jsonrpc: '2.0', id: turn + 1, method: 'tools/call', params: { name: tool, arguments: args, _meta: { 'io.modelcontextprotocol/protocolVersion': SPOKEN } } }),
      });
      raw = await r.text();
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      if (limit.aborted) throw new Problem('Google took too long to answer. Try again in a minute.', 'SLOW');
      if (READS.has(tool) && turn < 2) { await wait(1500 * (turn + 1), signal); continue; }
      throw new Problem('Could not reach Google. Check the internet connection.', 'OFFLINE');
    }
    const reply = parse(raw), said = messageOf(reply), code = r.status;
    if (code === 401 && !renewed) { renewed = 'now'; continue; }
    if (code === 401) throw new Problem('Google no longer accepts the sign-in. Connect your notebooks again.', 'EXPIRED');
    const busy = code === 429 || /RESOURCE_EXHAUSTED|rate limit/i.test(said);
    if ((busy || (code >= 500 && READS.has(tool))) && turn < 2) { await wait(busy ? 20000 * (turn + 1) : 2000 * (turn + 1), signal); continue; }
    if (busy) throw new Problem('Google is limiting how often this account can ask. Wait a few minutes and try again.', 'BUSY');
    if (/SERVICE_DISABLED|has not been used in project|API .*disabled/i.test(said)) throw new Problem('The notebook API is not switched on in your Google Cloud project. Enable it there, wait a minute, then try again.', 'SETUP');
    if (/Account not found/i.test(said)) throw new Problem('This Google account has never opened Gemini Notebook (NotebookLM). Open notebook.google.com once with it, then try again.', 'DENIED');
    if (/WORKSPACE_ACCOUNT/.test(said)) throw new Problem('Google does not support work and school accounts here yet. Disconnect, then connect with a personal account.', 'DENIED');
    if (code === 403 || /PERMISSION_DENIED/.test(said)) throw new Problem(`Google did not allow this${said ? `: ${said.slice(0, 240)}` : '.'}`, 'DENIED');
    if (code === 404 || /NOT_FOUND|not found/i.test(said)) throw new Problem('That notebook or source no longer exists.', 'NOT_FOUND');
    if (!r.ok || !reply || reply.error || reply.result?.isError) throw new Problem(`The notebook service answered with an error${said ? `: ${said.slice(0, 240)}` : ` (${code}).`}`, 'SERVICE');
    return dataOf(reply.result);
  }
}

function parse(raw) {
  try { return JSON.parse(raw); } catch { /* perhaps an event stream */ }
  for (const line of raw.split(/\r?\n/).reverse()) if (line.startsWith('data:')) { try { return JSON.parse(line.slice(5)); } catch { /* keep looking */ } }
  return null;
}
const textOf = (result) => (result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
const messageOf = (reply) => (reply?.error ? `${reply.error.status || ''} ${reply.error.message || ''} ${JSON.stringify(reply.error.details || reply.error.data || '')}` : reply?.result?.isError ? textOf(reply.result) : '').trim();
function dataOf(result) {
  if (result?.structuredContent) return result.structuredContent;
  try { return JSON.parse(textOf(result)); } catch { return {}; }
}

export async function listNotebooks(signal) {
  const all = [];
  for (let pageToken, n = 0; n < 5; n++) {
    const r = await call('list_notebooks', { pageSize: 100, ...(pageToken && { pageToken }) }, signal);
    all.push(...(r.notebooks || []));
    if (!(pageToken = r.nextPageToken)) break;
  }
  return all;
}

export async function findNotebook(wanted, signal) {
  const all = await listNotebooks(signal), key = wanted.trim().toLowerCase();
  const id = key.match(/notebook(?:s)?\/([\w-]+)/)?.[1] || key;
  const exact = all.filter((n) => n.name?.toLowerCase() === `notebooks/${id}` || n.displayName?.trim().toLowerCase() === key);
  const hits = exact.length ? exact : all.filter((n) => n.displayName?.toLowerCase().includes(key));
  if (hits.length === 1) return hits[0];
  const names = (hits.length ? hits : all).slice(0, 15).map((n) => `"${String(n.displayName || 'Untitled').slice(0, 60)}"${hits.length ? ` (${n.name})` : ''}`).join(', ');
  throw new Problem(hits.length ? `More than one notebook matches "${wanted}": ${names}. Say which one.` : `No notebook is called "${wanted}". ${names ? `Yours are: ${names}.` : 'This account has no notebooks yet.'}`, 'WHICH');
}

// The plugin keeps what it adds in a notebook of its own, and opens another when that one is full.
const SHELF = 50;
async function shelf(signal) {
  const kept = readData('library.json') || {};
  if (kept.notebook && (kept.count || 0) < SHELF) return kept.notebook;
  const made = await call('create_notebook', { notebook: { displayName: 'Slicebook lessons' } }, signal);
  if (!made.name) throw new Problem('Google did not create the notebook.', 'SERVICE');
  writeData('library.json', { ...kept, notebook: made.name, count: 0 });
  return made.name;
}

export async function addSource({ key, source, notebook }, signal) {
  const known = (readData('library.json')?.sources || {})[`${notebook || ''} ${key}`];
  if (known) {
    try { const s = await call('get_source', { name: known }, signal); if (s.state === 'ACTIVE' || s.state === 'PROCESSING') return s; } catch (e) { if (e.code !== 'NOT_FOUND') throw e; }
  }
  let parent = notebook || await shelf(signal), made;
  try { made = await call('create_source', { parent, source }, signal); } catch (e) {
    if (notebook || e.code !== 'NOT_FOUND') throw e;
    writeData('library.json', { ...readData('library.json'), notebook: null }); // the notebook was deleted: start a new one
    parent = await shelf(signal); made = await call('create_source', { parent, source }, signal);
  }
  if (!made.name) throw new Problem('Google did not take the source.', 'SERVICE');
  const kept = readData('library.json') || {};
  writeData('library.json', { ...kept, count: (kept.count || 0) + (notebook ? 0 : 1), sources: { ...kept.sources, [`${notebook || ''} ${key}`]: made.name } });
  return made;
}

export async function whenReady(source, signal, tell = () => {}) {
  const start = Date.now();
  for (let s = source, n = 0; ; n++) {
    if (s.state === 'ACTIVE') return s;
    if (s.state === 'FAILED') throw new Problem(String(s.error?.message || '').slice(0, 200), 'UNREADABLE');
    if (Date.now() - start > 240000) throw new Problem('The notebook is still reading the source. Ask again in a few minutes; it carries on from where it is.', 'SLOW');
    if (n) tell(`The notebook is reading the source (${Math.round((Date.now() - start) / 1000)} s)`);
    await wait(n < 5 ? 2000 : 5000, signal);
    s = await call('get_source', { name: source.name }, signal);
  }
}

export async function ask({ notebook, sources, query }, signal) {
  const r = await call('ask_notebook', { name: notebook, query, ...(sources?.length && { sources }) }, signal);
  if (r.noAnswerReason === 'SAFETY_BLOCKED') throw new Problem('The notebook declined to answer this for safety reasons.', 'BLOCKED');
  if (!r.answer || r.noAnswerReason === 'NOT_IN_SOURCES') throw new Problem('The notebook found nothing in its sources to answer this with.', 'NOT_IN_SOURCES');
  return r.answer;
}

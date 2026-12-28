// A stand-in for Google on this machine: sign-in, tokens and the notebook endpoint, shaped like the live schema.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

export async function google(say = {}) {
  const g = { calls: [], sources: new Map(), notebooks: [{ name: 'notebooks/bio', displayName: 'Cell biology' }, { name: 'notebooks/geo', displayName: 'Geology' }], answers: [], polls: 1, grants: 0, revoked: [], dead: new Set(), scope: 'https://www.googleapis.com/auth/notebook', ...say };
  let challenge = '', n = 0;
  const TOOL = {
    list_notebooks: () => ({ notebooks: g.notebooks }),
    create_notebook: (a) => { const nb = { name: `notebooks/new${++n}`, displayName: a.notebook.displayName }; g.notebooks.push(nb); return nb; },
    create_source: (a) => { if (!g.notebooks.some((x) => x.name === a.parent)) return { status: 404, error: 'NOT_FOUND' }; const s = { name: `${a.parent}/sources/s${++n}`, state: 'PROCESSING', left: g.polls, sent: a.source }; g.sources.set(s.name, s); return { name: s.name, state: s.state }; },
    get_source: (a) => { const s = g.sources.get(a.name); if (!s) return { status: 404, error: 'NOT_FOUND' }; if (s.left-- <= 0) s.state = g.fails ? 'FAILED' : 'ACTIVE'; return { name: s.name, state: s.state, ...(s.state === 'FAILED' && { error: { code: 3, message: 'No captions.' } }) }; },
    ask_notebook: () => g.answers.shift() ?? { noAnswerReason: 'NOT_IN_SOURCES' },
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); let body = ''; for await (const c of req) body += c;
    const json = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (url.pathname === '/auth') { challenge = url.searchParams.get('code_challenge'); g.auth = url.searchParams; res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?${new URLSearchParams(g.deny ? { error: 'access_denied', state: url.searchParams.get('state') } : { code: 'the-code', state: url.searchParams.get('state') })}` }); return res.end(); }
    const form = new URLSearchParams(body);
    if (url.pathname === '/token') {
      if (form.get('client_secret') !== 'shh') return json(401, { error: 'invalid_client' });
      if (form.get('grant_type') === 'refresh_token' ? g.expired : createHash('sha256').update(form.get('code_verifier') || '').digest('base64url') !== challenge || form.get('code') !== 'the-code') return json(400, { error: 'invalid_grant' });
      return json(200, { access_token: `access-${++g.grants}`, expires_in: g.life ?? 3600, scope: g.scope, ...(form.get('code') && { refresh_token: 'refresh-1' }) });
    }
    if (url.pathname === '/revoke') { g.revoked.push(form.get('token')); return json(200, {}); }
    const token = (req.headers.authorization || '').slice(7), { id, params } = JSON.parse(body);
    if (!/^access-\d+$/.test(token) || g.dead.has(token)) return json(401, { error: { status: 'UNAUTHENTICATED' } });
    if (req.headers['mcp-method'] !== 'tools/call' || req.headers['mcp-name'] !== params.name || req.headers['mcp-protocol-version'] !== params._meta['io.modelcontextprotocol/protocolVersion']) return json(400, { error: { message: 'Headers and body differ' } });
    g.calls.push([params.name, params.arguments]);
    if (g.trouble?.length) { const t = g.trouble.shift(); if (t) return json(t.status, { jsonrpc: '2.0', id, error: { code: t.status, message: t.message } }); }
    const out = TOOL[params.name](params.arguments);
    if (out.error && out.status) return json(200, { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: out.error }] } });
    const reply = JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out } });
    if (g.stream) { res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.end(`event: message\ndata: ${reply}\n\n`); }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(reply);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  g.origin = `http://127.0.0.1:${server.address().port}`;
  g.close = () => { server.closeAllConnections(); server.close(); };
  g.count = (name) => g.calls.filter((c) => c[0] === name).length;
  return g;
}

// Starts the plugin's server the way Claude Code does and talks to it over stdin and stdout.
export function plugin(g, env = {}) {
  const dir = env.dir || mkdtempSync(join(tmpdir(), 'slicebook-')), p = spawn(process.execPath, [resolve(import.meta.dirname, '../plugins/slicebook/server.mjs')], {
    cwd: dir, env: { PATH: process.env.PATH, HOME: dir, CLAUDE_PROJECT_DIR: dir, SLICEBOOK_DATA: join(dir, 'data'), SLICEBOOK_NO_OPEN: '1', SLICEBOOK_TEST_ORIGIN: g?.origin || 'http://127.0.0.1:9', SLICEBOOK_CLIENT_ID: 'me', SLICEBOOK_CLIENT_SECRET: 'shh', ...env.set },
  });
  const waiting = new Map(), notes = []; let id = 0, log = '';
  p.stderr.on('data', (d) => { log += d; });
  createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); if (m.id != null && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else notes.push(m); });
  const send = (method, params) => new Promise((r) => { waiting.set(++id, r); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  const use = async (name, args = {}) => { const { result, error } = await send('tools/call', { name, arguments: args, _meta: { progressToken: 'p' } }); return { text: result?.content[0].text ?? error.message, bad: Boolean(error || result.isError) }; };
  const connect = async () => { const r = await use('connect_notebook'), link = r.text.match(/http\S+/)[0]; const page = await fetch(link); return { r, link, page: page.status, html: await page.text() }; };
  return { dir, send, use, connect, notes, raw: (l) => p.stdin.write(l), log: () => log, close: () => p.kill() };
}

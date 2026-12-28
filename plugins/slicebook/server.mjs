#!/usr/bin/env node
// The plugin's tools. The notebook reads the source and writes the lesson, this file builds the page,
// and Claude is told only where the page is. Nothing long passes through the conversation.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { addSource, ask, disconnect, findNotebook, isConnected, isSetUp, openInBrowser, Problem, readData, SETUP, startSignIn, whenReady, writeData } from './google.mjs';
import { lessonQuestion } from './skills/explain-in-3d/engine/ask.mjs';
import { buildFromText } from './skills/explain-in-3d/engine/build.mjs';

const VERSION = '0.1.1';
const str = (description) => ({ type: 'string', description });
const folder = str('Where to save. Default: slicebook-lessons in the project.');
const show = { type: 'boolean', description: 'Open the page in the browser. Default true.' };

const TOOLS = [
  {
    name: 'make_lesson', title: 'Make a 3D lesson',
    description: "Turn a video, web page or the user's own notebook into an interactive 3D lesson page. The notebook writes it, so do not read or summarise the source yourself. Takes 1 to 4 minutes. Adds the url to a Google notebook.",
    inputSchema: { type: 'object', properties: {
      url: str('Public video (with captions) or web page.'),
      notebook: str('Name or link of one of the user\'s notebooks. Alone: teach from all of it. With url: add the url there.'),
      transcript_file: str('Path to a .txt, .md, .srt or .vtt file to use instead of a url. Its text is sent to Google.'),
      focus: str('What the user wants to understand.'), language: str('Language to teach in.'), folder, open: show,
    } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'build_lesson', title: 'Build a page from a lesson file',
    description: 'Build the page from a lesson JSON file on disk, for example after editing one. Works without Google.',
    inputSchema: { type: 'object', properties: { file: str('Path to the lesson file.'), folder, open: show }, required: ['file'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'ask_notebook', title: 'Ask the notebook',
    description: 'Ask a follow-up question. The answer is short and comes from the sources. Default: the source of the last lesson.',
    inputSchema: { type: 'object', properties: { question: str('The question.'), notebook: str('Name or link of another notebook.') }, required: ['question'] },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'connect_notebook', title: 'Connect Google notebooks',
    description: 'Open the Google sign-in so the other tools can use the notebooks of the user.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'disconnect_notebook', title: 'Disconnect Google notebooks',
    description: 'Sign out of Google and delete the saved sign-in from this computer. Lessons and notebooks stay.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  },
];

// ---- Files ----

const home = homedir();
const project = process.env.CLAUDE_PROJECT_DIR && !process.env.CLAUDE_PROJECT_DIR.startsWith('${') ? process.env.CLAUDE_PROJECT_DIR : process.cwd();
const path = (p) => resolve(project, String(p).replace(/^~(?=[/\\]|$)/, home));

// Always a new name: nothing on disk is ever replaced.
function place(title, where) {
  const dir = where ? path(where) : resolve(project) === resolve('/') ? join(home, 'slicebook-lessons') : join(project, 'slicebook-lessons');
  mkdirSync(dir, { recursive: true });
  const base = title.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'lesson';
  for (let n = 1; ; n++) { const p = join(dir, n > 1 ? `${base}-${n}` : base); if (!existsSync(`${p}.html`) && !existsSync(`${p}.json`)) return p; }
}

function publish(raw, args, source) {
  const { lesson, warnings, page } = buildFromText(raw, null, source);
  const at = place(lesson.title, args.folder);
  writeFileSync(`${at}.html`, page); writeFileSync(`${at}.json`, JSON.stringify(lesson, null, 1));
  if (args.open !== false) openInBrowser(`${at}.html`);
  return [`Page: ${at}.html`, `Lesson file, for changes: ${at}.json`, `"${lesson.title}", ${lesson.steps.length} steps: ${lesson.steps.map((s) => s.title).join('; ')}`,
    warnings.length && `Left out: ${warnings.slice(0, 4).join(' ').slice(0, 400)}`].filter(Boolean).join('\n');
}

function readText(file, allowed, most) {
  const p = path(file);
  if (!allowed.includes(extname(p).toLowerCase())) throw new Problem(`That file type does not work here. Use one of: ${allowed.join(', ')}.`);
  if (!existsSync(p) || !statSync(p).isFile()) throw new Problem(`There is no file at ${p}.`);
  if (statSync(p).size > most) throw new Problem(`That file is too large (the limit is ${Math.round(most / 1000)} KB).`);
  return readFileSync(p, 'utf8');
}

// One form per video, so asking twice about the same one does not add it twice.
function tidyUrl(raw) {
  let u; try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`); } catch { throw new Problem('That is not a web address.'); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Problem('Only plain http and https addresses work.');
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const id = host === 'youtu.be' ? u.pathname.slice(1) : /^youtube(-nocookie)?\.com$/.test(host) ? u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] : null;
  if (id && /^[\w-]{6,20}$/.test(id)) return { url: `https://www.youtube.com/watch?v=${id}`, video: true };
  if (host === 'youtu.be' || /^youtube(-nocookie)?\.com$/.test(host)) throw new Problem('That YouTube link is not a single video. Open the video and copy its own link.');
  u.hash = '';
  return { url: u.href, video: false };
}

// ---- The tools ----

const RUN = {
  async connect_notebook() {
    if (isConnected()) return 'Already connected to Google.';
    const link = await startSignIn();
    return `The Google sign-in is open in the browser. If no tab appeared, the user can open this link on this same computer:\n${link}\nAfter signing in there is nothing to report back: make_lesson waits for it.`;
  },

  async disconnect_notebook() {
    return { nothing: 'There was no saved sign-in.', revoked: 'Signed out. Google has withdrawn the access and the saved sign-in is deleted.', local: 'The saved sign-in is deleted from this computer, but Google could not be told. Access can be removed at myaccount.google.com/connections.' }[await disconnect()];
  },

  async build_lesson(args) { return publish(readText(args.file, ['.json', '.txt', '.md'], 500000), args); },

  async ask_notebook(args, { signal }) {
    const last = readData('last.json');
    const from = args.notebook ? { notebook: (await findNotebook(args.notebook, signal)).name } : last;
    if (!from) throw new Problem('There is no lesson yet to ask about. Name a notebook, or make a lesson first.');
    const answer = await ask({ ...from, query: `Answer in at most 120 words, in the language of the question. ${args.question}`.slice(0, 9000) }, signal);
    return answer.length > 1800 ? `${answer.slice(0, 1800)}…` : answer;
  },

  async make_lesson(args, { signal, tell }) {
    if (!args.url && !args.notebook && !args.transcript_file) throw new Problem('Give a video or web address, a notebook, or a transcript file.');
    if (args.url && args.transcript_file) throw new Problem('Give either a url or a transcript file, not both.');
    // Look at what was given before asking anyone to sign in.
    const web = args.url && tidyUrl(args.url), text = args.transcript_file && readText(args.transcript_file, ['.txt', '.md', '.srt', '.vtt'], 1000000);
    if (!isSetUp()) throw new Problem(`${SETUP} Without it, the explain-in-3d skill has a way that needs no setup.`, 'SETUP');
    tell('Opening the notebook');
    const own = args.notebook && (await findNotebook(args.notebook, signal)).name;
    let from = { notebook: own }, source = {};
    if (web || text) {
      const name = text && path(args.transcript_file).split(/[/\\]/).pop();
      const added = await addSource({
        key: web ? web.url : `file ${name} ${text.length} ${hash(text)}`, notebook: own,
        source: web ? { webContent: { url: web.url } } : { textContent: { content: text }, mimeType: 'text/plain', displayName: name.slice(0, 100) },
      }, signal);
      tell('The notebook is reading the source');
      try { await whenReady(added, signal, tell); } catch (e) {
        if (e.code !== 'UNREADABLE') throw e;
        throw new Problem(`The notebook could not read this ${web?.video ? 'video. It must be public or unlisted and have captions. If it has none, save its transcript as a .txt file and use transcript_file' : 'source. It may be behind a login or paywall'}.${e.message ? ` Google said: ${e.message}` : ''}`, 'UNREADABLE');
      }
      from = { notebook: added.name.split('/sources/')[0], sources: [added.name] };
      source = web ? { url: web.url } : { title: name };
    }
    writeData('last.json', from);
    let problem = '', reply = '';
    for (let turn = 0; turn < 2; turn++) {
      tell(turn ? 'Asking the notebook to fix its lesson' : 'The notebook is writing the lesson');
      reply = await ask({ ...from, query: lessonQuestion({ focus: args.focus, language: args.language, problem }) }, signal);
      try { return publish(reply, args, source); } catch (e) { if (e.code) throw e; problem = e.message; }
    }
    const at = `${place('unfinished-lesson', args.folder)}.txt`;
    writeFileSync(at, reply);
    throw new Problem(`The notebook answered twice, but not with a usable lesson (${problem.slice(0, 200)}). Its last reply is in ${at}. Trying again with a narrower focus usually helps.`);
  },
};
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

// ---- Model Context Protocol over stdin and stdout, one JSON message per line ----

const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
const running = new Map();
const SPOKEN = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function check(tool, args) {
  const { properties, required = [] } = tool.inputSchema;
  for (const k of required) if (args[k] === undefined || args[k] === '') throw new Problem(`"${k}" is missing.`);
  for (const [k, v] of Object.entries(args)) {
    if (!properties[k]) throw new Problem(`There is no setting called "${k}". Known: ${Object.keys(properties).join(', ') || 'none'}.`);
    if (typeof v !== properties[k].type) throw new Problem(`"${k}" must be a ${properties[k].type}.`);
  }
}

async function handle({ id, method, params = {} }) {
  if (method === 'notifications/cancelled') { running.get(params.requestId)?.abort(new Problem('Cancelled.')); return; }
  if (id === undefined || id === null) return;
  if (method === 'initialize') { send({ id, result: { protocolVersion: SPOKEN.includes(params.protocolVersion) ? params.protocolVersion : SPOKEN[1], capabilities: { tools: {} }, serverInfo: { name: 'slicebook', title: 'Slicebook', version: VERSION } } }); return; }
  if (method === 'ping') { send({ id, result: {} }); return; }
  if (method === 'tools/list') { send({ id, result: { tools: TOOLS } }); return; }
  if (method !== 'tools/call') { send({ id, error: { code: -32601, message: `Unknown method: ${method}` } }); return; }
  const tool = TOOLS.find((t) => t.name === params.name);
  if (!tool) { send({ id, error: { code: -32602, message: `Unknown tool: ${params.name}` } }); return; }
  const stop = new AbortController(), token = params._meta?.progressToken;
  let n = 0;
  const tell = (message) => { if (token !== undefined) send({ method: 'notifications/progress', params: { progressToken: token, progress: ++n, message } }); };
  running.set(id, stop);
  try {
    const args = params.arguments || {};
    check(tool, args);
    const text = await RUN[tool.name](args, { signal: stop.signal, tell });
    if (!stop.signal.aborted) send({ id, result: { content: [{ type: 'text', text }] } });
  } catch (e) {
    if (!(e instanceof Problem)) console.error(e); // details go to the log, not into the conversation
    if (!stop.signal.aborted) send({ id, result: { isError: true, content: [{ type: 'text', text: e.message }] } });
  } finally { running.delete(id); }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'Not valid JSON.' } }); return; }
  for (const one of Array.isArray(m) ? m : [m]) handle(one);
}).on('close', () => process.exit(0));

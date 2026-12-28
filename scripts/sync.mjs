// The directory version shares its 3D engine, logo and licence with the full plugin.
// Edit them in plugins/slicebook, then run: node scripts/sync.mjs
import { cpSync, rmSync } from 'node:fs';
const from = new URL('../plugins/slicebook/', import.meta.url), to = new URL('../directory/slicebook/', import.meta.url);
export const SHARED = ['skills/explain-in-3d/engine/', '.claude-plugin/icon.png', 'LICENSE'];
for (const p of SHARED) { rmSync(new URL(p, to), { recursive: true, force: true }); cpSync(new URL(p, from), new URL(p, to), { recursive: true }); }

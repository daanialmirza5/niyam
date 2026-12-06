// Repository walker: turns a directory into a list of text files.
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', 'venv', '.venv',
  '__pycache__', 'vendor', 'target', '.idea', '.vscode', 'bower_components', '.gradle', 'out', '.turbo', '.cache']);
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.pdf', '.zip', '.gz', '.tar',
  '.mp4', '.mp3', '.woff', '.woff2', '.ttf', '.eot', '.lock', '.min.js', '.map', '.exe', '.dll', '.so', '.jar', '.class', '.pyc']);
const MAX_BYTES = 1_000_000;
const MAX_FILES = 20_000;

export function walk(root) {
  const files = [];
  const stack = [root];
  while (stack.length && files.length < MAX_FILES) {
    const dir = stack.pop();
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) stack.push(full); continue; }
      if (!e.isFile()) continue;
      const ext = extname(e.name).toLowerCase();
      if (SKIP_EXT.has(ext) || e.name.endsWith('.min.js') || /^package-lock\.json$|^yarn\.lock$|^pnpm-lock/.test(e.name)) continue;
      let size;
      try { size = statSync(full).size; } catch { continue; }
      if (size > MAX_BYTES) continue;
      let buf;
      try { buf = readFileSync(full); } catch { continue; }
      if (buf.subarray(0, 8000).includes(0)) continue; // binary
      files.push({ path: full, rel: relative(root, full).split(sep).join('/'), ext, name: e.name, text: buf.toString('utf8') });
    }
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return files;
}

export function lineOf(text, index) {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

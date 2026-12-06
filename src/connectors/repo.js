// Repository walker: turns a directory into a list of text files.
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', 'venv', '.venv',
  '__pycache__', 'vendor', 'target', '.idea', '.vscode', 'bower_components', '.gradle', 'out', '.turbo', '.cache']);
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.pdf', '.zip', '.gz', '.tar',
  '.mp4', '.mp3', '.woff', '.woff2', '.ttf', '.eot', '.lock', '.min.js', '.map', '.exe', '.dll', '.so', '.jar', '.class', '.pyc']);
const MAX_BYTES = 1_000_000;
const MAX_FILES = 20_000;

// .niyamignore: one pattern per line, gitignore-style subset (dir/, *.ext, path/**).
export function ignoreMatcher(root) {
  let text = '';
  try { text = readFileSync(join(root, '.niyamignore'), 'utf8'); } catch { return () => false; }
  const res = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(p => {
    const dirOnly = p.endsWith('/');
    const body = p.replace(/^\//, '').replace(/\/$/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*').replace(/\?/g, '[^/]');
    const anchored = p.includes('/') && !p.endsWith('/') || p.startsWith('/') || (dirOnly && p.slice(0, -1).includes('/'));
    return new RegExp(`${anchored ? '^' : '(^|/)'}${body}${dirOnly ? '(/|$)' : '($|/)'}`);
  });
  return rel => res.some(r => r.test(rel));
}

export function walk(root) {
  const files = [];
  const stack = [root];
  const ignored = ignoreMatcher(root);
  while (stack.length && files.length < MAX_FILES) {
    const dir = stack.pop();
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      const rel = relative(root, full).split(sep).join('/');
      if (ignored(rel)) continue;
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

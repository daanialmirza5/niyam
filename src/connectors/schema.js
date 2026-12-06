// Schema connectors (Adapter pattern): every storage format is adapted to the
// same shape, { container, name, type, line, file, comment }, so the detection
// pipeline never needs to know where a field came from.
import YAML from 'yaml';
import { lineOf } from './repo.js';

const SQL_KEYWORDS = /^(primary|foreign|unique|constraint|key|index|check|create|exclude)$/i;

export const sqlConnector = {
  id: 'sql', label: 'SQL DDL',
  supports: f => f.ext === '.sql',
  extract(f) {
    const out = [];
    const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?[`"[]?([\w.]+)[`"\]]?\s*\(/gi;
    let m;
    while ((m = re.exec(f.text))) {
      const table = m[1].split('.').pop();
      // Walk to the matching close paren.
      let depth = 1, i = re.lastIndex;
      while (i < f.text.length && depth) { const c = f.text[i]; if (c === '(') depth++; else if (c === ')') depth--; i++; }
      const body = f.text.slice(re.lastIndex, i - 1);
      const bodyStart = re.lastIndex;
      let offset = 0;
      for (const rawLine of body.split('\n')) {
        const line = rawLine.trim();
        const col = /^[`"[]?(\w+)[`"\]]?\s+([A-Za-z]+(?:\s*\([^)]*\))?)/.exec(line);
        if (col && !SQL_KEYWORDS.test(col[1])) {
          const comment = (/--\s*(.*)$/.exec(line) || /\/\*(.*?)\*\//.exec(line) || [])[1] || '';
          out.push({ container: table, name: col[1], type: col[2].toUpperCase(), comment, file: f.rel,
            line: lineOf(f.text, bodyStart + offset + rawLine.indexOf(col[1])), kind: 'column', raw: line });
        }
        offset += rawLine.length + 1;
      }
      re.lastIndex = i;
    }
    return out;
  },
};

export const prismaConnector = {
  id: 'prisma', label: 'Prisma schema',
  supports: f => f.ext === '.prisma',
  extract(f) {
    const out = [];
    const re = /model\s+(\w+)\s*\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(f.text))) {
      const start = m.index + m[0].indexOf('{') + 1;
      let off = 0;
      for (const raw of m[2].split('\n')) {
        const fm = /^\s*(\w+)\s+(\w+)(\??)(.*)$/.exec(raw);
        if (fm && !fm[1].startsWith('@@')) {
          out.push({ container: m[1], name: fm[1], type: fm[2], comment: (/\/\/\s*(.*)$/.exec(raw) || [])[1] || '',
            file: f.rel, line: lineOf(f.text, start + off + raw.indexOf(fm[1])), kind: 'column', raw: raw.trim() });
        }
        off += raw.length + 1;
      }
    }
    return out;
  },
};

// Mongoose, Sequelize, Django and SQLAlchemy models, matched line by line.
export const ormConnector = {
  id: 'orm', label: 'ORM models',
  supports: f => /\.(js|ts|py|mjs|cjs)$/.test(f.ext) && /(new\s+(mongoose\.)?Schema\s*\(|sequelize\.define\(|models\.Model\b|Column\(|declarative_base|DataTypes\.)/.test(f.text),
  extract(f) {
    const out = [];
    const lines = f.text.split('\n');
    let container = (/(?:model\(\s*['"](\w+)|define\(\s*['"](\w+)|class\s+(\w+)\s*\()/.exec(f.text) || []).slice(1).find(Boolean) || f.name;
    lines.forEach((l, idx) => {
      const cls = /^class\s+(\w+)\s*\(/.exec(l); if (cls) container = cls[1];
      const mdl = /model\(\s*['"](\w+)/.exec(l); if (mdl) container = mdl[1];
      let fm = /^\s*(\w+)\s*:\s*\{?\s*(?:type\s*:\s*)?(String|Number|Date|Boolean|Buffer|DataTypes\.\w+|Schema\.Types\.\w+)/.exec(l);
      if (!fm) fm = /^\s*(\w+)\s*=\s*(?:models\.(\w+Field)|(?:db\.)?Column\(\s*(\w+))/.exec(l);
      if (fm) out.push({ container, name: fm[1], type: (fm[2] || fm[3] || '').replace(/^DataTypes\./, ''), comment: (/(?:\/\/|#)\s*(.*)$/.exec(l) || [])[1] || '',
        file: f.rel, line: idx + 1, kind: 'column', raw: l.trim() });
    });
    return out;
  },
};

export const openapiConnector = {
  id: 'openapi', label: 'OpenAPI spec',
  supports: f => /\.(ya?ml|json)$/.test(f.ext) && /["']?(openapi|swagger)["']?\s*:/.test(f.text.slice(0, 400)),
  extract(f) {
    let doc;
    try { doc = f.ext === '.json' ? JSON.parse(f.text) : YAML.parse(f.text); } catch { return []; }
    const out = [];
    const visit = (node, path) => {
      if (!node || typeof node !== 'object') return;
      if (node.properties && typeof node.properties === 'object') {
        for (const [k, v] of Object.entries(node.properties)) {
          const idx = f.text.indexOf(k);
          out.push({ container: path.filter(p => !['components', 'schemas', 'properties', 'content', 'application/json', 'schema'].includes(p)).slice(-1)[0] || 'api',
            name: k, type: v?.type || '', comment: v?.description || '', file: f.rel, line: idx >= 0 ? lineOf(f.text, idx) : 1, kind: 'api_field', raw: `${k}: ${v?.type || ''}` });
          visit(v, [...path, k]);
        }
      }
      for (const [k, v] of Object.entries(node)) if (k !== 'properties') visit(v, [...path, k]);
    };
    visit(doc, []);
    return out;
  },
};

export const SCHEMA_CONNECTORS = [sqlConnector, prismaConnector, ormConnector, openapiConnector];

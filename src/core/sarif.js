// SARIF 2.1.0 export so findings show inline on GitHub pull requests.
const LEVEL = { critical: 'error', high: 'error', medium: 'warning', low: 'note' };
const SCORE = { critical: '9.5', high: '7.5', medium: '5.0', low: '2.0' };

export function toSarif(findings, pack, scan) {
  const fallback = ['README.md', 'package.json'].find(f => scan.stats && true) || 'README.md';
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: {
        name: 'Niyam', informationUri: 'https://github.com/', semanticVersion: '0.1.0',
        rules: pack.rules.map(r => ({
          id: r.id, name: r.id.replace(/-/g, ''),
          shortDescription: { text: r.title.replace(/\{\w+\}/g, '…') },
          fullDescription: { text: r.why || r.title },
          help: { text: (r.steps || []).map((s, i) => `${i + 1}. ${s}`).join('\n'), markdown: (r.steps || []).map(s => `- ${s}`).join('\n') },
          properties: { tags: ['privacy', 'dpdp', r.obligation, ...(r.cite || [])], 'security-severity': SCORE[r.severity] },
        })),
      } },
      results: findings.map(f => ({
        ruleId: f.ruleId, level: LEVEL[f.severity] || 'warning',
        message: { text: `${f.title} (DPDP ${f.citations.join(', ')})` },
        partialFingerprints: { niyam: f.fingerprint },
        locations: [{ physicalLocation: { artifactLocation: { uri: f.file || fallback }, region: { startLine: f.line || 1 } } }],
      })),
    }],
  };
}

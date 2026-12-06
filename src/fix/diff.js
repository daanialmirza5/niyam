// Minimal unified diff (LCS) for previewing generated patches.
export function unifiedDiff(path, before, after, context = 3) {
  const a = before == null ? [] : before.split('\n');
  const b = after == null ? [] : after.split('\n');
  if (a.length * b.length > 4_000_000) return `--- a/${path}\n+++ b/${path}\n@@ file too large to diff @@`;
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push([' ', a[i], i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(['-', a[i], i, j]); i++; }
    else { ops.push(['+', b[j], i, j]); j++; }
  }
  while (i < n) { ops.push(['-', a[i], i, j]); i++; }
  while (j < m) { ops.push(['+', b[j], i, j]); j++; }
  // Group into hunks with context.
  const out = [`--- ${before == null ? '/dev/null' : 'a/' + path}`, `+++ ${after == null ? '/dev/null' : 'b/' + path}`];
  let k = 0;
  while (k < ops.length) {
    if (ops[k][0] === ' ') { k++; continue; }
    const start = Math.max(0, k - context);
    let end = k;
    while (end < ops.length) {
      if (ops[end][0] !== ' ') { end++; continue; }
      let run = 0; while (end + run < ops.length && ops[end + run][0] === ' ') run++;
      if (run > context * 2 || end + run >= ops.length) { end = Math.min(ops.length, end + context); break; }
      end += run;
    }
    const h = ops.slice(start, end);
    const aStart = h[0][2] + 1, bStart = h[0][3] + 1;
    out.push(`@@ -${aStart},${h.filter(o => o[0] !== '+').length} +${bStart},${h.filter(o => o[0] !== '-').length} @@`);
    for (const o of h) out.push(o[0] + o[1]);
    k = end;
  }
  return out.join('\n');
}

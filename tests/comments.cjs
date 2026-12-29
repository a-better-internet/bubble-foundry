// Static check: a line comment must not swallow code. A `//` comment added at the end of a line that continues with
// more statements silently disables them (this happened three times in index.html). Flags comments whose text
// contains statement-like code ending in `;`.
const fs = require('fs'); const path = require('path');
const lines = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8').split('\n'); const bad = [];
lines.forEach((l, n) => {
  let i = l.indexOf('//'); while (i >= 0 && (l[i - 1] === ':' || l[i - 1] === '\\')) i = l.indexOf('//', i + 2);   // skip URLs and escapes
  if (i < 0) return; const tail = l.slice(i + 2);
  if (/(\bconst |\blet |\bvar |this\.\w+\[|ctx\.\w+\(|\$\(|\bvec[234] \w+=|\bfloat \w+=|\w+\s*=\s*[^=\s]).*;\s*$/.test(tail) || /;\s*(const|let|if|for|return)\b/.test(tail))
    bad.push(`${n + 1}: ${l.trim().slice(0, 160)}`);
});
if (bad.length) { console.log('FAIL comments swallowing code:\n' + bad.join('\n')); process.exit(1); }
console.log('PASS no comment swallows code');

// Checks that docs/dev/CALX.md quotes real code: node docs/dev/calx-examples/check_quotes.mjs
//
// A ```calx block whose first line is `// file: <path>` must consist of lines that are in that
// file (compared without leading or trailing space; blank lines and `// ...` lines are skipped).
// The path is relative to docs/dev/calx-examples, or to the repository root when it starts with
// `engine/`, `proxy/`, `tools/` or `docs/`. A block without that line is not checked, and is
// only used for command lines, output and Calx that is shown as wrong.
//
// A table row that links an errors/ file and quotes a message in a double-backtick span must
// quote the message the file's first line promises.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const guide = fs.readFileSync(path.join(root, 'docs', 'dev', 'CALX.md'), 'utf8').replace(/\r/g, '');
const lines = guide.split('\n');
let bad = 0;
let blocks = 0;
let rows = 0;

function resolve(p) {
  return /^(engine|proxy|tools|docs)\//.test(p) ? path.join(root, p) : path.join(here, p);
}

for (let i = 0; i < lines.length; i++) {
  if (lines[i].startsWith('```calx') ) {
    const start = i + 1;
    let end = start;
    while (!lines[end].startsWith('```')) end++;
    const body = lines.slice(start, end);
    i = end;
    const m = /^\/\/ file: (\S+)/.exec(body[0] || '');
    if (!m) continue;
    blocks++;
    const file = resolve(m[1]);
    if (!fs.existsSync(file)) {
      console.log(`CALX.md:${start}: no such file ${m[1]}`);
      bad++;
      continue;
    }
    const have = new Set(fs.readFileSync(file, 'utf8').replace(/\r/g, '').split('\n').map(l => l.trim()));
    for (let k = 1; k < body.length; k++) {
      const t = body[k].trim();
      if (t === '' || t === '// ...') continue;
      // A trailing comment added for the guide may be cut off the quoted line.
      const code = t.replace(/\s+\/\/ .*$/, '');
      const ok = have.has(t) || [...have].some(h => h === code || h.replace(/\s+\/\/ .*$/, '') === code);
      if (!ok) {
        console.log(`CALX.md:${start + k}: not in ${m[1]}: ${t}`);
        bad++;
      }
    }
  }
}

for (let i = 0; i < lines.length; i++) {
  const link = /\(calx-examples\/(errors\/e\d+[^)]*)\)/.exec(lines[i]);
  const span = /`` (.+?) ``/.exec(lines[i]);
  if (!link || !span) continue;
  rows++;
  const file = resolve(link[1]);
  if (!fs.existsSync(file)) {
    console.log(`CALX.md:${i + 1}: no such file ${link[1]}`);
    bad++;
    continue;
  }
  const first = fs.readFileSync(file, 'utf8').replace(/\r/g, '').split('\n')[0];
  const want = first.replace(/^\/\/ expect: error: /, '');
  if (span[1] !== want) {
    console.log(`CALX.md:${i + 1}: ${link[1]} says\n    ${want}\n  but the guide quotes\n    ${span[1]}`);
    bad++;
  }
}

console.log(`${blocks} code blocks and ${rows} error rows checked, ${bad} wrong`);
process.exit(bad ? 1 : 0);

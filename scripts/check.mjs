// Zero-install CLI runner sharing the exact DOM-independent src/core engine.
// Usage: node scripts/check.mjs <pattern.json | -> [--repair] [--row <1-based>] [--preserve left|right] [--json]

import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const args = process.argv.slice(2);
let fileArg = '';
let wantRepair = false;
let wantJson = false;
let rowArg = '';
let hasRowFlag = false;
let preserve = 'left';
let hasPreserveFlag = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--repair') wantRepair = true;
  else if (arg === '--json') wantJson = true;
  else if (arg === '--row') {
    if (i + 1 >= args.length) {
      console.error('--row requires a positive integer value.');
      process.exit(2);
    }
    hasRowFlag = true;
    rowArg = args[++i];
  } else if (arg === '--preserve') {
    if (i + 1 >= args.length) {
      console.error('--preserve requires "left" or "right".');
      process.exit(2);
    }
    hasPreserveFlag = true;
    preserve = args[++i];
  } else if (arg === '-h' || arg === '--help') {
    console.log('Usage: node scripts/check.mjs <pattern.json | -> [--repair] [--row N] [--preserve left|right] [--json]');
    process.exit(0);
  } else if (!arg.startsWith('-') || arg === '-') {
    fileArg = arg;
  } else {
    console.error(`Unknown flag: ${arg}`);
    process.exit(2);
  }
}

if (!fileArg) {
  console.error('Missing pattern JSON path (or "-" for stdin).');
  process.exit(2);
}
if (preserve !== 'left' && preserve !== 'right') {
  console.error('--preserve must be "left" or "right".');
  process.exit(2);
}
if ((hasRowFlag || hasPreserveFlag) && !wantRepair) {
  console.error('--row and --preserve require --repair.');
  process.exit(2);
}

let raw = '';
try {
  raw = fileArg === '-'
    ? fs.readFileSync(0, 'utf8')
    : fs.readFileSync(path.resolve(process.cwd(), fileArg), 'utf8');
} catch (err) {
  console.error(`Failed to read input: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
}

// Bundle src/core once in memory so the CLI uses the exact production TypeScript rules.
const bundled = await build({
  stdin: {
    contents: `
      export { checkPattern } from './src/core/check.ts';
      export { formatPlainReport, parsePatternJson } from './src/core/io.ts';
      export { suggestRepair } from './src/core/repair.ts';
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
});

const code = bundled.outputFiles[0].text;
const core = await import(`data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`);

const parsed = core.parsePatternJson(raw);
if ('error' in parsed) {
  console.error(`Invalid pattern JSON: ${parsed.error}`);
  process.exit(2);
}

const report = core.checkPattern(parsed.pattern);
let repair = null;
if (wantRepair) {
  let targetIndex = -1;
  if (hasRowFlag) {
    if (!/^[1-9][0-9]*$/.test(rowArg)) {
      console.error('--row must be a positive integer.');
      process.exit(2);
    }
    targetIndex = Number(rowArg) - 1;
    if (report.rows.length > 0 && targetIndex >= report.rows.length) {
      console.error(`--row ${rowArg} is out of range (traced ${report.rows.length} ${report.rows.length === 1 ? 'row' : 'rows'}).`);
      process.exit(2);
    }
  } else {
    targetIndex = report.rows.findIndex(r =>
      r.checks.mirror.verdict === 'fail'
      || r.checks.edge.verdict === 'fail'
      || r.checks.edgeDec.verdict === 'fail'
      || r.checks.singleEdge.verdict === 'fail',
    );
    if (targetIndex === -1) targetIndex = 0;
  }
  if (report.rows.length > 0) {
    repair = core.suggestRepair(parsed.pattern, targetIndex, preserve);
  }
}

if (wantJson) {
  console.log(JSON.stringify({ report, repair }, null, 2));
} else {
  console.log(core.formatPlainReport(parsed.pattern, report, repair));
}

const hasIssue = Boolean(report.stopped) || report.rows.some(r =>
  r.checks.count.verdict === 'fail'
  || r.checks.mirror.verdict === 'fail'
  || r.checks.edge.verdict === 'fail'
  || r.checks.edgeDec.verdict === 'fail'
  || r.checks.singleEdge.verdict === 'fail'
  || r.checks.mirror.verdict === 'unavailable'
  || r.trace.lostGaps.length > 0,
);
process.exit(hasIssue ? 1 : 0);

// CLI runner sharing the DOM-independent checker.
// Usage: node scripts/check.mjs <pattern-or-witness-or-intent.json | -> [--witness | --intent] [--repair] [--row <1-based>] [--preserve left|right] [--json]

import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const args = process.argv.slice(2);
let fileArg = '';
let wantWitness = false;
let wantIntent = false;
let wantRepair = false;
let wantJson = false;
let rowArg = '';
let hasRowFlag = false;
let preserve = 'left';
let hasPreserveFlag = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--witness') wantWitness = true;
  else if (arg === '--intent') wantIntent = true;
  else if (arg === '--repair') wantRepair = true;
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
    console.log('Usage: node scripts/check.mjs <pattern-or-witness-or-intent.json | -> [--witness | --intent] [--repair] [--row N] [--preserve left|right] [--json]');
    process.exit(0);
  } else if (!arg.startsWith('-') || arg === '-') {
    if (fileArg) {
      console.error('Pass exactly one pattern JSON path or "-" for stdin.');
      process.exit(2);
    }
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
if (wantWitness && wantIntent) {
  console.error('--intent cannot be combined with --witness.');
  process.exit(2);
}
if (wantWitness && (wantRepair || hasRowFlag || hasPreserveFlag)) {
  console.error('--witness cannot be combined with --repair, --row, or --preserve.');
  process.exit(2);
}
if (wantIntent && (wantRepair || hasRowFlag || hasPreserveFlag)) {
  console.error('--intent cannot be combined with --repair, --row, or --preserve.');
  process.exit(2);
}
if (hasRowFlag && (!/^[1-9][0-9]*$/.test(rowArg) || !Number.isSafeInteger(Number(rowArg)))) {
  console.error('--row must be a positive integer.');
  process.exit(2);
}

// Bundle src/core once in memory so the CLI uses the exact production TypeScript rules.
const bundled = await build({
  stdin: {
    contents: `
      export { checkPattern } from './src/core/check.ts';
      export { formatPlainReport, parsePatternJson, MAX_PATTERN_JSON_CHARS } from './src/core/io.ts';
      export { suggestRepair } from './src/core/repair.ts';
      export { formatWitnessReport, isWitnessCaseEnvelope, parseWitnessCaseJson, MAX_WITNESS_FILE_BYTES } from './src/core/witness-file.ts';
      export {
        evaluateIntentTestJson,
        formatIntentTestReport,
        isIntentTestEnvelope,
        MAX_INTENT_TEST_BYTES,
        MAX_INTENT_TEST_CHARS,
      } from './src/core/intent-test.ts';
      export {
        evaluateAnyIntentTestJson,
        formatIntentTestV2Report,
      } from './src/core/intent-test-v2.ts';
    `,
    resolveDir: path.resolve(import.meta.dirname, '..'),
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

let raw;
let rawExact;
let rawByteLength = 0;
try {
  const stream = fileArg === '-' ? process.stdin : fs.createReadStream(fileArg);
  const chunks = [];
  let size = 0;
  const maxBytes = wantIntent ? core.MAX_INTENT_TEST_BYTES : core.MAX_PATTERN_JSON_CHARS * 3;
  for await (const chunk of stream) {
    size += chunk.length;
    // A UTF-16 code unit takes at most three UTF-8 bytes in valid input.
    if (size > maxBytes) {
      throw new Error(wantIntent ? 'Intent test input exceeds the maximum size (256 KiB).' : 'JSON input exceeds the maximum size.');
    }
    chunks.push(chunk);
  }
  const buf = Buffer.concat(chunks);
  rawByteLength = buf.byteLength;
  raw = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  rawExact = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
} catch (err) {
  console.error(`Failed to read input: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
}

function runWitness(raw) {
  if (wantRepair || hasRowFlag || hasPreserveFlag) {
    console.error('Witness files do not support --repair, --row, or --preserve.');
    return 2;
  }
  if (Buffer.byteLength(raw, 'utf8') > core.MAX_WITNESS_FILE_BYTES) {
    console.error('Witness file exceeds the 256 KiB limit.');
    return 2;
  }
  const witness = core.parseWitnessCaseJson(raw);
  if ('error' in witness) {
    console.error(`Invalid witness JSON: ${witness.error}`);
    return 2;
  }
  if (wantJson) {
    console.log(JSON.stringify({
      baseline: witness.baseline.pattern,
      draft: witness.draft,
      report: witness.report,
      comparison: witness.comparison,
    }, null, 2));
  } else {
    console.log(core.formatWitnessReport(witness.baseline.pattern, witness.draft, witness.report, witness.comparison));
  }
  return witness.comparison.status === 'compared' && witness.comparison.firstRegression ? 1 : 0;
}

function runIntent(raw, byteLength = Buffer.byteLength(raw, 'utf8')) {
  if (wantRepair || hasRowFlag || hasPreserveFlag) {
    console.error('Intent test files do not support --repair, --row, or --preserve.');
    return 2;
  }
  if (byteLength > core.MAX_INTENT_TEST_BYTES) {
    console.error('Intent test file exceeds the 256 KiB limit.');
    return 2;
  }
  if (raw.length > core.MAX_INTENT_TEST_CHARS) {
    console.error(`Intent test input exceeds the ${core.MAX_INTENT_TEST_CHARS.toLocaleString('en-US')}-character limit.`);
    return 2;
  }
  const parsed = core.evaluateAnyIntentTestJson(raw);
  if ('error' in parsed) {
    console.error(`Invalid intent test JSON: ${parsed.error}`);
    return 2;
  }
  if (parsed.evaluated.version === 2) {
    const { envelope, overallStatus, targetOutcomes, hasOtherFindings, report } = parsed.evaluated.result;
    if (wantJson) {
      console.log(JSON.stringify({
        format: envelope.format,
        version: envelope.version,
        targets: envelope.targets,
        overallStatus,
        targetOutcomes,
        hasOtherFindings,
        report,
      }, null, 2));
    } else {
      console.log(core.formatIntentTestV2Report(parsed.evaluated.result));
    }
    if (overallStatus === 'unavailable') return 2;
    if (overallStatus === 'mismatch' || hasOtherFindings) return 1;
    return 0;
  }
  const { envelope, outcome, report } = parsed.evaluated.result;
  if (wantJson) {
    console.log(JSON.stringify({
      format: envelope.format,
      version: envelope.version,
      target: envelope.target,
      outcome,
      report,
    }, null, 2));
  } else {
    console.log(core.formatIntentTestReport(parsed.evaluated.result));
  }
  if (outcome.status === 'unavailable') return 2;
  if (outcome.status === 'mismatch' || outcome.hasOtherFindings) return 1;
  return 0;
}

function runPattern(raw) {
  const parsed = core.parsePatternJson(raw);
  if ('error' in parsed) {
    console.error(`Invalid pattern JSON: ${parsed.error}`);
    return 2;
  }

  const report = core.checkPattern(parsed.pattern);
  let repair = null;
  if (wantRepair) {
    let targetIndex = -1;
    if (hasRowFlag) {
      targetIndex = Number(rowArg) - 1;
      if (report.rows.length > 0 && targetIndex >= report.rows.length) {
        console.error(`--row ${rowArg} is out of range (traced ${report.rows.length} ${report.rows.length === 1 ? 'row' : 'rows'}).`);
        return 2;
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

  return report.stopped ? 2 : report.rows.some(row => row.findings.length > 0) ? 1 : 0;
}

if (wantIntent) {
  process.exitCode = runIntent(rawExact, rawByteLength);
} else if (wantWitness || core.isWitnessCaseEnvelope(raw)) {
  process.exitCode = runWitness(raw);
} else if (core.isIntentTestEnvelope(raw)) {
  process.exitCode = runIntent(rawExact, rawByteLength);
} else {
  process.exitCode = runPattern(raw);
}

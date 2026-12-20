// Reproducible mutation check for Pattern Witness.
// Copies the project into a temporary directory (never mutating the working tree),
// injects targeted defects one at a time and checks for failing test assertions.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const repoRoot = process.cwd();
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pattern-witness-mut-'));

const mutations = [
  {
    name: 'Omit turn reversal',
    file: 'src/core/trace.ts',
    target: "direction === 'ltr' ? consumed + offset + 1 : inputWidth - consumed - offset",
    replacement: 'consumed + offset + 1',
  },
  {
    name: 'Shift mirror reflection by 1',
    file: 'src/core/check.ts',
    target: '2 * gap + 1 - position',
    replacement: '2 * gap - position',
  },
  {
    name: 'Check counts alone (ignore mirror failures)',
    file: 'src/core/check.ts',
    target: "if (mismatches.length) return { verdict: 'fail', message: `Some shaping operations lack a reflected counterpart${suffix}.`, mismatches };",
    replacement: "if (mismatches.length) return { verdict: 'pass', message: 'Ignored mismatches.' };",
  },
  {
    name: 'Retain gap after decrease crosses it',
    file: 'src/core/trace.ts',
    target: 'const primaryOutput = primaryInput === null || primaryLost ? null : outputBoundary.get(primaryInput)!;',
    replacement: 'const primaryOutput = primaryInput === null ? null : (outputBoundary.get(primaryInput) ?? primaryInput);',
  },
  {
    name: 'Drop fail->worse-fail downstream regression check',
    file: 'src/core/repair-diff.ts',
    target: "if (finding.kind === 'fail' && !regressedFailRules.has(finding.rule)) {",
    replacement: 'if (false) {',
  },
  {
    name: 'Break swapSatisfiesMirror off-by-1',
    file: 'src/core/repair-operations.ts',
    target: 'const reflected = 2 * gap + 1 - pos;',
    replacement: 'const reflected = 2 * gap - pos;',
  },
  {
    name: 'Allow exact-edge widening on width 1',
    file: 'src/core/check.ts',
    target: 'if (inputWidth < 2) {',
    replacement: 'if (inputWidth < 1) {',
  },
  {
    name: 'Allow non-ASCII BOM whitespace in parseRow',
    file: 'src/core/parse.ts',
    target: 'text.matchAll(/[^ \\t\\r\\n]+/g)',
    replacement: 'text.matchAll(/\\S+/g)',
  },
  {
    name: 'Allow exact-edge narrowing on width < 4',
    file: 'src/core/check.ts',
    target: 'if (inputWidth < 4) {',
    replacement: 'if (inputWidth < 2) {',
  },
  {
    name: 'Corrupt inc3 production count from 3 to 2',
    file: 'src/core/parse.ts',
    target: 'export const production: Record<Stitch, number> = { sc: 1, inc: 2, inc3: 3, dec: 1 };',
    replacement: 'export const production: Record<Stitch, number> = { sc: 1, inc: 2, inc3: 2, dec: 1 };',
  },
  {
    name: 'Flip single-edge target side',
    file: 'src/core/check.ts',
    target: "const target = edgeSide === 'left' ? 1 : trace.inputWidth;",
    replacement: "const target = edgeSide === 'left' ? trace.inputWidth : 1;",
  },
  {
    name: 'Ignore which marker was lost during replay',
    file: 'src/core/repair-diff.ts',
    target: 'const origin = finding.markerOrigin;',
    replacement: 'const origin = undefined;',
  },
  {
    name: 'Drop shared-ancestor classification in stitch lineage',
    file: 'src/core/lineage.ts',
    target: 'tracedOutputs.length > 1',
    replacement: 'false',
  },
  {
    name: 'Skip witness file version check',
    file: 'src/core/witness-file.ts',
    target: 'if (parsed.version !== WITNESS_CASE_VERSION) {',
    replacement: 'if (false) {',
  },
  {
    name: 'Merge same-gap replacement marker with original placement',
    file: 'src/core/marker-journey.ts',
    target: 'id: `r${row.number}:g${gap}`,',
    replacement: 'id: `r0:g${gap}`,',
  },
  {
    name: 'Drop silent shaping placement diff in baseline compare',
    file: 'src/core/baseline.ts',
    target: 'if (!removed.length && !added.length) return undefined;',
    replacement: 'if (true) return undefined;',
  },
  {
    name: 'Omit earlier marker losses in replacement preview',
    file: 'src/core/replacement-preview.ts',
    target: "if (f.kind === 'loss') earlierLosses.push(f);",
    replacement: 'if (false) earlierLosses.push(f);',
  },
  {
    name: 'Flip net stitch delta sign in balance audit',
    file: 'src/core/balance.ts',
    target: 'delta: row.trace.outputWidth - row.trace.inputWidth,',
    replacement: 'delta: row.trace.inputWidth - row.trace.outputWidth,',
  },
  {
    name: 'Break repeat normalizer grouping count',
    file: 'src/core/op-audit.ts',
    target: 'parts.push(count === 1 ? stitch : `${count}${stitch}`);',
    replacement: 'parts.push(stitch);',
  },
  {
    name: 'Drop stacked shaping detection in cadence analysis',
    file: 'src/core/cadence.ts',
    target: "if (prevStitch && op.stitch !== 'sc') {",
    replacement: 'if (false) {',
  },
  {
    name: 'Drop missing expected increase detection',
    file: 'src/core/expected-increases.ts',
    target: 'const missing = expected.filter(p => !observedSet.has(p));',
    replacement: 'const missing: number[] = [];',
  },
  {
    name: 'Skip duplicate-key rejection in intent test scanner',
    file: 'src/core/intent-test.ts',
    target: 'if (top.keys.has(key)) return `Duplicate JSON field ${JSON.stringify(formatToken(key))}.`;',
    replacement: 'if (false) return `Duplicate JSON field ${JSON.stringify(formatToken(key))}.`;',
  },
  {
    name: 'Skip intent test version check',
    file: 'src/core/intent-test.ts',
    target: 'if (parsed.version !== INTENT_TEST_VERSION) return { error: `Unsupported intent test version; expected ${INTENT_TEST_VERSION}.` };',
    replacement: 'if (false) return { error: `Unsupported intent test version; expected ${INTENT_TEST_VERSION}.` };',
  },
  {
    name: 'Skip inc3/dec unavailability check in intent test replay',
    file: 'src/core/intent-test.ts',
    target: "if (comparison.status === 'unavailable' || comparison.status === 'unset') {",
    replacement: "if (comparison.status === 'unset') {",
  },
  {
    name: 'Skip inputWidth mismatch check in intent test replay',
    file: 'src/core/intent-test.ts',
    target: 'if (checkedRow.trace.inputWidth !== target.inputWidth) {',
    replacement: 'if (false) {',
  },
  {
    name: 'Skip strictly-ascending/distinct increases check in intent test',
    file: 'src/core/intent-test.ts',
    target: 'if (pos <= prev) return \'Field "target.increases" must contain strictly increasing unique positions.\';',
    replacement: 'if (false) return \'Field "target.increases" must contain strictly increasing unique positions.\';',
  },
  {
    name: 'Omit ascending sort of originalPositions in placement alternatives',
    file: 'src/core/placement-alternatives.ts',
    target: 'const sortedOrig = incOps.map(op => op.inputs[0]).sort((a, b) => a - b);',
    replacement: 'const sortedOrig = incOps.map(op => op.inputs[0]);',
  },
  {
    name: 'Ignore inc3/dec exclusion in placement alternatives',
    file: 'src/core/placement-alternatives.ts',
    target: "const unsupportedOp = trace.operations.find(op => op.stitch !== 'sc' && op.stitch !== 'inc');",
    replacement: 'const unsupportedOp = undefined;',
  },
  {
    name: 'Allow width > 24 in placement alternatives',
    file: 'src/core/placement-alternatives.ts',
    target: 'if (trace.inputWidth > MAX_ALTERNATIVE_WIDTH) {',
    replacement: 'if (false) {',
  },
  {
    name: 'Drop new downstream marker-loss regression in alternative replay',
    file: 'src/core/alternative-replay.ts',
    target: "status: diff.regressions.length > 0 ? 'regression' : 'no-regression',",
    replacement: "status: 'no-regression',",
  },
  {
    name: 'Silently ignore later targets in v2 multi-row Intent Test replay',
    file: 'src/core/intent-test-v2.ts',
    target: 'for (const target of intentTest.targets) {',
    replacement: 'for (const target of intentTest.targets.slice(0, 1)) {',
  },
];

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

let survived = 0;
function runTests() {
  const vitest = path.join(tempDir, 'node_modules', 'vitest', 'vitest.mjs');
  const result = spawnSync(process.execPath, [vitest, 'run', '--reporter=json'], {
    cwd: tempDir, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  try {
    const report = JSON.parse(result.stdout);
    if (report.numTotalTests > 0 && (result.status === 0 || result.status === 1)) return report;
  } catch {
    // Missing JSON means the test runner failed to produce a report.
  }
  throw new Error(`Vitest did not complete (exit ${result.status}): ${result.stderr || result.stdout}`);
}

try {
  for (const file of ['package.json', 'tsconfig.json', 'vite.config.ts']) {
    if (fs.existsSync(path.join(repoRoot, file))) {
      fs.copyFileSync(path.join(repoRoot, file), path.join(tempDir, file));
    }
  }
  for (const dir of ['src', 'tests', 'examples', 'scripts']) {
    copyDir(path.join(repoRoot, dir), path.join(tempDir, dir));
  }

  const nodeModulesSrc = path.join(repoRoot, 'node_modules');
  const nodeModulesDest = path.join(tempDir, 'node_modules');
  fs.symlinkSync(nodeModulesSrc, nodeModulesDest, process.platform === 'win32' ? 'junction' : 'dir');

  const baseline = runTests();
  if (!baseline.success) {
    const failed = baseline.testResults.filter(result => result.status === 'failed');
    throw new Error(`Unmodified suite failed in the isolated workspace:\n${failed.map(result => `${result.name}: ${result.message}`).join('\n')}`);
  }
  console.log(`Baseline: ${baseline.numPassedTests} tests passed. Running ${mutations.length} isolated mutations.\n`);
  for (const m of mutations) {
    const filePath = path.join(tempDir, m.file);
    const original = fs.readFileSync(filePath, 'utf8');
    if (!original.includes(m.target)) {
      throw new Error(`Mutation target not found for "${m.name}" in ${m.file}`);
    }
    fs.writeFileSync(filePath, original.replace(m.target, m.replacement), 'utf8');
    try {
      const report = runTests();
      if (report.numFailedTests > 0 && report.numTotalTests === baseline.numTotalTests) {
        const tests = report.testResults.flatMap(file => file.assertionResults)
          .filter(test => test.status === 'failed');
        console.log(`CAUGHT   | ${m.name} (${tests[0].title})`);
      } else if (report.success) {
        console.log(`SURVIVED | ${m.name}`);
        survived++;
      } else {
        throw new Error(`“${m.name}” prevented the complete suite from running.`);
      }
    } finally {
      fs.writeFileSync(filePath, original, 'utf8');
    }
  }

  console.log(`\nSummary: ${mutations.length - survived}/${mutations.length} mutations caught.`);
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

if (survived > 0) process.exit(1);

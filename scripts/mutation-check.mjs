// Reproducible mutation check for Pattern Witness.
// Copies the project into a temporary directory (never mutating the working tree),
// injects 8 targeted defects one at a time, and verifies the Vitest suite catches each one.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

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
    target: "if (mismatches.length) return { verdict: 'fail', message: 'Some shaping operations lack a reflected counterpart.', mismatches };",
    replacement: "if (mismatches.length) return { verdict: 'pass', message: 'Ignored mismatches.' };",
  },
  {
    name: 'Retain gap after decrease crosses it',
    file: 'src/core/trace.ts',
    target: 'outputGap: inputGap === null || lostBy ? null : leftOutputs,',
    replacement: 'outputGap: inputGap === null ? null : leftOutputs,',
  },
  {
    name: 'Drop fail->worse-fail downstream regression check',
    file: 'src/core/repair.ts',
    target: "else if (finding.kind === 'fail' && !regressedFailRules.has(finding.rule)) {",
    replacement: 'else if (false) {',
  },
  {
    name: 'Break swapSatisfiesMirror off-by-1',
    file: 'src/core/repair.ts',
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
try {
  for (const file of ['package.json', 'tsconfig.json', 'vite.config.ts']) {
    if (fs.existsSync(path.join(repoRoot, file))) {
      fs.copyFileSync(path.join(repoRoot, file), path.join(tempDir, file));
    }
  }
  copyDir(path.join(repoRoot, 'src'), path.join(tempDir, 'src'));
  copyDir(path.join(repoRoot, 'tests'), path.join(tempDir, 'tests'));

  const nodeModulesSrc = path.join(repoRoot, 'node_modules');
  const nodeModulesDest = path.join(tempDir, 'node_modules');
  fs.symlinkSync(nodeModulesSrc, nodeModulesDest, process.platform === 'win32' ? 'junction' : 'dir');

  console.log(`Running ${mutations.length} mutations in isolated temp workspace...\n`);
  for (const m of mutations) {
    const filePath = path.join(tempDir, m.file);
    const original = fs.readFileSync(filePath, 'utf8');
    if (!original.includes(m.target)) {
      throw new Error(`Mutation target not found for "${m.name}" in ${m.file}`);
    }
    fs.writeFileSync(filePath, original.replace(m.target, m.replacement), 'utf8');
    try {
      execSync('npx vitest run', { cwd: tempDir, stdio: 'pipe', encoding: 'utf8' });
      console.log(`SURVIVED | ${m.name}`);
      survived++;
    } catch (err) {
      const output = `${err.stdout ?? ''}\n${err.stderr ?? ''}`;
      const fileSummary = output.match(/Test Files\s+[^\n]+/)?.[0]?.trim() ?? 'failed';
      console.log(`CAUGHT   | ${m.name} (${fileSummary})`);
    } finally {
      fs.writeFileSync(filePath, original, 'utf8');
    }
  }

  console.log(`\nSummary: ${mutations.length - survived}/${mutations.length} mutations caught.`);
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

if (survived > 0) process.exit(1);

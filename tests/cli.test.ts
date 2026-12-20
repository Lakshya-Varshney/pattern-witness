import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path, { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const cli = resolve('scripts/check.mjs');

function run(args: string[], input?: string | Buffer) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', input });
  if (result.error) throw result.error;
  return result;
}

describe('terminal checker', () => {
  it('runs outside the checkout and reports exit codes for a pass, a finding, and a trace stop', () => {
    const pattern = (text: string, edge = false) => JSON.stringify({
      width: '4', direction: 'rtl', confirmTurning: true, rows: [{ text, edge }],
    });
    const pass = run(['-', '--json'], pattern('inc 2sc inc', true));
    expect(pass.status, pass.stderr).toBe(0);
    expect(JSON.parse(pass.stdout).report.rows[0].checks.edge.verdict).toBe('pass');

    const issue = run(['-'], pattern('4sc', true));
    expect(issue.status).toBe(1);
    expect(issue.stdout).toContain('edge=fail');

    const stopped = run(['-'], pattern('dc 3sc'));
    expect(stopped.status).toBe(2);
    expect(stopped.stdout).toContain('STOPPED at row 1');
  });

  it('rejects ambiguous paths and oversized stdin with a useful error', () => {
    const paths = run(['first.json', 'second.json']);
    expect(paths.status).toBe(2);
    expect(paths.stderr).toContain('exactly one');
    const oversized = run(['-'], ' '.repeat(800_000));
    expect(oversized.status).toBe(2);
    expect(oversized.stderr).toContain('exceeds the maximum size');
  });

  it('replays witness case JSON files with regression exit codes and rejects invalid witnesses', () => {
    const baseline = {
      width: '8',
      marker: '6',
      direction: 'ltr',
      confirmTurning: true,
      rows: [
        { text: 'inc 3sc inc 3sc', expected: '10', setup: 'uncounted' },
        { text: '2dec 6sc', expected: '8', mirror: true, setup: 'uncounted' },
      ],
    };
    const same = JSON.stringify({ format: 'pattern-witness-case', version: 1, baseline, draft: baseline });
    const passRes = run(['-', '--witness'], same);
    expect(passRes.status, passRes.stderr).toBe(0);
    expect(passRes.stdout).toContain('First new consequence: none');

    const regDraft = {
      ...baseline,
      rows: [{ ...baseline.rows[0], text: 'sc inc 5sc inc' }, baseline.rows[1]],
    };
    const regRaw = JSON.stringify({ format: 'pattern-witness-case', version: 1, baseline, draft: regDraft });
    // Auto-detects witness envelope even without --witness.
    const regRes = run(['-'], regRaw);
    expect(regRes.status, regRes.stderr).toBe(1);
    expect(regRes.stdout).toContain('2dec');
    expect(regRes.stdout).toContain('physical 7-8');

    const jsonRes = run(['-', '--witness', '--json'], regRaw);
    expect(jsonRes.status).toBe(1);
    expect(JSON.parse(jsonRes.stdout).comparison.firstRegression).toMatchObject({ row: 2, kind: 'loss' });

    const badVer = run(['-'], JSON.stringify({ format: 'pattern-witness-case', version: 2, baseline, draft: baseline }));
    expect(badVer.status).toBe(2);
    expect(badVer.stderr).toContain('Unsupported witness version');

    const conflict = run(['-', '--witness', '--repair'], regRaw);
    expect(conflict.status).toBe(2);
    expect(conflict.stderr).toContain('cannot be combined');

    const wrongType = run(['-', '--witness'], JSON.stringify(baseline));
    expect(wrongType.status).toBe(2);
    expect(wrongType.stderr).toContain('Unrecognized witness field "width"');
  });

  it('writes the complete witness JSON report to a pipe', () => {
    const baseline = {
      width: '200', direction: 'ltr', confirmTurning: true,
      rows: Array.from({ length: 8 }, () => ({ text: '200sc' })),
    };
    const draft = {
      ...baseline,
      rows: baseline.rows.map((row, index) => index === 7 ? { text: '100sc 100sc' } : row),
    };
    const witness = JSON.stringify({ format: 'pattern-witness-case', version: 1, baseline, draft });
    const result = run(['-', '--witness', '--json'], witness);

    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ comparison: { rows: [{ number: 8, edited: true }] } });
  });

  it('replays intent test files and stdin with exit 0, 1, and 2 semantics and strict byte/flag checks', () => {
    const matchPath = resolve('examples/intent-test-2-and-7.json');
    const mismatchPath = resolve('examples/intent-test-mismatch-3-6.json');
    const unavailPath = resolve('examples/intent-test-unavailable-inc3.json');
    const invalidPath = resolve('examples/intent-test-invalid-duplicate-key.json');
    const matchRaw = fs.readFileSync(matchPath, 'utf8');
    const mismatchRaw = fs.readFileSync(mismatchPath, 'utf8');

    // File + --intent, file + auto-detect, stdin + --intent --json -> exit 0.
    const matchFile = run([matchPath, '--intent']);
    expect(matchFile.status, matchFile.stderr).toBe(0);
    expect(matchFile.stdout).toContain('Intent status: MATCH');

    const matchAuto = run([matchPath]);
    expect(matchAuto.status, matchAuto.stderr).toBe(0);
    expect(matchAuto.stdout).toContain('Intent status: MATCH');

    const matchStdinJson = run(['-', '--intent', '--json'], matchRaw);
    expect(matchStdinJson.status, matchStdinJson.stderr).toBe(0);
    expect(JSON.parse(matchStdinJson.stdout)).toMatchObject({
      format: 'pattern-witness-intent-test',
      version: 1,
      target: { row: 1, inputWidth: 8, increases: [2, 7] },
      outcome: { status: 'match', hasOtherFindings: false },
    });

    // Mismatch (count & mirror pass) -> exit 1 (file, stdin, auto-detect, --json).
    const mismatchFile = run([mismatchPath, '--intent']);
    expect(mismatchFile.status, mismatchFile.stderr).toBe(1);
    expect(mismatchFile.stdout).toContain('Intent status: MISMATCH');
    expect(mismatchFile.stdout).toContain('Missing physical positions: 2, 7');
    expect(mismatchFile.stdout).toContain('#3 (inc, instr #3), #6 (inc, instr #6)');

    const mismatchAutoJson = run(['-', '--json'], mismatchRaw);
    expect(mismatchAutoJson.status, mismatchAutoJson.stderr).toBe(1);
    expect(JSON.parse(mismatchAutoJson.stdout)).toMatchObject({
      outcome: {
        status: 'mismatch',
        hasOtherFindings: false,
        comparison: { missing: [2, 7] },
        unexpectedRefs: [
          { position: 3, instruction: 3, token: 'inc' },
          { position: 6, instruction: 6, token: 'inc' },
        ],
      },
    });

    // Target match + other checker finding (edge=fail) -> exit 1.
    const matchWithFinding = JSON.parse(matchRaw) as {
      format: string;
      version: number;
      pattern: { rows: Array<Record<string, unknown>> };
      target: unknown;
    };
    matchWithFinding.pattern.rows[0].edge = true;
    const findingRes = run(['-', '--intent', '--json'], JSON.stringify(matchWithFinding));
    expect(findingRes.status, findingRes.stderr).toBe(1);
    expect(JSON.parse(findingRes.stdout)).toMatchObject({
      outcome: { status: 'match', hasOtherFindings: true },
    });

    // Unavailable replay -> exit 2 with machine-readable JSON stdout under --json.
    const unavailJson = run([unavailPath, '--intent', '--json']);
    expect(unavailJson.status, unavailJson.stderr).toBe(2);
    expect(JSON.parse(unavailJson.stdout)).toMatchObject({
      outcome: { status: 'unavailable', code: 'unsupported-op', row: 1, unsupportedStitch: 'inc3' },
    });

    // Invalid schema / malformed syntax / bad UTF-8 / BOM / oversize -> exit 2, empty stdout under --json.
    for (const [args, input, errSub] of [
      [[invalidPath, '--intent', '--json'], undefined, 'Duplicate JSON field'],
      [['-', '--intent', '--json'], '{bad', 'Invalid intent test JSON'],
      [['-', '--intent', '--json'], Buffer.from([0x7b, 0xff, 0x7d]), 'Failed to read input'],
      [['-', '--intent', '--json'], Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(matchRaw, 'utf8')]), 'BOM'],
      [['-', '--intent', '--json'], Buffer.alloc(256 * 1024 + 1, 0x20), '256 KiB'],
    ] as const) {
      const res = run([...args], input);
      expect(res.status).toBe(2);
      expect(res.stdout).toBe('');
      expect(res.stderr).toContain(errSub);
    }

    // Oversize file input (> 256 KiB) -> exit 2, empty stdout under --json.
    const tempDir = fs.mkdtempSync(path.join(tmpdir(), 'pw-cli-intent-'));
    try {
      const bigFile = path.join(tempDir, 'oversize.json');
      fs.writeFileSync(bigFile, Buffer.alloc(256 * 1024 + 1, 0x20));
      const bigFileRes = run([bigFile, '--intent', '--json']);
      expect(bigFileRes.status).toBe(2);
      expect(bigFileRes.stdout).toBe('');
      expect(bigFileRes.stderr).toContain('256 KiB');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }

    // Conflicting flags -> exit 2, empty stdout under --json.
    for (const [flags, errSub] of [
      [['--intent', '--witness', '--json'], 'cannot be combined'],
      [['--intent', '--repair', '--json'], 'cannot be combined'],
      [['--intent', '--repair', '--row', '1', '--json'], 'cannot be combined'],
      [['--intent', '--repair', '--preserve', 'left', '--json'], 'cannot be combined'],
      [['--intent', '--row', '1', '--json'], '--row and --preserve require --repair'],
      [['--intent', '--preserve', 'left', '--json'], '--row and --preserve require --repair'],
    ] as const) {
      const res = run([matchPath, ...flags]);
      expect(res.status).toBe(2);
      expect(res.stdout).toBe('');
      expect(res.stderr).toContain(errSub);
    }

    const witnessRejectsIntent = run(['-', '--witness', '--json'], matchRaw);
    expect(witnessRejectsIntent.status).toBe(2);
    expect(witnessRejectsIntent.stdout).toBe('');
    expect(witnessRejectsIntent.stderr).toContain('Unrecognized witness field "pattern"');

    const repairRejectsIntent = run(['-', '--repair', '--json'], matchRaw);
    expect(repairRejectsIntent.status).toBe(2);
    expect(repairRejectsIntent.stdout).toBe('');
    expect(repairRejectsIntent.stderr).toContain('Intent test files do not support --repair');
  });

  it('rejects BOM-prefixed and 262,145-byte intent test inputs without --intent on file and stdin', () => {
    const matchRaw = fs.readFileSync(resolve('examples/intent-test-2-and-7.json'), 'utf8');
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const bomValid = Buffer.concat([bom, Buffer.from(matchRaw, 'utf8')]);
    const valid262142 = Buffer.from(matchRaw + ' '.repeat(262_142 - Buffer.byteLength(matchRaw, 'utf8')), 'utf8');
    expect(valid262142.byteLength).toBe(262_142);
    const bomOversize262145 = Buffer.concat([bom, valid262142]);
    expect(bomOversize262145.byteLength).toBe(262_145);

    const tempDir = fs.mkdtempSync(path.join(tmpdir(), 'pw-cli-intent-bom-'));
    try {
      const cases = [
        { name: 'bom-valid.json', payload: bomValid, errSub: 'UTF-8 BOM' },
        { name: 'bom-262145.json', payload: bomOversize262145, errSub: '256 KiB' },
      ] as const;

      for (const { name, payload, errSub } of cases) {
        const filePath = path.join(tempDir, name);
        fs.writeFileSync(filePath, payload);
        for (const res of [run([filePath]), run(['-'], payload)]) {
          expect(res.status, res.stderr).toBe(2);
          expect(res.stdout).toBe('');
          expect(res.stderr).toContain(errSub);
        }
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('replays multi-row v2 intent tests with exit 0/1/2 precedence on file and stdin', () => {
    const matchPath = resolve('examples/intent-test-v2-multi-row.json');
    const mismatchPath = resolve('examples/intent-test-v2-mismatch.json');
    const matchRaw = fs.readFileSync(matchPath, 'utf8');

    const okRes = run([matchPath, '--intent', '--json']);
    expect(okRes.status, okRes.stderr).toBe(0);
    expect(JSON.parse(okRes.stdout)).toMatchObject({
      version: 2,
      overallStatus: 'match',
      hasOtherFindings: false,
    });

    const stdinOk = run(['-', '--intent'], matchRaw);
    expect(stdinOk.status, stdinOk.stderr).toBe(0);
    expect(stdinOk.stdout).toContain('Row 1');
    expect(stdinOk.stdout).toContain('Row 2');

    const mismatchRes = run([mismatchPath, '--intent', '--json']);
    expect(mismatchRes.status, mismatchRes.stderr).toBe(1);
    const mismatchJson = JSON.parse(mismatchRes.stdout) as {
      overallStatus: string;
      targetOutcomes: Array<{ status: string; comparison?: { missing: number[] }; unexpectedRefs?: Array<{ position: number }> }>;
    };
    expect(mismatchJson.overallStatus).toBe('mismatch');
    expect(mismatchJson.targetOutcomes[0].status).toBe('match');
    expect(mismatchJson.targetOutcomes[1].status).toBe('mismatch');
    expect(mismatchJson.targetOutcomes[1].comparison?.missing).toEqual([3, 8]);
    expect(mismatchJson.targetOutcomes[1].unexpectedRefs?.map(u => u.position)).toEqual([4, 7]);

    // Width mismatch on Row 2 -> R1 stays matched, R2 unavailable, exit 2.
    const badWidth = JSON.parse(matchRaw) as { targets: Array<{ inputWidth: number }> };
    badWidth.targets[1].inputWidth = 11;
    const badWidthRes = run(['-', '--intent', '--json'], JSON.stringify(badWidth));
    expect(badWidthRes.status, badWidthRes.stderr).toBe(2);
    expect(JSON.parse(badWidthRes.stdout)).toMatchObject({
      overallStatus: 'unavailable',
      targetOutcomes: [{ status: 'match' }, { status: 'unavailable', code: 'width-mismatch' }],
    });

    // Both targets match + separate count finding -> exit 1.
    const withFinding = JSON.parse(matchRaw) as { pattern: { rows: Array<{ expected: string }> } };
    withFinding.pattern.rows[1].expected = '11';
    const findingRes = run(['-', '--intent', '--json'], JSON.stringify(withFinding));
    expect(findingRes.status, findingRes.stderr).toBe(1);
    expect(JSON.parse(findingRes.stdout)).toMatchObject({
      overallStatus: 'match',
      hasOtherFindings: true,
    });
  });
});

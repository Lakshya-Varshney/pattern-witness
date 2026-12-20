import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const cli = resolve('scripts/check.mjs');

function run(args: string[], input?: string) {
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
});

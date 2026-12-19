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
});

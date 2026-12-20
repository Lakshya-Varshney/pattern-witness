import {
  INTENT_TEST_FORMAT,
  INTENT_TEST_VERSION,
  evaluateIntentTestJson,
  type IntentTestEnvelope,
} from '../core/intent-test';
import type { CheckedRow } from '../core/model';
import { formatToken } from '../core/parse';
import { esc } from './escape';
import type { ExpectedIncreaseTarget, PendingIntentPreview } from './expected-state';

export function createMismatchDemoEnvelope(): IntentTestEnvelope {
  return {
    format: INTENT_TEST_FORMAT,
    version: INTENT_TEST_VERSION,
    pattern: {
      width: '8',
      marker: '4',
      direction: 'ltr',
      confirmTurning: true,
      rows: [
        {
          text: '2sc inc 2sc inc 2sc',
          expected: '10',
          replacement: '',
          mirror: true,
          edge: false,
          setup: 'uncounted',
        },
      ],
    },
    target: {
      row: 1,
      inputWidth: 8,
      increases: [2, 7],
    },
  };
}

export function evaluateCandidateIntentFile(filename: string, text: string): PendingIntentPreview {
  const evaluated = evaluateIntentTestJson(text);
  if ('error' in evaluated) {
    return { filename, status: 'error', error: evaluated.error };
  }
  return { filename, status: 'ready', result: evaluated.result };
}

export function canSaveIntentTest(
  row: CheckedRow | undefined,
  target: ExpectedIncreaseTarget | null,
  draftRaw: string | undefined,
  error: string,
  reportStopped: boolean,
): boolean {
  if (!target || target.needsReconfirm || error || reportStopped) return false;
  if (draftRaw !== undefined && draftRaw.trim() !== target.raw) return false;
  if (!row || row.trace.inputWidth !== target.inputWidth) return false;
  return !row.trace.operations.some(op => op.stitch === 'inc3' || op.stitch === 'dec');
}

export function buildIntentDownloadFilename(exampleId: string, rowNumber: number): string {
  const prefix = exampleId || 'pattern-witness';
  return `${prefix}-r${rowNumber}-intent-test.json`;
}

export function renderIntentTestActionsHtml(canSave: boolean): string {
  const saveHint = canSave
    ? 'Download a portable intent test JSON file for this row'
    : 'Confirm expected increase positions on a traced row without inc3 or dec to save';
  return `
    <div class="intent-test-actions">
      <button
        type="button"
        class="btn btn-small"
        data-action="save-intent-test"
        ${canSave ? '' : 'disabled'}
        title="${esc(saveHint)}"
      >Save Intent Test</button>
      <label class="btn btn-small file-btn">
        Open Intent Test
        <input type="file" accept=".json,application/json" data-field="intent-file" class="sr-only" />
      </label>
      <button
        type="button"
        class="btn btn-small"
        data-action="load-mismatch-demo"
      >Try 2, 7 → 3, 6 mismatch</button>
    </div>
  `;
}

export function renderIntentPreviewHtml(preview: PendingIntentPreview | null): string {
  if (!preview) return '';

  if (preview.status === 'error') {
    return `
      <div class="intent-preview-card intent-preview-error" data-intent-preview="error">
        <div class="intent-preview-head">
          <strong class="intent-preview-file">${esc(preview.filename)}</strong>
          <span class="badge badge-fail">✕ Invalid</span>
        </div>
        <p class="intent-preview-msg" role="alert">${esc(preview.error)}</p>
        <div class="intent-preview-actions">
          <button type="button" class="btn btn-small" data-action="cancel-load-intent">Dismiss</button>
        </div>
      </div>
    `;
  }

  const { envelope, outcome, report } = preview.result;
  const { target } = envelope;
  const metaHtml = `
    <dl class="intent-preview-meta tabular">
      <div><dt>Row</dt><dd>Row ${target.row}</dd></div>
      <div><dt>Bound width</dt><dd>${target.inputWidth} sts</dd></div>
      <div><dt>Increases</dt><dd>${esc(target.increases.join(', '))}</dd></div>
    </dl>
  `;

  if (outcome.status === 'unavailable') {
    const tracedRow = report.rows[target.row - 1];
    const hasFindings = report.rows.some(r => r.findings.length > 0);
    const ruleNote = report.stopped
      ? 'Rule & count checks: trace stopped before completion.'
      : tracedRow
        ? `Rule & count checks (Row ${target.row}): count ${tracedRow.checks.count.verdict} · mirror ${tracedRow.checks.mirror.verdict} · exact-edge ${tracedRow.checks.edge.verdict}${hasFindings ? ' (other findings present)' : ''}.`
        : 'Rule & count checks: target row was not traced.';

    return `
      <div class="intent-preview-card intent-preview-unavailable" data-intent-preview="unavailable">
        <div class="intent-preview-head">
          <strong class="intent-preview-file">${esc(preview.filename)}</strong>
          <span class="badge badge-unavailable">! Unavailable</span>
        </div>
        ${metaHtml}
        <p class="intent-preview-msg" role="status">${esc(outcome.reason)}</p>
        <p class="intent-preview-rule-note">${esc(ruleNote)}</p>
        <div class="intent-preview-actions">
          <button type="button" class="btn btn-small" data-action="cancel-load-intent">Cancel</button>
        </div>
      </div>
    `;
  }

  const badge = outcome.status === 'match'
    ? '<span class="badge badge-pass">✓ Match</span>'
    : '<span class="badge badge-unavailable">! Position mismatch</span>';

  const summary = outcome.status === 'match'
    ? `Observed increases match expected positions (${target.increases.join(', ')}).`
    : `Missing physical: ${outcome.comparison.missing.length ? outcome.comparison.missing.join(', ') : 'none'} · Unexpected: ${outcome.unexpectedRefs.length ? outcome.unexpectedRefs.map(u => `#${u.position} (${formatToken(u.token)})`).join(', ') : 'none'}.`;

  const c = outcome.checkedRow.checks;
  const extraParts = [
    `count ${c.count.verdict}`,
    `mirror ${c.mirror.verdict}`,
    `exact-edge ${c.edge.verdict}`,
  ];
  if (c.edgeDec.verdict !== 'unchecked') extraParts.push(`edge-dec ${c.edgeDec.verdict}`);
  if (c.singleEdge.verdict !== 'unchecked') extraParts.push(`single-edge ${c.singleEdge.verdict}`);
  const findingsSuffix = outcome.hasOtherFindings
    ? ' — Excerpt has other checker findings (reported separately from positions).'
    : '';
  const ruleNote = `Rule & count checks (Row ${target.row}): ${extraParts.join(' · ')}${findingsSuffix}`;

  return `
    <div class="intent-preview-card" data-intent-preview="${outcome.status}">
      <div class="intent-preview-head">
        <strong class="intent-preview-file">${esc(preview.filename)}</strong>
        ${badge}
      </div>
      ${metaHtml}
      <p class="intent-preview-msg" role="status">${esc(summary)}</p>
      <p class="intent-preview-rule-note">${esc(ruleNote)}</p>
      <div class="intent-preview-actions">
        <button type="button" class="btn btn-small btn-primary" data-action="confirm-load-intent">Load Intent Test</button>
        <button type="button" class="btn btn-small" data-action="cancel-load-intent">Cancel</button>
      </div>
    </div>
  `;
}

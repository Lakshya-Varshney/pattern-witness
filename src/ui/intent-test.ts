import {
  INTENT_TEST_FORMAT,
  INTENT_TEST_VERSION,
  type IntentTestEnvelope,
  type IntentTestTarget,
} from '../core/intent-test';
import { evaluateAnyIntentTestJson } from '../core/intent-test-v2';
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
  const evaluated = evaluateAnyIntentTestJson(text);
  if ('error' in evaluated) {
    return { filename, status: 'error', error: evaluated.error };
  }
  if (evaluated.evaluated.version === 2) {
    return { filename, status: 'ready-v2', v2Result: evaluated.evaluated.result };
  }
  return { filename, status: 'ready', result: evaluated.evaluated.result };
}

export interface MultiTargetSaveCheck {
  visible: boolean;
  canSave: boolean;
  rowNumbers: number[];
  reason: string;
  targets: IntentTestTarget[];
}

export function checkSaveAllTargets(
  rows: CheckedRow[],
  allTargets: Record<number, ExpectedIncreaseTarget>,
  allDraftRaw: Record<number, string>,
  allErrors: Record<number, string>,
  reportStopped: boolean,
): MultiTargetSaveCheck {
  const entries = Object.entries(allTargets)
    .map(([k, target]) => ({ idx: Number(k), target }))
    .sort((a, b) => a.idx - b.idx);
  const rowNumbers = entries.map(e => e.idx + 1);
  if (entries.length < 2) {
    return { visible: false, canSave: false, rowNumbers, reason: '', targets: [] };
  }
  if (reportStopped) {
    return { visible: true, canSave: false, rowNumbers, reason: 'Resolve trace errors before exporting all targets.', targets: [] };
  }
  const pendingRow = rows.find(({ number }) => {
    const idx = number - 1;
    const draft = allDraftRaw[idx];
    return Boolean(allErrors[idx]) || (draft !== undefined && draft.trim() !== (allTargets[idx]?.raw ?? ''));
  });
  if (pendingRow) {
    return { visible: true, canSave: false, rowNumbers, reason: `Confirm or fix the edited target input for Row ${pendingRow.number} before exporting.`, targets: [] };
  }
  const targets: IntentTestTarget[] = [];
  for (const { idx, target } of entries) {
    if (target.needsReconfirm) {
      return { visible: true, canSave: false, rowNumbers, reason: `Row ${idx + 1} target requires reconfirmation before exporting all targets.`, targets: [] };
    }
    const row = rows[idx];
    if (!row || row.trace.inputWidth !== target.inputWidth) {
      return { visible: true, canSave: false, rowNumbers, reason: `Row ${idx + 1} input width changed; reconfirm before exporting.`, targets: [] };
    }
    if (row.trace.operations.some(op => op.stitch === 'inc3' || op.stitch === 'dec')) {
      return { visible: true, canSave: false, rowNumbers, reason: `Row ${idx + 1} contains inc3 or dec; remove or replace before exporting v2.`, targets: [] };
    }
    targets.push({ row: idx + 1, inputWidth: row.trace.inputWidth, increases: [...target.positions] });
  }
  return { visible: true, canSave: true, rowNumbers, reason: '', targets };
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

export function renderIntentTestActionsHtml(canSave: boolean, multiSave?: MultiTargetSaveCheck): string {
  const saveHint = canSave
    ? 'Download a portable v1 intent test JSON file for this row'
    : 'Confirm expected increase positions on a traced row without inc3 or dec to save';
  const multiBtn = multiSave?.visible
    ? `<button
        type="button"
        class="btn btn-small"
        data-action="save-all-intent-tests"
        ${multiSave.canSave ? '' : 'disabled'}
        title="${esc(multiSave.canSave ? `Save v2 intent test covering rows ${multiSave.rowNumbers.join(', ')}` : multiSave.reason)}"
      >Save all targets (${esc(multiSave.rowNumbers.map(n => `R${n}`).join(', '))})</button>`
    : '';
  const multiNote = multiSave?.visible
    ? `<p class="panel-note intent-multi-warn" data-multi-save-warning ${multiSave.canSave ? 'hidden' : ''}>${esc(multiSave.reason)}</p>`
    : '';
  return `
    <div class="intent-test-actions">
      <button
        type="button"
        class="btn btn-small"
        data-action="save-intent-test"
        ${canSave ? '' : 'disabled'}
        title="${esc(saveHint)}"
      >Save Intent Test</button>
      ${multiBtn}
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
    ${multiNote}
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

  if (preview.status === 'ready-v2') {
    const { envelope, overallStatus, targetOutcomes, hasOtherFindings } = preview.v2Result;
    const canLoad = overallStatus !== 'unavailable';
    const overallBadge = overallStatus === 'match'
      ? '<span class="badge badge-pass">✓ All match</span>'
      : overallStatus === 'mismatch'
        ? '<span class="badge badge-unavailable">! Mismatch</span>'
        : '<span class="badge badge-unavailable">! Unavailable</span>';
    const itemsHtml = envelope.targets.map((t, i) => {
      const out = targetOutcomes[i];
      if (out.status === 'unavailable') {
        return `<li data-preview-target-row="${t.row}" data-preview-target-status="unavailable"><strong>Row ${t.row}</strong> (bound width ${t.inputWidth}, [${esc(t.increases.join(', '))}]): <span class="badge badge-unavailable">! Unavailable</span> ${esc(out.reason)}</li>`;
      }
      const badge = out.status === 'match'
        ? '<span class="badge badge-pass">✓ Match</span>'
        : '<span class="badge badge-unavailable">! Mismatch</span>';
      const detail = out.status === 'mismatch'
        ? ` — Missing: ${out.comparison.missing.join(', ') || 'none'} · Unexpected: ${out.unexpectedRefs.map(u => `#${u.position} (${formatToken(u.token)})`).join(', ') || 'none'}`
        : ` — Observed [${out.comparison.observed.map(o => o.position).join(', ')}]`;
      return `<li data-preview-target-row="${t.row}" data-preview-target-status="${out.status}"><strong>Row ${t.row}</strong> (width ${t.inputWidth}, [${esc(t.increases.join(', '))}]): ${badge}${esc(detail)}</li>`;
    }).join('');
    const otherNote = hasOtherFindings ? ' Excerpt also has separate rule/count/marker findings.' : '';
    const loadBtn = canLoad
      ? '<button type="button" class="btn btn-small btn-primary" data-action="confirm-load-intent">Load Intent Test (v2)</button>'
      : '';
    return `
      <div class="intent-preview-card" data-intent-preview="${overallStatus}" data-intent-version="2">
        <div class="intent-preview-head">
          <strong class="intent-preview-file">${esc(preview.filename)} (v2 · ${envelope.targets.length} targets)</strong>
          ${overallBadge}
        </div>
        <ul class="intent-v2-list">${itemsHtml}</ul>
        <p class="intent-preview-rule-note">Multi-row contract evaluated on a single trace.${esc(otherNote)} ${canLoad ? 'Loading clears any pinned baseline in one undoable step.' : 'Resolve unavailable targets before loading.'}</p>
        <div class="intent-preview-actions">
          ${loadBtn}
          <button type="button" class="btn btn-small" data-action="cancel-load-intent">Cancel</button>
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

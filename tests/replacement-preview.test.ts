import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { EXAMPLES, clonePattern } from '../src/core/examples';
import { previewMarkerReplacement } from '../src/core/replacement-preview';
import { renderReplacementPreviewHtml } from '../src/ui/replacement-preview';
import {
  applyReplacementState,
  cancelReplacementState,
  createInitialState,
  evaluateState,
  previewReplacementState,
  setRowField,
  undoState,
} from '../src/ui/state';

function manualEditLostPattern() {
  const pattern = clonePattern(EXAMPLES.find(ex => ex.id === 'baseline-manual-edit')!.pattern);
  pattern.rows[0].text = 'sc inc 5sc inc';
  return pattern;
}

describe('marker replacement preview', () => {
  it('previews gap 7 (pass) and gap 6 (fail) on row 3 while keeping the row 2 marker loss visible', () => {
    const pattern = manualEditLostPattern();
    const baseReport = checkPattern(pattern);

    const passPreview = previewMarkerReplacement(pattern, baseReport, { row: 3, gap: '7' });
    expect(passPreview.status).toBe('ready');
    if (passPreview.status !== 'ready') return;
    expect(passPreview.earlierLosses).toHaveLength(1);
    expect(passPreview.earlierLosses[0].row).toBe(2);
    expect(passPreview.newlyAvailable).toMatchObject([
      { row: 3, rule: 'mirror', before: 'unavailable', after: 'pass' },
    ]);
    expect(passPreview.laterLosses).toEqual([]);
    // Original pattern must stay untouched (read-only preview).
    expect(pattern.rows[2].replacement).toBe('');

    const failPreview = previewMarkerReplacement(pattern, baseReport, { row: 3, gap: '6' });
    expect(failPreview.status).toBe('ready');
    if (failPreview.status !== 'ready') return;
    expect(failPreview.earlierLosses).toHaveLength(1);
    expect(failPreview.earlierLosses[0].row).toBe(2);
    expect(failPreview.newlyAvailable).toMatchObject([
      { row: 3, rule: 'mirror', before: 'unavailable', after: 'fail' },
    ]);

    const html = renderReplacementPreviewHtml(baseReport.rows, undefined, { row: 3, gap: '7' }, passPreview);
    expect(html).toContain('Read-only preview — Row 3, replacement gap 7');
    expect(html).toContain('cannot infer intended gap');
    expect(html).toContain('Earlier marker losses (unchanged):');
    expect(html).toContain('Row 2:');
    expect(html).toContain('Apply replacement');
  });

  it('rejects invalid gaps and surfaces a later marker loss regression introduced by replacement', () => {
    const pattern = manualEditLostPattern();
    const baseReport = checkPattern(pattern);
    expect(previewMarkerReplacement(pattern, baseReport, { row: 3, gap: '0' }).status).toBe('error');
    expect(previewMarkerReplacement(pattern, baseReport, { row: 3, gap: '8' }).status).toBe('error');
    expect(previewMarkerReplacement(pattern, baseReport, { row: 3, gap: '' }).status).toBe('error');

    const regressionPattern = {
      width: '8',
      marker: '',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [
        { text: '8sc', expected: '8', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const },
        { text: '3sc dec 3sc', expected: '7', replacement: '', mirror: true, edge: false, setup: 'uncounted' as const },
      ],
    };
    const preview = previewMarkerReplacement(regressionPattern, checkPattern(regressionPattern), { row: 1, gap: '4' });
    expect(preview.status).toBe('ready');
    if (preview.status !== 'ready') return;
    expect(preview.laterLosses).toHaveLength(1);
    expect(preview.laterLosses[0].row).toBe(2);
  });

  it('supports cancel, explicit Apply via edit path, and Undo restoring the prior state', () => {
    const start = setRowField(createInitialState('baseline-manual-edit'), 0, 'text', 'sc inc 5sc inc');
    const previewed = previewReplacementState(start, 3, '7');
    expect(previewed.pattern.rows[2].replacement).toBe('');
    expect(evaluateState(previewed).replacementPreview?.status).toBe('ready');

    const cancelled = cancelReplacementState(previewed);
    expect(cancelled.replacementTarget).toBeNull();
    expect(cancelled.pattern.rows[2].replacement).toBe('');

    const applied = applyReplacementState(previewed);
    expect(applied.pattern.rows[2].replacement).toBe('7');
    expect(applied.replacementTarget).toBeNull();
    expect(evaluateState(applied).report.rows[2].checks.mirror.verdict).toBe('pass');

    const undone = undoState(applied);
    expect(undone.pattern.rows[2].replacement).toBe('');
    expect(evaluateState(undone).report.rows[2].checks.mirror.verdict).toBe('unavailable');
  });

  it('reports only the newly consumed marker when a replacement adds a second loss on its own row', () => {
    const pattern = manualEditLostPattern();
    pattern.width = '6';
    pattern.marker = '';
    pattern.rows = [{ ...pattern.rows[0], text: '2dec 2sc', expected: '4', replacement: '1' }];
    const preview = previewMarkerReplacement(pattern, checkPattern(pattern), { row: 1, gap: '1, 3' });

    expect(preview).toMatchObject({
      status: 'ready',
      laterLosses: [{ row: 1, markerOrigin: { row: 1, gap: 3 }, positions: [3, 4] }],
    });
  });
});

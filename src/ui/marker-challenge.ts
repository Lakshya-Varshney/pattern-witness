import {
  replayAllPassingAlternatives,
  type AlternativeReplayOutcome,
} from '../core/alternative-replay';
import { checkPattern } from '../core/check';
import { EXAMPLES } from '../core/examples';
import type { PatternInput } from '../core/model';
import { formatToken } from '../core/parse';
import { findPassingAlternatives, type PlacementAlternativesResult } from '../core/placement-alternatives';
import { esc } from './escape';

export const MARKER_CHALLENGE_ID = 'two-row-alt-marker-loss';

export interface ChallengeEvaluation {
  pattern: PatternInput;
  altResult: Extract<PlacementAlternativesResult, { status: 'ready' }>;
  replays: AlternativeReplayOutcome[];
}

export function evaluateMarkerChallenge(): ChallengeEvaluation {
  const ex = EXAMPLES.find(e => e.id === MARKER_CHALLENGE_ID);
  if (!ex) throw new Error(`Missing fixture ${MARKER_CHALLENGE_ID}`);
  const report = checkPattern(ex.pattern);
  const altResult = findPassingAlternatives(ex.pattern.rows[0], report.rows[0]);
  if (altResult.status !== 'ready') throw new Error(`Challenge fixture is unsupported: ${altResult.reason}`);
  const replays = replayAllPassingAlternatives(ex.pattern, report, altResult);
  return { pattern: ex.pattern, altResult, replays };
}

export function renderMarkerChallengeHtml(
  open: boolean,
  predictions: Record<string, boolean>,
  revealed: boolean,
  activeFixtureLoaded: boolean,
): string {
  if (!open) return '';
  const { altResult, replays } = evaluateMarkerChallenge();

  const optionRows = altResult.alternatives.map((alt, idx) => {
    const key = alt.positions.join(',');
    const checked = Boolean(predictions[key]);
    const replay = replays[idx];
    let revealHtml = '';
    if (revealed && replay) {
      if (replay.status === 'unavailable') {
        revealHtml = `<div class="challenge-reveal"><span class="badge badge-unavailable">! Unavailable</span> ${esc(replay.reason)}</div>`;
      } else if (replay.status === 'regression') {
        const fc = replay.firstConsequence;
        const op = fc?.finding?.operation;
        const pos = fc?.finding?.positions ? [...fc.finding.positions].sort((a, b) => a - b).join('–') : '';
        const origin = fc?.finding?.markerOrigin;
        const pathNote = fc && fc.previousGap !== null && fc.candidateGap !== null
          ? `marker origin gap ${origin?.gap ?? '?'}: gap ${fc.previousGap} → ${fc.candidateGap} (consumed)`
          : 'marker consumed';
        const matchText = checked ? 'Prediction matched.' : 'Missed this loss.';
        revealHtml = `
          <div class="challenge-reveal challenge-reveal-loss" data-challenge-outcome="${key}" data-outcome-kind="loss">
            <div class="challenge-reveal-head">
              <span class="badge badge-unavailable">▲ Marker consumed</span>
              <span class="tabular">Counts ${esc(replay.rowCountsAfter.join(', '))} · mirror ${esc(replay.localRow.checks.mirror.verdict)}</span>
            </div>
            <p class="challenge-path">${esc(pathNote)} · ${esc(matchText)}</p>
            <div class="challenge-reveal-actions">
              <button type="button" class="btn btn-small" data-action="challenge-inspect-pair" data-alt-index="${idx}">
                Inspect ${esc(op ? formatToken(op.source.token) : 'dec')} at physical ${esc(pos)}
              </button>
              <button type="button" class="btn btn-small" data-action="challenge-download-witness" data-alt-index="${idx}">
                Download witness
              </button>
            </div>
          </div>
        `;
      } else {
        const outGaps = replay.candidateReport.rows[0]?.trace.outputGaps.join(', ') || 'none';
        const matchText = checked ? 'False alarm — no marker lost.' : 'Prediction matched (safe in excerpt).';
        revealHtml = `
          <div class="challenge-reveal challenge-reveal-ok" data-challenge-outcome="${key}" data-outcome-kind="ok">
            <div class="challenge-reveal-head">
              <span class="badge badge-pass">✓ No new regression</span>
              <span class="tabular">Counts ${esc(replay.rowCountsAfter.join(', '))} · mirror ${esc(replay.localRow.checks.mirror.verdict)}</span>
            </div>
            <p class="challenge-path">Row 1 output gaps: ${esc(outGaps)} (both survived Row 2) · ${esc(matchText)}</p>
            <div class="challenge-reveal-actions">
              <button type="button" class="btn btn-small" data-action="challenge-inspect-pair" data-alt-index="${idx}">
                Open read-only preview
              </button>
            </div>
          </div>
        `;
      }
    }

    return `
      <div class="challenge-option" data-challenge-pair="${key}">
        <label class="challenge-check">
          <input type="checkbox" data-field="challenge-pred" data-pair="${key}" ${checked ? 'checked' : ''} />
          <span class="tabular"><strong>[${alt.positions[0]}, ${alt.positions[1]}]</strong> <code>${esc(alt.text)}</code></span>
        </label>
        ${revealHtml}
      </div>
    `;
  }).join('');

  const loadBtn = activeFixtureLoaded
    ? '<span class="provenance-tag sourced">2-row fixture loaded</span>'
    : '<button type="button" class="btn btn-small" data-action="challenge-load-fixture">Load 2-row fixture into editor</button>';

  return `
    <section class="panel challenge-panel" id="marker-challenge-panel" aria-label="30-second marker-loss challenge">
      <div class="panel-header" style="margin-bottom:6px">
        <h3 class="expected-inc-title">30s challenge: same mirror verdict, lost marker</h3>
        <button type="button" class="btn btn-small" data-action="close-challenge">Close</button>
      </div>
      <p class="panel-note" style="margin:0 0 6px">
        Width 8, L→R, gaps <strong>4 &amp; 6</strong>. Row 1: <code>sc inc 4sc inc sc</code> (out 10, mirror on). Row 2 (R→L): <code>sc dec 7sc</code> (out 9).
        Which other mirror-passing Row 1 pairs cause Row 2’s <code>dec</code> to consume marker 6?
      </p>
      <div class="challenge-options">${optionRows}</div>
      <div class="challenge-actions">
        <button type="button" class="btn btn-small btn-primary" data-action="challenge-reveal">${revealed ? 'Re-run replay' : 'Reveal outcomes'}</button>
        <button type="button" class="btn btn-small" data-action="challenge-reset">Reset</button>
        ${loadBtn}
      </div>
      <p class="panel-note alt-disclaimer">All outcomes are computed live from the replay checker. Predicting and revealing never change your draft, baseline, or undo stack.</p>
    </section>
  `;
}

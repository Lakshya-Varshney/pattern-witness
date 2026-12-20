import type { IntentTestEnvelope } from '../core/intent-test';
import type { AnyIntentTestEnvelope } from '../core/intent-test-v2';
import { replayAllPassingAlternatives, type AlternativeReplayOutcome } from '../core/alternative-replay';
import { compareBaseline, pinBaseline, type BaselineComparison, type BaselineSnapshot } from '../core/baseline';
import { checkPattern } from '../core/check';
import { EXAMPLES, clonePattern } from '../core/examples';
import { isValidLineageTarget, traceStitchBack, type StitchLineage } from '../core/lineage';
import { traceMarkerJourneys, type MarkerPlacementJourney } from '../core/marker-journey';
import { MAX_ROWS, emptyRow, type Direction, type PatternInput, type Report, type Setup, type Side, type SingleEdge } from '../core/model';
import { findPassingAlternatives, type PlacementAlternativesResult } from '../core/placement-alternatives';
import { suggestRepair, type RepairResult } from '../core/repair';
import { previewMarkerReplacement, type ReplacementPreview, type ReplacementPreviewTarget } from '../core/replacement-preview';
import type { Selection } from './diagram';
import { createMismatchDemoEnvelope } from './intent-test';
import type { LineageTarget } from './lineage';
import { createInitialRuleLabState, type RuleLabState } from './rule-lab';
import {
  applyExpectedIncreasesInput,
  clearExpectedIncreaseAt,
  createExpectedIncreaseSlice,
  makeRowIds,
  reconcileExpectedIncreases,
  type ExpectedIncreaseSlice,
  type ExpectedIncreaseTarget,
  type PendingIntentPreview,
} from './expected-state';

export type { ExpectedIncreaseTarget, PendingIntentPreview };

const MAX_HISTORY = 50;

export type InspectorTab = 'checks' | 'compare' | 'repair' | 'marker' | 'audit';
export type MobileView = 'inspect' | 'edit' | 'compare';

type IntentHistory = Omit<ExpectedIncreaseSlice, 'rowIds'> & {
  activeRowIndex: number;
  repairRowIndex: number;
};

interface HistoryEntry {
  pattern: PatternInput;
  rowIds: string[];
  intent?: IntentHistory;
}

export interface AppState extends ExpectedIncreaseSlice {
  exampleId: string;
  lastLoadedExampleId: string;
  pattern: PatternInput;
  past: HistoryEntry[];
  future: HistoryEntry[];
  activeRowIndex: number;
  repairRowIndex: number;
  preserve: Side;
  selection: Selection | null;
  inspectorTab: InspectorTab;
  mobileView: MobileView;
  tourOpen: boolean;
  showPrintModal: boolean;
  showWitnessModal: boolean;
  showRuleLabModal: boolean;
  showJsonModal: boolean;
  jsonError: string;
  copyNotice: string;
  baseline: BaselineSnapshot | null;
  baselineStructureChanged: boolean;
  baselineNotice: string;
  lineageTarget: LineageTarget | null;
  lineageNotice: string;
  selectedMarkerId: string | null;
  replacementTarget: ReplacementPreviewTarget | null;
  ruleLab: RuleLabState;
  draftEpoch: number;
  pendingIntentPreview: PendingIntentPreview | null;
  alternativesResult: PlacementAlternativesResult | null;
  selectedAlternativeIndex: number | null;
  alternativeReplays: AlternativeReplayOutcome[] | null;
  alternativeConsequenceFocused: boolean;
  alternativeNotice: string;
  challengeOpen: boolean;
  challengePredictions: Record<string, boolean>;
  challengeRevealed: boolean;
}

export interface EvaluatedState {
  report: Report;
  repair: RepairResult | null;
  effectiveRepairIndex: number;
  comparison: BaselineComparison | null;
  lineage: StitchLineage | null;
  journeys: MarkerPlacementJourney[];
  replacementPreview: ReplacementPreview | null;
}

function takeHistoryEntry(state: AppState, includeIntent = false): HistoryEntry {
  const entry: HistoryEntry = { pattern: clonePattern(state.pattern), rowIds: [...state.rowIds] };
  if (includeIntent) {
    entry.intent = {
      expectedIncreases: state.expectedIncreases,
      expectedIncreaseDraftRaw: state.expectedIncreaseDraftRaw,
      expectedIncreaseErrors: state.expectedIncreaseErrors,
      activeRowIndex: state.activeRowIndex,
      repairRowIndex: state.repairRowIndex,
    };
  }
  return entry;
}

function pushHistory(state: AppState, includeIntent = false): Pick<AppState, 'past' | 'future'> {
  return { past: [...state.past, takeHistoryEntry(state, includeIntent)].slice(-MAX_HISTORY), future: [] };
}

function restoreHistoryFields(state: AppState, { pattern, rowIds, intent }: HistoryEntry): ExpectedIncreaseSlice & IntentHistory {
  if (intent) return { rowIds, ...intent };

  const lastRow = Math.max(0, pattern.rows.length - 1);
  return {
    ...reconcileExpectedIncreases(pattern, state, rowIds),
    activeRowIndex: Math.min(state.activeRowIndex, lastRow),
    repairRowIndex: Math.min(state.repairRowIndex, lastRow),
  };
}

function bumpDraft(state: AppState): Pick<AppState, 'draftEpoch' | 'pendingIntentPreview' | 'alternativesResult' | 'selectedAlternativeIndex' | 'alternativeReplays' | 'alternativeConsequenceFocused' | 'alternativeNotice'> {
  return {
    draftEpoch: state.draftEpoch + 1,
    pendingIntentPreview: null,
    alternativesResult: null,
    selectedAlternativeIndex: null,
    alternativeReplays: null,
    alternativeConsequenceFocused: false,
    alternativeNotice: '',
  };
}

export function createInitialState(exampleId = EXAMPLES[0].id): AppState {
  const ex = EXAMPLES.find(e => e.id === exampleId) ?? EXAMPLES[0];
  const pattern = clonePattern(ex.pattern);
  return {
    exampleId: ex.id,
    lastLoadedExampleId: ex.id,
    pattern,
    past: [],
    future: [],
    activeRowIndex: 0,
    repairRowIndex: autoPickRepairRow(pattern),
    preserve: 'left',
    selection: null,
    inspectorTab: 'checks',
    mobileView: 'inspect',
    tourOpen: false,
    showPrintModal: false,
    showWitnessModal: false,
    showRuleLabModal: false,
    showJsonModal: false,
    jsonError: '',
    copyNotice: '',
    baseline: null,
    baselineStructureChanged: false,
    baselineNotice: '',
    lineageTarget: null,
    lineageNotice: '',
    selectedMarkerId: null,
    replacementTarget: null,
    ruleLab: createInitialRuleLabState(),
    draftEpoch: 0,
    pendingIntentPreview: null,
    alternativesResult: null,
    selectedAlternativeIndex: null,
    alternativeReplays: null,
    alternativeConsequenceFocused: false,
    alternativeNotice: '',
    challengeOpen: false,
    challengePredictions: {},
    challengeRevealed: false,
    ...createExpectedIncreaseSlice(pattern.rows.length),
  };
}

export function autoPickRepairRow(pattern: PatternInput): number {
  const report = checkPattern(pattern);
  const failingIdx = report.rows.findIndex(r =>
    r.checks.mirror.verdict === 'fail'
    || r.checks.edge.verdict === 'fail'
    || r.checks.edgeDec.verdict === 'fail'
    || r.checks.singleEdge.verdict === 'fail',
  );
  return failingIdx === -1 ? 0 : failingIdx;
}

export function evaluateState(state: AppState): EvaluatedState {
  const report = checkPattern(state.pattern);
  // Clamp locally so transient invalid edits never overwrite the user's selected row index.
  const effectiveRepairIndex = report.rows.length > 0
    ? Math.min(state.repairRowIndex, report.rows.length - 1)
    : 0;
  const repair = report.rows.length > 0 && report.rows[effectiveRepairIndex]
    ? suggestRepair(state.pattern, effectiveRepairIndex, state.preserve)
    : null;
  const comparison: BaselineComparison | null = state.baseline && (state.baselineStructureChanged
    ? { status: 'paused', reason: 'structure' }
    : compareBaseline(state.baseline, state.pattern, report));
  const lineage = state.lineageTarget
    ? traceStitchBack(report.rows, state.lineageTarget.row, state.lineageTarget.output)
    : null;
  const journeys = traceMarkerJourneys(state.pattern, report);
  const replacementPreview = state.replacementTarget
    ? previewMarkerReplacement(state.pattern, report, state.replacementTarget)
    : null;
  return { report, repair, effectiveRepairIndex, comparison, lineage, journeys, replacementPreview };
}

export function previewReplacementState(state: AppState, row: number, gap: string): AppState {
  return { ...state, replacementTarget: { row, gap } };
}

export function cancelReplacementState(state: AppState): AppState {
  return { ...state, replacementTarget: null };
}

export function applyReplacementState(state: AppState): AppState {
  const { replacementPreview } = evaluateState(state);
  if (!replacementPreview || replacementPreview.status !== 'ready' || replacementPreview.stopped) return state;
  const next = setRowField(state, replacementPreview.row - 1, 'replacement', replacementPreview.normalizedGap);
  return { ...next, replacementTarget: null };
}

function pruneInvalidLineage(state: AppState): AppState {
  if (!state.lineageTarget) return state;
  const report = checkPattern(state.pattern);
  if (isValidLineageTarget(report.rows, state.lineageTarget)) return state;
  return { ...state, lineageTarget: null, lineageNotice: '' };
}

export function traceStitchState(state: AppState, row: number, outputRaw: string): AppState {
  const { report } = evaluateState(state);
  if (!report.rows.length || !Number.isInteger(row) || row < 1 || row > report.rows.length) {
    return { ...state, lineageTarget: null, lineageNotice: 'Trace a valid row before selecting an output stitch.' };
  }
  const max = report.rows[row - 1].trace.outputWidth;
  const trimmed = outputRaw.trim();
  const output = /^[1-9][0-9]*$/.test(trimmed) ? Number(trimmed) : NaN;
  if (!Number.isInteger(output) || output < 1 || output > max) {
    return { ...state, lineageTarget: null, lineageNotice: `Enter an output stitch from 1 to ${max}.` };
  }
  return { ...state, lineageTarget: { row, output }, lineageNotice: '' };
}

export function clearLineageState(state: AppState): AppState {
  return { ...state, lineageTarget: null, lineageNotice: '' };
}

export function pinBaselineState(state: AppState): AppState {
  const baseline = pinBaseline(state.pattern);
  return baseline ? { ...state, baseline, baselineStructureChanged: false, baselineNotice: '' } : state;
}

export function clearBaselineState(state: AppState): AppState {
  return { ...state, baseline: null, baselineStructureChanged: false, baselineNotice: '', showWitnessModal: false };
}

export function openWitnessCaseState(state: AppState, baseline: BaselineSnapshot, draft: PatternInput): AppState {
  const cloned = clonePattern(draft);
  return {
    ...state,
    ...reconcileExpectedIncreases(cloned, state, makeRowIds(cloned.rows.length)),
    ...pushHistory(state),
    ...bumpDraft(state),
    exampleId: '',
    pattern: cloned,
    baseline,
    baselineStructureChanged: false,
    baselineNotice: '',
    showWitnessModal: false,
    showRuleLabModal: false,
    showJsonModal: false,
    jsonError: '',
    lineageTarget: null,
    lineageNotice: '',
    replacementTarget: null,
    activeRowIndex: 0,
    repairRowIndex: autoPickRepairRow(cloned),
    preserve: 'left',
    selection: null,
    copyNotice: '',
  };
}

export function undoState(state: AppState): AppState {
  if (!state.past.length) return state;
  const entry = state.past[state.past.length - 1];
  const past = state.past.slice(0, -1);
  const future = [takeHistoryEntry(state, entry.intent !== undefined), ...state.future].slice(0, MAX_HISTORY);
  return pruneInvalidLineage({
    ...state,
    ...restoreHistoryFields(state, entry),
    ...bumpDraft(state),
    exampleId: '',
    pattern: clonePattern(entry.pattern),
    past,
    future,
    selection: null,
    copyNotice: '',
    replacementTarget: null,
  });
}

export function redoState(state: AppState): AppState {
  if (!state.future.length) return state;
  const entry = state.future[0];
  const future = state.future.slice(1);
  const past = [...state.past, takeHistoryEntry(state, entry.intent !== undefined)].slice(-MAX_HISTORY);
  return pruneInvalidLineage({
    ...state,
    ...restoreHistoryFields(state, entry),
    ...bumpDraft(state),
    exampleId: '',
    pattern: clonePattern(entry.pattern),
    past,
    future,
    selection: null,
    copyNotice: '',
    replacementTarget: null,
  });
}

export function loadExampleState(state: AppState, id: string): AppState {
  const ex = EXAMPLES.find(e => e.id === id);
  if (!ex) return state;
  const pattern = clonePattern(ex.pattern);
  return {
    ...state,
    ...reconcileExpectedIncreases(pattern, state, makeRowIds(pattern.rows.length)),
    ...pushHistory(state),
    ...bumpDraft(state),
    exampleId: ex.id,
    lastLoadedExampleId: ex.id,
    pattern,
    baseline: null,
    baselineStructureChanged: false,
    baselineNotice: '',
    showWitnessModal: false,
    lineageTarget: null,
    lineageNotice: '',
    replacementTarget: null,
    activeRowIndex: 0,
    repairRowIndex: autoPickRepairRow(pattern),
    preserve: 'left',
    selection: null,
    copyNotice: '',
  };
}

export function resetExampleState(state: AppState): AppState {
  return loadExampleState(state, state.lastLoadedExampleId || EXAMPLES[0].id);
}

export function startNewSwatchState(state: AppState): AppState {
  const swatch: PatternInput = {
    width: '6',
    marker: '3',
    direction: 'ltr',
    confirmTurning: false,
    rows: [{ ...emptyRow(), text: '', setup: 'uncounted' }],
  };
  return {
    ...state,
    ...reconcileExpectedIncreases(swatch, state, makeRowIds(1)),
    ...pushHistory(state),
    ...bumpDraft(state),
    exampleId: '',
    baseline: null,
    baselineStructureChanged: false,
    baselineNotice: '',
    showWitnessModal: false,
    lineageTarget: null,
    lineageNotice: '',
    pattern: swatch,
    activeRowIndex: 0,
    repairRowIndex: 0,
    preserve: 'left',
    selection: null,
    copyNotice: '',
  };
}

export function importPatternState(state: AppState, pattern: PatternInput): AppState {
  const cloned = clonePattern(pattern);
  return {
    ...state,
    ...reconcileExpectedIncreases(cloned, state, makeRowIds(cloned.rows.length)),
    ...pushHistory(state),
    ...bumpDraft(state),
    exampleId: '',
    pattern: cloned,
    baseline: null,
    baselineStructureChanged: false,
    baselineNotice: '',
    showWitnessModal: false,
    showRuleLabModal: false,
    lineageTarget: null,
    lineageNotice: '',
    replacementTarget: null,
    activeRowIndex: 0,
    repairRowIndex: autoPickRepairRow(cloned),
    preserve: 'left',
    selection: null,
    showJsonModal: false,
    jsonError: '',
    copyNotice: '',
  };
}

export function loadLabPairState(state: AppState, pattern: PatternInput): AppState {
  return importPatternState(state, pattern);
}

export function loadIntentTestState(state: AppState, intentTest: AnyIntentTestEnvelope | IntentTestEnvelope): AppState {
  const cloned = clonePattern(intentTest.pattern);
  const rowIds = makeRowIds(cloned.rows.length);
  const targets = intentTest.version === 2 ? intentTest.targets : [intentTest.target];
  const activeRowIndex = Math.min(Math.max(0, targets[0].row - 1), Math.max(0, cloned.rows.length - 1));
  const repairRowIndex = autoPickRepairRow(cloned);
  const report = checkPattern(cloned);
  const expectedIncreases: Record<number, ExpectedIncreaseTarget> = {};
  for (const target of targets) {
    const idx = Math.min(Math.max(0, target.row - 1), Math.max(0, cloned.rows.length - 1));
    const checkedRow = report.rows[idx];
    const widthMismatch = checkedRow?.trace.inputWidth !== target.inputWidth;
    expectedIncreases[idx] = {
      rowIndex: idx,
      rowId: rowIds[idx] ?? `r${idx + 1}`,
      raw: target.increases.join(', '),
      positions: [...target.increases],
      inputWidth: target.inputWidth,
      needsReconfirm: widthMismatch,
      ...(widthMismatch ? { reconfirmReason: 'width' as const } : {}),
    };
  }
  return {
    ...state,
    // Loading an intent replaces the session target(s) as well as the pattern.
    ...pushHistory(state, true),
    ...bumpDraft(state),
    rowIds,
    expectedIncreases,
    expectedIncreaseDraftRaw: {},
    expectedIncreaseErrors: {},
    exampleId: '',
    pattern: cloned,
    baseline: null,
    baselineStructureChanged: false,
    baselineNotice: '',
    showWitnessModal: false,
    showPrintModal: false,
    showRuleLabModal: false,
    showJsonModal: false,
    jsonError: '',
    lineageTarget: null,
    lineageNotice: '',
    replacementTarget: null,
    activeRowIndex,
    repairRowIndex,
    preserve: 'left',
    selection: null,
    copyNotice: '',
  };
}

export function loadMismatchDemoState(state: AppState): AppState {
  return loadIntentTestState(state, createMismatchDemoEnvelope());
}

export function markCustomState(state: AppState): AppState {
  return state.exampleId === '' ? state : { ...state, exampleId: '' };
}

export function setFoundationField(
  state: AppState,
  field: 'width' | 'marker' | 'direction' | 'confirmTurning',
  value: string | boolean,
): AppState {
  const pattern = clonePattern(state.pattern);
  if (field === 'width') pattern.width = String(value);
  else if (field === 'marker') pattern.marker = String(value);
  else if (field === 'direction') pattern.direction = value as Direction;
  else pattern.confirmTurning = Boolean(value);
  return pruneInvalidLineage({
    ...state,
    ...reconcileExpectedIncreases(pattern, state, state.rowIds),
    ...pushHistory(state), ...bumpDraft(state), exampleId: '', pattern, selection: null, copyNotice: '',
  });
}

export function setRowField(
  state: AppState,
  index: number,
  field: 'text' | 'expected' | 'replacement' | 'setup' | 'mirror' | 'edge' | 'edgeDec' | 'singleEdge',
  value: string | boolean,
): AppState {
  if (!state.pattern.rows[index]) return state;
  const pattern = clonePattern(state.pattern);
  const row = pattern.rows[index];
  let activeRowIndex = state.activeRowIndex;
  let repairRowIndex = state.repairRowIndex;

  if (field === 'text') {
    row.text = String(value);
    activeRowIndex = index;
    repairRowIndex = index;
  } else if (field === 'expected') {
    row.expected = String(value);
  } else if (field === 'replacement') {
    row.replacement = String(value);
  } else if (field === 'setup') {
    row.setup = value as Setup;
  } else if (field === 'mirror') {
    row.mirror = Boolean(value);
    activeRowIndex = index;
    repairRowIndex = index;
  } else if (field === 'edge') {
    row.edge = Boolean(value);
    activeRowIndex = index;
    repairRowIndex = index;
  } else if (field === 'edgeDec') {
    row.edgeDec = Boolean(value);
    activeRowIndex = index;
    repairRowIndex = index;
  } else {
    row.singleEdge = value as SingleEdge;
    activeRowIndex = index;
    repairRowIndex = index;
  }

  return pruneInvalidLineage({
    ...state,
    ...reconcileExpectedIncreases(pattern, state, state.rowIds),
    ...pushHistory(state), ...bumpDraft(state), exampleId: '', pattern, activeRowIndex, repairRowIndex, selection: null, copyNotice: '',
  });
}

export function switchPlacementRuleState(state: AppState, index: number, rule: 'mirror' | 'edge'): AppState {
  if (!state.pattern.rows[index]) return state;
  const pattern = clonePattern(state.pattern);
  pattern.rows[index].mirror = rule === 'mirror';
  pattern.rows[index].edge = rule === 'edge';
  return pruneInvalidLineage({
    ...state, ...pushHistory(state), ...bumpDraft(state), exampleId: '', pattern, selection: null, copyNotice: '',
    activeRowIndex: index, repairRowIndex: index,
  });
}

export function addRowState(state: AppState): AppState {
  if (state.pattern.rows.length >= MAX_ROWS) return state;
  const pattern = clonePattern(state.pattern);
  pattern.rows.push({ ...emptyRow(), setup: 'uncounted' });
  const nextIndex = pattern.rows.length - 1;
  const rowIds = [...state.rowIds, ...makeRowIds(1)];
  return {
    ...state,
    ...reconcileExpectedIncreases(pattern, state, rowIds),
    ...pushHistory(state), ...bumpDraft(state), exampleId: '', pattern, activeRowIndex: nextIndex, repairRowIndex: nextIndex,
    copyNotice: '', baselineStructureChanged: state.baseline !== null,
  };
}

export function removeRowState(state: AppState, index: number): AppState {
  if (state.pattern.rows.length <= 1 || !state.pattern.rows[index]) return state;
  const pattern = clonePattern(state.pattern);
  pattern.rows.splice(index, 1);
  const rowIds = state.rowIds.filter((_, i) => i !== index);
  const activeRowIndex = Math.max(0, Math.min(state.activeRowIndex, pattern.rows.length - 1));
  let repairRowIndex = state.repairRowIndex;
  if (repairRowIndex > index) repairRowIndex--;
  else if (repairRowIndex >= pattern.rows.length) repairRowIndex = pattern.rows.length - 1;
  return pruneInvalidLineage({
    ...state,
    ...reconcileExpectedIncreases(pattern, state, rowIds),
    ...pushHistory(state), ...bumpDraft(state), exampleId: '', pattern, activeRowIndex, repairRowIndex,
    selection: null, copyNotice: '', baselineStructureChanged: state.baseline !== null,
  });
}

export function moveRowState(state: AppState, index: number, delta: -1 | 1): AppState {
  const target = index + delta;
  if (target < 0 || target >= state.pattern.rows.length) return state;
  const pattern = clonePattern(state.pattern);
  const [row] = pattern.rows.splice(index, 1);
  pattern.rows.splice(target, 0, row);
  const rowIds = [...state.rowIds];
  const [rid] = rowIds.splice(index, 1);
  rowIds.splice(target, 0, rid);

  let repairRowIndex = state.repairRowIndex;
  if (repairRowIndex === index) repairRowIndex = target;
  else if (repairRowIndex === target) repairRowIndex = index;

  return pruneInvalidLineage({
    ...state,
    ...reconcileExpectedIncreases(pattern, state, rowIds),
    ...pushHistory(state), ...bumpDraft(state), exampleId: '', pattern, activeRowIndex: target, repairRowIndex,
    selection: null, copyNotice: '', baselineStructureChanged: state.baseline !== null,
  });
}

export function selectStitchState(state: AppState, selection: Selection): AppState {
  const rowChanged = selection.row - 1 !== state.activeRowIndex;
  return {
    ...state,
    selection,
    activeRowIndex: selection.row - 1,
    repairRowIndex: selection.row - 1,
    ...(rowChanged ? { alternativesResult: null, selectedAlternativeIndex: null, alternativeReplays: null, alternativeConsequenceFocused: false, alternativeNotice: '' } : {}),
  };
}

export function selectRowState(state: AppState, index: number): AppState {
  const idx = Math.min(Math.max(0, index), Math.max(0, state.pattern.rows.length - 1));
  return {
    ...state,
    activeRowIndex: idx,
    repairRowIndex: idx,
    alternativesResult: null,
    selectedAlternativeIndex: null,
    alternativeReplays: null,
    alternativeConsequenceFocused: false,
    alternativeNotice: '',
  };
}

export function findAlternativesState(state: AppState): AppState {
  const idx = Math.min(Math.max(0, state.activeRowIndex), Math.max(0, state.pattern.rows.length - 1));
  const report = checkPattern(state.pattern);
  const result = findPassingAlternatives(state.pattern.rows[idx], report.rows[idx]);
  return {
    ...state,
    alternativesResult: result,
    selectedAlternativeIndex: null,
    alternativeReplays: null,
    alternativeConsequenceFocused: false,
    alternativeNotice: '',
  };
}

export function replayAlternativesState(state: AppState): AppState {
  if (!state.alternativesResult || state.alternativesResult.status !== 'ready') return state;
  const report = checkPattern(state.pattern);
  const replays = replayAllPassingAlternatives(state.pattern, report, state.alternativesResult);
  return {
    ...state,
    alternativeReplays: replays,
    alternativeConsequenceFocused: false,
    alternativeNotice: '',
  };
}

export function selectAlternativeState(state: AppState, altIndex: number): AppState {
  if (state.alternativesResult?.status !== 'ready' || !state.alternativesResult.alternatives[altIndex]) return state;
  return { ...state, selectedAlternativeIndex: altIndex, alternativeConsequenceFocused: false, alternativeNotice: '' };
}

export function toggleAlternativeConsequenceState(state: AppState): AppState {
  const idx = state.selectedAlternativeIndex;
  if (idx === null || !state.alternativeReplays?.[idx] || state.alternativeReplays[idx].status !== 'regression') return state;
  return { ...state, alternativeConsequenceFocused: !state.alternativeConsequenceFocused };
}

export function closeAlternativesState(state: AppState): AppState {
  if (!state.alternativesResult && state.selectedAlternativeIndex === null) return state;
  return { ...state, alternativesResult: null, selectedAlternativeIndex: null, alternativeReplays: null, alternativeConsequenceFocused: false, alternativeNotice: '' };
}

export function applyRepairState(state: AppState): AppState {
  const { repair } = evaluateState(state);
  if (!repair?.canApply || !repair.candidate) return state;
  const proposed = clonePattern(repair.candidate.proposedPattern);
  return pruneInvalidLineage({
    ...state,
    ...reconcileExpectedIncreases(proposed, state, state.rowIds),
    ...pushHistory(state),
    ...bumpDraft(state),
    exampleId: '',
    pattern: proposed,
    selection: null,
    copyNotice: '',
  });
}

export function setExpectedIncreasesState(state: AppState, rowIndex: number, raw: string): AppState {
  return { ...state, ...applyExpectedIncreasesInput(state.pattern, state, rowIndex, raw), ...bumpDraft(state) };
}

export function clearExpectedIncreasesState(state: AppState, rowIndex: number): AppState {
  const cleared = clearExpectedIncreaseAt(state, rowIndex);
  const selection = state.selection?.row === rowIndex + 1 && state.selection.source === 'expected-missing'
    ? null
    : state.selection;
  return { ...state, ...cleared, ...bumpDraft(state), selection };
}

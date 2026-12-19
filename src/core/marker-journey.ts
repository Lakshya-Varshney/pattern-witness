import type { Direction, PatternInput, Report, TracedOperation } from './model';
import { boundedInteger, parseMarkers } from './parse';
import { MAX_STITCHES } from './model';

export interface MarkerJourneyStep {
  row: number;
  direction: Direction;
  inputGap: number;
  outputGap: number | null;
  status: 'survived' | 'consumed';
  lostBy?: TracedOperation;
}

export interface MarkerPlacementJourney {
  id: string;
  originRow: number;
  originGap: number;
  label: string;
  steps: MarkerJourneyStep[];
  outcome: 'consumed' | 'replaced' | 'active';
  replacedAtRow?: number;
  endNote: string;
}

export function traceMarkerJourneys(pattern: PatternInput, report: Report): MarkerPlacementJourney[] {
  if (!report.rows.length) return [];
  const width = boundedInteger(pattern.width, MAX_STITCHES);
  if (width === null) return [];
  const initialGaps = parseMarkers(pattern.marker, width);
  if (initialGaps === null) return [];

  const all: MarkerPlacementJourney[] = [];
  let active: { journey: MarkerPlacementJourney; currentGap: number }[] = [];

  for (const gap of initialGaps) {
    const journey: MarkerPlacementJourney = {
      id: `r0:g${gap}`,
      originRow: 0,
      originGap: gap,
      label: `Foundation: after stitch ${gap}`,
      steps: [],
      outcome: 'active',
      endNote: '',
    };
    all.push(journey);
    active.push({ journey, currentGap: gap });
  }

  for (const row of report.rows) {
    const input = pattern.rows[row.number - 1];
    if (input?.replacement.trim()) {
      for (const item of active) {
        item.journey.outcome = 'replaced';
        item.journey.replacedAtRow = row.number;
      }
      const nextGaps = parseMarkers(input.replacement, row.trace.inputWidth) ?? [];
      active = nextGaps.map(gap => {
        const journey: MarkerPlacementJourney = {
          id: `r${row.number}:g${gap}`,
          originRow: row.number,
          originGap: gap,
          label: `Row ${row.number} replacement: after stitch ${gap}`,
          steps: [],
          outcome: 'active',
          endNote: '',
        };
        all.push(journey);
        return { journey, currentGap: gap };
      });
    }

    const lostByGap = new Map(row.trace.lostGaps.map(loss => [loss.gap, loss.operation]));
    const nextActive: typeof active = [];
    let outIdx = 0;

    for (const item of active) {
      const lostBy = lostByGap.get(item.currentGap);
      if (lostBy) {
        item.journey.steps.push({
          row: row.number,
          direction: row.trace.direction,
          inputGap: item.currentGap,
          outputGap: null,
          status: 'consumed',
          lostBy,
        });
        item.journey.outcome = 'consumed';
      } else {
        const outGap = row.trace.outputGaps[outIdx++] ?? null;
        item.journey.steps.push({
          row: row.number,
          direction: row.trace.direction,
          inputGap: item.currentGap,
          outputGap: outGap,
          status: 'survived',
        });
        if (outGap !== null) nextActive.push({ journey: item.journey, currentGap: outGap });
      }
    }
    active = nextActive;
  }

  for (const journey of all) {
    if (journey.outcome === 'consumed') {
      const last = journey.steps[journey.steps.length - 1];
      journey.endNote = `Consumed at row ${last.row}.`;
    } else if (journey.outcome === 'replaced') {
      journey.endNote = `Replaced before row ${journey.replacedAtRow} (later placement tracked separately).`;
    } else if (report.stopped) {
      journey.endNote = `No more traced rows (tracing stopped at row ${report.stopped.row}).`;
    } else {
      journey.endNote = 'No more traced rows follow this marker.';
    }
  }

  return all;
}

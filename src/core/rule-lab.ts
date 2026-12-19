import { checkPattern } from './check';
import { emptyRow, type Direction, type PatternInput, type Report } from './model';

export const MIN_LAB_WIDTH = 2;
export const MAX_LAB_WIDTH = 12;

export type LabClass = 'both' | 'mirror-only' | 'edge-only' | 'neither';

export interface LabPair {
  a: number;
  b: number;
  text: string;
  outputWidth: number;
  mirrorPass: boolean;
  edgePass: boolean;
  classification: LabClass;
  pattern: PatternInput;
  report: Report;
}

export interface LabGrid {
  width: number;
  gap: number;
  direction: Direction;
  pairs: LabPair[];
  totals: {
    pairs: number;
    mirrorPass: number;
    edgePass: number;
    both: number;
    mirrorOnly: number;
    edgeOnly: number;
    neither: number;
  };
}

export function clampLabConfig(width: number, gap: number, direction: Direction): {
  width: number;
  gap: number;
  direction: Direction;
} {
  const safeWidth = Number.isInteger(width)
    ? Math.min(MAX_LAB_WIDTH, Math.max(MIN_LAB_WIDTH, width))
    : 8;
  const safeGap = Number.isInteger(gap)
    ? Math.min(safeWidth - 1, Math.max(1, gap))
    : Math.min(safeWidth - 1, Math.max(1, Math.floor(safeWidth / 2)));
  return { width: safeWidth, gap: safeGap, direction: direction === 'rtl' ? 'rtl' : 'ltr' };
}

export function formatTwoIncRow(width: number, a: number, b: number, direction: Direction): string {
  const [low, high] = a < b ? [a, b] : [b, a];
  const ops: ('sc' | 'inc')[] = Array.from({ length: width }, (_, idx) => {
    const pos = idx + 1;
    return pos === low || pos === high ? 'inc' : 'sc';
  });
  if (direction === 'rtl') ops.reverse();
  const tokens: string[] = [];
  let i = 0;
  while (i < ops.length) {
    const op = ops[i];
    let count = 1;
    while (i + count < ops.length && ops[i + count] === op) count++;
    tokens.push(count === 1 ? op : `${count}${op}`);
    i += count;
  }
  return tokens.join(' ');
}

export function buildLabPair(width: number, gap: number, direction: Direction, a: number, b: number): LabPair {
  const [low, high] = a < b ? [a, b] : [b, a];
  const text = formatTwoIncRow(width, low, high, direction);
  const pattern: PatternInput = {
    width: String(width),
    marker: String(gap),
    direction,
    confirmTurning: true,
    rows: [{
      ...emptyRow(),
      text,
      expected: String(width + 2),
      mirror: true,
      edge: true,
      setup: 'uncounted',
    }],
  };
  const report = checkPattern(pattern);
  const row = report.rows[0];
  const mirrorPass = row.checks.mirror.verdict === 'pass';
  const edgePass = row.checks.edge.verdict === 'pass';
  const classification: LabClass = mirrorPass && edgePass
    ? 'both'
    : mirrorPass
      ? 'mirror-only'
      : edgePass
        ? 'edge-only'
        : 'neither';
  return {
    a: low,
    b: high,
    text,
    outputWidth: row.trace.outputWidth,
    mirrorPass,
    edgePass,
    classification,
    pattern,
    report,
  };
}

export function evaluateRuleLab(width: number, gap: number, direction: Direction): LabGrid {
  const cfg = clampLabConfig(width, gap, direction);
  const pairs: LabPair[] = [];
  let mirrorPass = 0;
  let edgePass = 0;
  let both = 0;
  let mirrorOnly = 0;
  let edgeOnly = 0;
  let neither = 0;

  for (let a = 1; a < cfg.width; a++) {
    for (let b = a + 1; b <= cfg.width; b++) {
      const pair = buildLabPair(cfg.width, cfg.gap, cfg.direction, a, b);
      pairs.push(pair);
      if (pair.mirrorPass) mirrorPass++;
      if (pair.edgePass) edgePass++;
      if (pair.classification === 'both') both++;
      else if (pair.classification === 'mirror-only') mirrorOnly++;
      else if (pair.classification === 'edge-only') edgeOnly++;
      else neither++;
    }
  }

  return {
    width: cfg.width,
    gap: cfg.gap,
    direction: cfg.direction,
    pairs,
    totals: {
      pairs: pairs.length,
      mirrorPass,
      edgePass,
      both,
      mirrorOnly,
      edgeOnly,
      neither,
    },
  };
}

export interface LabChallenge {
  id: 'mirror-not-edge' | 'odd-conflict';
  title: string;
  setup: string;
  question: string;
  options: { value: string; label: string }[];
  correctValue: string;
  explanation: () => string;
}

export const LAB_CHALLENGES: readonly LabChallenge[] = [
  {
    id: 'mirror-not-edge',
    title: 'Challenge 1: Interior mirror pair',
    setup: 'Width 8, marker after stitch 4, left to right, pair (2, 7) — row sc inc 4sc inc sc (10 out).',
    question: 'Under mirror shaping and exact-edge widening, what does the checker report?',
    options: [
      { value: 'both', label: 'Passes both rules' },
      { value: 'mirror-only', label: 'Passes mirror shaping only' },
      { value: 'edge-only', label: 'Passes exact-edge widening only' },
      { value: 'neither', label: 'Fails both rules' },
    ],
    correctValue: 'mirror-only',
    explanation: () => {
      const pair = buildLabPair(8, 4, 'ltr', 2, 7);
      const row = pair.report.rows[0];
      return `Mirror shaping: ${row.checks.mirror.verdict} (${row.checks.mirror.message}) Exact-edge widening: ${row.checks.edge.verdict} (${row.checks.edge.message})`;
    },
  },
  {
    id: 'odd-conflict',
    title: 'Challenge 2: Off-center marker on width 7',
    setup: 'Width 7, marker after stitch 3, left to right, two inc operations and sc elsewhere (9 out).',
    question: 'How many pairs pass mirror shaping AND exact-edge widening together?',
    options: [
      { value: '0', label: '0 pairs (conflict in this setup)' },
      { value: '1', label: '1 pair (1 and 7)' },
      { value: '3', label: '3 pairs' },
    ],
    correctValue: '0',
    explanation: () => {
      const grid = evaluateRuleLab(7, 3, 'ltr');
      const mirrorPairs = grid.pairs.filter(p => p.mirrorPass).map(p => `(${p.a}, ${p.b})`).join(', ');
      const edgePairs = grid.pairs.filter(p => p.edgePass).map(p => `(${p.a}, ${p.b})`).join(', ');
      return `${grid.totals.mirrorPass} pairs pass mirror shaping: ${mirrorPairs}. ${grid.totals.edgePass} pair passes exact-edge widening: ${edgePairs}. ${grid.totals.both} pairs pass both because across gap 3 stitch 1 reflects to 6, while exact edges require 1 and 7.`;
    },
  },
];

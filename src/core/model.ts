export const MAX_ROWS = 100;
export const MAX_STITCHES = 200;
export const MAX_ROW_TEXT = 4096;

export type Direction = 'ltr' | 'rtl';
export type Stitch = 'sc' | 'inc' | 'inc3' | 'dec';
export type Setup = 'none' | 'uncounted' | 'counted' | 'unknown';
export type Side = 'left' | 'right';
export type SingleEdge = 'none' | 'left' | 'right';
export type Rule = 'input' | 'marker' | 'count' | 'mirror' | 'edge' | 'edgeDec' | 'singleEdge';
export type Verdict = 'pass' | 'fail' | 'unchecked' | 'unavailable';

export interface RowInput {
  text: string;
  expected: string;
  replacement: string;
  mirror: boolean;
  edge: boolean;
  edgeDec?: boolean;
  singleEdge?: SingleEdge;
  setup: Setup;
}

export interface PatternInput {
  width: string;
  marker: string;
  direction: Direction;
  confirmTurning: boolean;
  rows: RowInput[];
}

export interface Source {
  token: string;
  start: number;
  end: number;
}

export interface Operation {
  stitch: Stitch;
  instruction: number;
  source: Source;
  repeatIndex: number;
  repeatCount: number;
}

export interface TracedOperation extends Operation {
  inputs: number[];
  outputs: number[];
}

export interface LostGap {
  gap: number;
  operation: TracedOperation;
}

export interface RowTrace {
  direction: Direction;
  inputWidth: number;
  outputWidth: number;
  inputGap: number | null;
  outputGap: number | null;
  inputGaps: number[];
  outputGaps: number[];
  lostBy?: TracedOperation;
  lostGaps: LostGap[];
  operations: TracedOperation[];
}

export interface Finding {
  row: number;
  rule: Rule;
  kind: 'fail' | 'unavailable' | 'loss';
  code: string;
  message: string;
  source?: Source;
  operation?: TracedOperation;
  positions?: number[];
  markerOrigin?: { row: number; gap: number };
}

export interface Check {
  verdict: Verdict;
  message: string;
}

export type CheckName = 'count' | 'mirror' | 'edge' | 'edgeDec' | 'singleEdge';

export interface CheckedRow {
  number: number;
  trace: RowTrace;
  checks: Record<CheckName, Check>;
  findings: Finding[];
}

export interface Report {
  rows: CheckedRow[];
  stopped?: Finding;
}

export function rowDirection(first: Direction, index: number): Direction {
  if (index % 2 === 0) return first;
  return first === 'ltr' ? 'rtl' : 'ltr';
}

export function emptyRow(): RowInput {
  return {
    text: '',
    expected: '',
    replacement: '',
    mirror: false,
    edge: false,
    edgeDec: false,
    singleEdge: 'none',
    setup: 'none',
  };
}

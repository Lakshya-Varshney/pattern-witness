import type { CheckedRow, Side, SingleEdge, Stitch } from './model';

function formatStitches(stitches: Stitch[]): string {
  const tokens: string[] = [];
  let index = 0;
  while (index < stitches.length) {
    const stitch = stitches[index];
    let count = 1;
    while (index + count < stitches.length && stitches[index + count] === stitch) count++;
    tokens.push(count === 1 ? stitch : `${count}${stitch}`);
    index += count;
  }
  return tokens.join(' ');
}

export function buildSwappedIncText(row: CheckedRow, fromPosition: number, toPosition: number): {
  text: string;
  fromInstruction: number;
  toInstruction: number;
  fromToken?: string;
  toToken?: string;
  newFromInstruction: number;
  newToInstruction: number;
} {
  const { operations } = row.trace;
  const fromOp = operations.find(op => op.stitch === 'inc' && op.inputs[0] === fromPosition);
  const toOp = operations.find(op => op.stitch === 'sc' && op.inputs[0] === toPosition);
  if (!fromOp || !toOp) {
    throw new Error(`Invalid swap positions ${fromPosition} and ${toPosition}.`);
  }

  // Build stitch strip in working order so run-length formatting matches the written row.
  const stitches = operations.map(op => op.stitch);
  stitches[fromOp.instruction - 1] = 'sc';
  stitches[toOp.instruction - 1] = 'inc';

  return {
    text: formatStitches(stitches),
    fromInstruction: fromOp.instruction,
    toInstruction: toOp.instruction,
    fromToken: fromOp.source.token,
    toToken: toOp.source.token,
    newFromInstruction: fromOp.instruction,
    newToInstruction: toOp.instruction,
  };
}

/**
 * Shifts one decrease to another 2-stitch physical span by placing sc across the vacated
 * positions and dec across the target span, preserving total consumed and produced counts.
 */
export function buildMovedDecText(row: CheckedRow, fromStart: number, toStart: number): {
  text: string;
  fromInstruction: number;
  toInstruction: number;
  fromToken?: string;
  newToInstruction: number;
} | null {
  const { direction, inputWidth, operations } = row.trace;
  const fromOp = operations.find(op => {
    if (op.stitch !== 'dec') return false;
    const min = Math.min(...op.inputs);
    return min === fromStart;
  });
  if (!fromOp) return null;

  // Expand to physical 1..inputWidth stitch ownership.
  const physical = new Array<Stitch | 'dec-tail'>(inputWidth).fill('sc');
  for (const op of operations) {
    const sorted = [...op.inputs].sort((a, b) => a - b);
    if (op.stitch === 'dec') {
      physical[sorted[0] - 1] = 'dec';
      physical[sorted[1] - 1] = 'dec-tail';
    } else {
      physical[sorted[0] - 1] = op.stitch;
    }
  }

  // Vacate original dec span into two sc stitches.
  physical[fromStart - 1] = 'sc';
  physical[fromStart] = 'sc';

  // Target span must now hold two plain sc stitches (non-overlapping with other shaping ops).
  if (toStart < 1 || toStart + 1 > inputWidth) return null;
  if (physical[toStart - 1] !== 'sc' || physical[toStart] !== 'sc') return null;
  physical[toStart - 1] = 'dec';
  physical[toStart] = 'dec-tail';

  // Rebuild operation list in working order.
  const working: Stitch[] = [];
  let newToInstruction = 1;
  if (direction === 'ltr') {
    for (let p = 0; p < inputWidth; p++) {
      const slot = physical[p];
      if (slot === 'dec-tail') continue;
      working.push(slot);
      if (p === toStart - 1) newToInstruction = working.length;
    }
  } else {
    for (let p = inputWidth - 1; p >= 0; p--) {
      const slot = physical[p];
      if (slot === 'dec-tail') continue;
      working.push(slot);
      if (p === toStart - 1) newToInstruction = working.length;
    }
  }

  return {
    text: formatStitches(working),
    fromInstruction: fromOp.instruction,
    toInstruction: newToInstruction,
    fromToken: fromOp.source.token,
    newToInstruction,
  };
}

export function isOnEditableSide(position: number, gap: number, preserve: Side): boolean {
  return preserve === 'left' ? position > gap : position <= gap;
}

export function swapSatisfiesEdge(incSet: Set<number>, inc3Count: number, decCount: number, inputWidth: number, from: number, to: number): boolean {
  if (inputWidth < 2 || inc3Count > 0 || decCount > 0 || incSet.size !== 2) return false;
  const remaining = [...incSet].filter(p => p !== from);
  const a = remaining[0];
  const b = to;
  return (a === 1 && b === inputWidth) || (a === inputWidth && b === 1);
}

export function swapSatisfiesSingleEdge(
  incSet: Set<number>,
  inc3Count: number,
  decCount: number,
  inputWidth: number,
  edgeSide: SingleEdge,
  from: number,
  to: number,
): boolean {
  if (edgeSide === 'none') return true;
  if (inc3Count > 0 || decCount > 0 || incSet.size !== 1) return false;
  const target = edgeSide === 'left' ? 1 : inputWidth;
  return to === target && incSet.has(from);
}

export function swapSatisfiesMirror(
  incSet: Set<number>,
  inc3MirrorOk: boolean,
  decMirrorOk: boolean,
  gap: number,
  inputWidth: number,
  from: number,
  to: number,
): boolean {
  if (!decMirrorOk || !inc3MirrorOk) return false;
  const hasInc = (pos: number): boolean => pos === to || (pos !== from && incSet.has(pos));
  for (const pos of incSet) {
    if (pos === from) continue;
    const reflected = 2 * gap + 1 - pos;
    if (reflected < 1 || reflected > inputWidth || !hasInc(reflected)) return false;
  }
  const reflectedTo = 2 * gap + 1 - to;
  return reflectedTo >= 1 && reflectedTo <= inputWidth && hasInc(reflectedTo);
}

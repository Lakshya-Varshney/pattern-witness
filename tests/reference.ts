// Independent token-strip reference simulator.
// Deliberately imports nothing from src/core so production logic cannot validate itself.

export type RefDirection = 'ltr' | 'rtl';
export type RefStitch = 'sc' | 'inc' | 'dec';
export type RefVerdict = 'pass' | 'fail' | 'unchecked' | 'unavailable';

interface StitchToken {
  kind: 'st';
  pos: number;
  side?: 'left' | 'right';
}

interface GapToken {
  kind: 'gap';
}

type StripToken = StitchToken | GapToken;

export interface RefRowResult {
  outputWidth: number;
  outputGap: number | null;
  lostMarker: boolean;
  mirror: RefVerdict;
  edge: RefVerdict;
  opInputs: { stitch: RefStitch; inputs: number[] }[];
}

export function simulateRow(
  ops: RefStitch[],
  direction: RefDirection,
  inputWidth: number,
  inputGap: number | null,
  checkMirrorRule: boolean,
  checkEdgeRule: boolean,
): RefRowResult {
  const inputStrip: StripToken[] = [];
  for (let p = 1; p <= inputWidth; p++) {
    inputStrip.push({
      kind: 'st',
      pos: p,
      side: inputGap === null ? undefined : p <= inputGap ? 'left' : 'right',
    });
    if (inputGap !== null && p === inputGap) {
      inputStrip.push({ kind: 'gap' });
    }
  }

  const workingStrip = direction === 'ltr' ? inputStrip : [...inputStrip].reverse();
  const outputStrip: StripToken[] = [];
  const opInputs: { stitch: RefStitch; inputs: number[] }[] = [];
  let lostMarker = false;
  let cursor = 0;

  for (const stitch of ops) {
    // Pass through a leading gap token between operations intact.
    while (cursor < workingStrip.length && workingStrip[cursor].kind === 'gap') {
      outputStrip.push(workingStrip[cursor]);
      cursor++;
    }

    const needed = stitch === 'dec' ? 2 : 1;
    const consumed: StitchToken[] = [];
    let gapInside = false;

    while (consumed.length < needed && cursor < workingStrip.length) {
      const token = workingStrip[cursor];
      cursor++;
      if (token.kind === 'gap') {
        gapInside = true;
      } else {
        consumed.push(token);
      }
    }

    if (consumed.length !== needed) {
      throw new Error('Reference simulator received invalid stitch consumption.');
    }

    if (gapInside) {
      lostMarker = true;
    }

    opInputs.push({ stitch, inputs: consumed.map(t => t.pos) });
    const emitCount = stitch === 'inc' ? 2 : 1;
    for (let e = 0; e < emitCount; e++) {
      outputStrip.push({ kind: 'st', pos: 0 });
    }
  }

  while (cursor < workingStrip.length) {
    const token = workingStrip[cursor];
    cursor++;
    if (token.kind === 'gap') outputStrip.push(token);
    else throw new Error('Reference simulator left unconsumed stitches.');
  }

  const finalStrip = direction === 'ltr' ? outputStrip : [...outputStrip].reverse();
  const outputWidth = finalStrip.filter(t => t.kind === 'st').length;
  const gapIndex = finalStrip.findIndex(t => t.kind === 'gap');
  const outputGap = gapIndex === -1 ? null : finalStrip.slice(0, gapIndex).filter(t => t.kind === 'st').length;

  let mirror: RefVerdict = 'unchecked';
  if (checkMirrorRule) {
    if (inputGap === null || lostMarker) {
      mirror = 'unavailable';
    } else {
      // Compare outward distance signatures from the gap on left vs right sides.
      const leftSigs = new Set<string>();
      const rightSigs = new Set<string>();
      for (const { stitch, inputs } of opInputs) {
        if (stitch === 'sc') continue;
        const onLeft = inputs.every(p => p <= inputGap);
        const onRight = inputs.every(p => p > inputGap);
        if (!onLeft && !onRight) {
          mirror = 'fail';
          break;
        }
        const dists = inputs
          .map(p => (onLeft ? inputGap + 1 - p : p - inputGap))
          .sort((a, b) => a - b)
          .join(',');
        const sig = `${stitch}:${dists}`;
        if (onLeft) leftSigs.add(sig);
        else rightSigs.add(sig);
      }
      if (mirror !== 'fail') {
        const same = leftSigs.size === rightSigs.size && [...leftSigs].every(s => rightSigs.has(s));
        mirror = same ? 'pass' : 'fail';
      }
    }
  }

  let edge: RefVerdict = 'unchecked';
  if (checkEdgeRule) {
    if (inputWidth < 2) {
      edge = 'fail';
    } else {
      const byPos = new Map<number, RefStitch>();
      let hasDec = false;
      for (const { stitch, inputs } of opInputs) {
        if (stitch === 'dec') {
          hasDec = true;
          break;
        }
        byPos.set(inputs[0], stitch);
      }
      if (hasDec) {
        edge = 'fail';
      } else {
        let ok = true;
        for (let p = 1; p <= inputWidth; p++) {
          const want: RefStitch = p === 1 || p === inputWidth ? 'inc' : 'sc';
          if (byPos.get(p) !== want) {
            ok = false;
            break;
          }
        }
        edge = ok ? 'pass' : 'fail';
      }
    }
  }

  return { outputWidth, outputGap, lostMarker, mirror, edge, opInputs };
}

export function enumerateLegalRows(inputWidth: number): RefStitch[][] {
  const results: RefStitch[][] = [];
  const current: RefStitch[] = [];

  function walk(remaining: number): void {
    if (remaining === 0) {
      results.push([...current]);
      return;
    }
    current.push('sc');
    walk(remaining - 1);
    current.pop();

    current.push('inc');
    walk(remaining - 1);
    current.pop();

    if (remaining >= 2) {
      current.push('dec');
      walk(remaining - 2);
      current.pop();
    }
  }

  walk(inputWidth);
  return results;
}

export interface RefPatternRowInput {
  ops: RefStitch[];
  replacement: number | null;
  mirror: boolean;
  edge: boolean;
}

export interface RefPatternRowResult extends RefRowResult {
  direction: RefDirection;
  inputGap: number | null;
  lostAt: number | null;
}

export function simulatePattern(
  width: number,
  marker: number | null,
  firstDirection: RefDirection,
  rows: RefPatternRowInput[],
): RefPatternRowResult[] {
  let currentWidth = width;
  let currentGap = marker;
  let lostAt: number | null = null;
  const out: RefPatternRowResult[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const direction: RefDirection = i % 2 === 0 ? firstDirection : firstDirection === 'ltr' ? 'rtl' : 'ltr';
    if (row.replacement !== null) {
      currentGap = row.replacement;
      lostAt = null;
    }
    const inputGap = currentGap;
    const res = simulateRow(row.ops, direction, currentWidth, inputGap, row.mirror, row.edge);
    if (res.lostMarker) lostAt = i + 1;
    out.push({ ...res, direction, inputGap, lostAt });
    currentWidth = res.outputWidth;
    currentGap = res.outputGap;
  }

  return out;
}


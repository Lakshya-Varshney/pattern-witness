// Independent token-strip reference simulator.
// Deliberately imports nothing from src/core so production logic cannot validate itself.

export type RefDirection = 'ltr' | 'rtl';
export type RefStitch = 'sc' | 'inc' | 'inc3' | 'dec';
export type RefSingleEdge = 'none' | 'left' | 'right';
export type RefVerdict = 'pass' | 'fail' | 'unchecked' | 'unavailable';

interface StitchToken {
  kind: 'st';
  pos: number;
}

interface GapToken {
  kind: 'gap';
  gap: number;
}

type StripToken = StitchToken | GapToken;

export interface RefRowResult {
  outputWidth: number;
  outputGap: number | null;
  outputGaps: number[];
  lostMarker: boolean;
  lostGaps: number[];
  mirror: RefVerdict;
  edge: RefVerdict;
  edgeDec: RefVerdict;
  singleEdge: RefVerdict;
  opInputs: { stitch: RefStitch; inputs: number[] }[];
}

export function simulateRow(
  ops: RefStitch[],
  direction: RefDirection,
  inputWidth: number,
  inputGap: number | null,
  checkMirrorRule: boolean,
  checkEdgeRule: boolean,
  extra?: { inputGaps?: number[]; checkEdgeDec?: boolean; singleEdge?: RefSingleEdge },
): RefRowResult {
  const inputGaps = extra?.inputGaps
    ? [...extra.inputGaps].sort((a, b) => a - b)
    : inputGap === null ? [] : [inputGap];
  const primaryGap = inputGaps.length ? inputGaps[0] : null;
  const gapSet = new Set(inputGaps);

  const inputStrip: StripToken[] = [];
  for (let p = 1; p <= inputWidth; p++) {
    inputStrip.push({ kind: 'st', pos: p });
    if (gapSet.has(p)) {
      inputStrip.push({ kind: 'gap', gap: p });
    }
  }

  const workingStrip = direction === 'ltr' ? inputStrip : [...inputStrip].reverse();
  const outputStrip: StripToken[] = [];
  const opInputs: { stitch: RefStitch; inputs: number[] }[] = [];
  const lostGapList: number[] = [];
  let cursor = 0;

  for (const stitch of ops) {
    while (cursor < workingStrip.length && workingStrip[cursor].kind === 'gap') {
      outputStrip.push(workingStrip[cursor]);
      cursor++;
    }

    const needed = stitch === 'dec' ? 2 : 1;
    const consumed: StitchToken[] = [];
    while (consumed.length < needed && cursor < workingStrip.length) {
      const token = workingStrip[cursor++];
      if (token.kind === 'gap') {
        lostGapList.push(token.gap);
      } else {
        consumed.push(token);
      }
    }

    if (consumed.length !== needed) {
      throw new Error('Reference simulator received invalid stitch consumption.');
    }

    opInputs.push({ stitch, inputs: consumed.map(t => t.pos) });
    const emitCount = stitch === 'inc3' ? 3 : stitch === 'inc' ? 2 : 1;
    for (let e = 0; e < emitCount; e++) {
      outputStrip.push({ kind: 'st', pos: 0 });
    }
  }

  while (cursor < workingStrip.length) {
    const token = workingStrip[cursor++];
    if (token.kind === 'gap') outputStrip.push(token);
    else throw new Error('Reference simulator left unconsumed stitches.');
  }

  const finalStrip = direction === 'ltr' ? outputStrip : [...outputStrip].reverse();
  const outputWidth = finalStrip.filter(t => t.kind === 'st').length;
  const outputGaps: number[] = [];
  let seenSt = 0;
  for (const tok of finalStrip) {
    if (tok.kind === 'st') seenSt++;
    else outputGaps.push(seenSt);
  }
  const lostMarker = primaryGap !== null && lostGapList.includes(primaryGap);
  const outputGap = primaryGap === null || lostMarker
    ? null
    : (() => {
      const idx = finalStrip.findIndex(t => t.kind === 'gap' && t.gap === primaryGap);
      return idx === -1 ? null : finalStrip.slice(0, idx).filter(t => t.kind === 'st').length;
    })();

  let mirror: RefVerdict = 'unchecked';
  if (checkMirrorRule) {
    if (primaryGap === null || lostMarker) {
      mirror = 'unavailable';
    } else {
      const leftSigs = new Set<string>();
      const rightSigs = new Set<string>();
      for (const { stitch, inputs } of opInputs) {
        if (stitch === 'sc') continue;
        const onLeft = inputs.every(p => p <= primaryGap);
        const onRight = inputs.every(p => p > primaryGap);
        if (!onLeft && !onRight) {
          mirror = 'fail';
          break;
        }
        const dists = inputs
          .map(p => (onLeft ? primaryGap + 1 - p : p - primaryGap))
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
      let hasBad = false;
      for (const { stitch, inputs } of opInputs) {
        if (stitch === 'dec' || stitch === 'inc3') {
          hasBad = true;
          break;
        }
        byPos.set(inputs[0], stitch);
      }
      if (hasBad) {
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

  let edgeDec: RefVerdict = 'unchecked';
  if (extra?.checkEdgeDec) {
    if (inputWidth < 4) {
      edgeDec = 'fail';
    } else {
      let ok = true;
      for (const { stitch, inputs } of opInputs) {
        const s = [...inputs].sort((a, b) => a - b);
        const left = stitch === 'dec' && s[0] === 1 && s[1] === 2;
        const right = stitch === 'dec' && s[0] === inputWidth - 1 && s[1] === inputWidth;
        const mid = stitch === 'sc' && s[0] >= 3 && s[0] <= inputWidth - 2;
        if (!left && !right && !mid) {
          ok = false;
          break;
        }
      }
      edgeDec = ok ? 'pass' : 'fail';
    }
  }

  let singleEdge: RefVerdict = 'unchecked';
  const se = extra?.singleEdge ?? 'none';
  if (se !== 'none') {
    const target = se === 'left' ? 1 : inputWidth;
    let ok = true;
    for (const { stitch, inputs } of opInputs) {
      const want: RefStitch = inputs.length === 1 && inputs[0] === target ? 'inc' : 'sc';
      if (stitch !== want) {
        ok = false;
        break;
      }
    }
    singleEdge = ok ? 'pass' : 'fail';
  }

  return {
    outputWidth,
    outputGap,
    outputGaps,
    lostMarker,
    lostGaps: lostGapList.sort((a, b) => a - b),
    mirror,
    edge,
    edgeDec,
    singleEdge,
    opInputs,
  };
}

export function enumerateLegalRows(inputWidth: number, includeInc3 = false): RefStitch[][] {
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

    if (includeInc3) {
      current.push('inc3');
      walk(remaining - 1);
      current.pop();
    }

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

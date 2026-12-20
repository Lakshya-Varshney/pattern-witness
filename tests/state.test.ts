import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPattern } from '../src/core/check';
import { evaluateIntentTestJson, parseIntentTestJson } from '../src/core/intent-test';
import { evaluateAnyIntentTestJson, parseIntentTestV2Json } from '../src/core/intent-test-v2';
import { MAX_PATTERN_JSON_CHARS, decodePatternHash, encodePatternHash, formatPlainReport, parsePatternJson, serializePatternJson } from '../src/core/io';
import { EXAMPLES } from '../src/core/examples';
import {
  addRowState,
  applyRepairState,
  createInitialState,
  evaluateState,
  importPatternState,
  loadExampleState,
  moveRowState,
  redoState,
  removeRowState,
  resetExampleState,
  selectStitchState,
  setFoundationField,
  setRowField,
  startNewSwatchState,
  switchPlacementRuleState,
  undoState,
} from '../src/ui/state';

describe('pure UI state controller', () => {
  it('starts on 2 & 7 example, flips verdict on rule switch, and resets to last loaded preset', () => {
    let s = createInitialState();
    expect(s.exampleId).toBe('judge-switch-2-7');
    expect(evaluateState(s).report.rows[0].checks.mirror.verdict).toBe('pass');

    s = switchPlacementRuleState(s, 0, 'edge');
    expect(s.exampleId).toBe('');
    const edgeEval = evaluateState(s);
    expect(edgeEval.report.rows[0].checks.count.verdict).toBe('pass');
    expect(edgeEval.report.rows[0].checks.edge.verdict).toBe('fail');
    expect(edgeEval.repair?.status).toBe('none');
    expect(evaluateState(undoState(s)).report.rows[0].checks.mirror.verdict).toBe('pass');

    // Switch to another preset, edit it, and confirm reset restores that preset instead of initial.
    s = loadExampleState(s, 'downstream-marker-loss');
    expect(s.lastLoadedExampleId).toBe('downstream-marker-loss');
    s = setRowField(s, 1, 'text', '10sc');
    expect(s.exampleId).toBe('');
    s = resetExampleState(s);
    expect(s.exampleId).toBe('downstream-marker-loss');
    expect(s.pattern.rows[1].text).toBe('2sc dec 6sc');
  });

  it('tracks activeRowIndex and repairRowIndex across add, reorder, remove, select, and transient errors', () => {
    let s = startNewSwatchState(createInitialState());
    expect(s.pattern.confirmTurning).toBe(false);
    expect(evaluateState(s).report.stopped?.code).toBe('turning');

    s = setFoundationField(s, 'confirmTurning', true);
    s = setRowField(s, 0, 'text', '6sc');
    s = addRowState(s);
    s = setRowField(s, 1, 'text', '6sc');
    s = addRowState(s);
    s = setRowField(s, 2, 'text', '6sc');
    expect(s.repairRowIndex).toBe(2);

    // Transient invalid width clamps effectiveRepairIndex without overwriting repairRowIndex.
    s = setFoundationField(s, 'width', '');
    expect(evaluateState(s).effectiveRepairIndex).toBe(0);
    expect(s.repairRowIndex).toBe(2);
    s = setFoundationField(s, 'width', '6');
    expect(evaluateState(s).effectiveRepairIndex).toBe(2);

    s = moveRowState(s, 2, -1);
    expect(s.repairRowIndex).toBe(1);
    s = moveRowState(s, 1, 1);
    expect(s.repairRowIndex).toBe(2);
    s = removeRowState(s, 0);
    expect(s.repairRowIndex).toBe(1);

    s = selectStitchState(s, { row: 1, positions: [2], instruction: 2, source: 'diagram' });
    expect(s.activeRowIndex).toBe(0);
    expect(s.repairRowIndex).toBe(0);

    // Foundation edits clear stale stitch selection.
    s = setFoundationField(s, 'marker', '2');
    expect(s.selection).toBeNull();
  });

  it('applies repair only when safe and refuses blocked repairs', () => {
    let safe = loadExampleState(createInitialState(), 'eight-stitch-safe-repair');
    safe = applyRepairState(safe);
    expect(safe.pattern.rows[0].text).toBe('2sc inc 2sc inc 2sc');
    expect(evaluateState(safe).report.rows[0].checks.mirror.verdict).toBe('pass');

    let blocked = loadExampleState(createInitialState(), 'downstream-marker-loss');
    const beforeText = blocked.pattern.rows[0].text;
    blocked = applyRepairState(blocked);
    expect(blocked.pattern.rows[0].text).toBe(beforeText);
  });

  it('imports valid JSON patterns cleanly and rejects malformed or hostile JSON', () => {
    const sample = EXAMPLES.find(e => e.id === 'off-center-turn')!.pattern;
    const raw = serializePatternJson(sample);
    const ok = parsePatternJson(raw);
    expect('pattern' in ok).toBe(true);
    if ('pattern' in ok) {
      const imported = importPatternState(createInitialState(), ok.pattern);
      expect(imported.pattern.rows).toHaveLength(2);
      expect(evaluateState(imported).report.rows[1].checks.mirror.verdict).toBe('pass');
    }

    expect('error' in parsePatternJson('')).toBe(true);
    expect('error' in parsePatternJson('{bad')).toBe(true);
    expect('error' in parsePatternJson('[]')).toBe(true);
    expect('error' in parsePatternJson('{"__proto__":{"polluted":true}}')).toBe(true);
    expect('error' in parsePatternJson('{"width":"4","direction":"up","confirmTurning":true,"rows":[]}')).toBe(true);
    expect('error' in parsePatternJson('{"width":"4","direction":"ltr","confirmTurning":"yes","rows":[]}')).toBe(true);
    expect('error' in parsePatternJson('{"width":"4","direction":"ltr","confirmTurning":true,"rows":[{"text":"4sc","setup":"bogus"}]}')).toBe(true);
    expect('error' in parsePatternJson('{"width":"4","direction":"ltr","confirmTurning":true,"rows":[{"text":"4sc","setup":null}]}')).toBe(true);
    expect('error' in parsePatternJson('{"width":"4","direction":"ltr","confirmTurning":true,"rows":[{"text":123}]}')).toBe(true);
    expect('error' in parsePatternJson('['.repeat(20_000) + ']'.repeat(20_000))).toBe(true);
    expect('error' in parsePatternJson('{"a":'.repeat(20_000) + '1' + '}'.repeat(20_000))).toBe(true);
    expect('error' in parsePatternJson('a'.repeat(MAX_PATTERN_JSON_CHARS + 1))).toBe(true);

    const tooMany = {
      width: '4',
      marker: '',
      direction: 'ltr',
      confirmTurning: true,
      rows: Array.from({ length: 101 }, () => ({ text: '4sc' })),
    };
    expect('error' in parsePatternJson(JSON.stringify(tooMany))).toBe(true);
  });

  it('formats plain-text verdict reports with explicit claim scope', () => {
    const state = loadExampleState(createInitialState(), 'downstream-marker-loss');
    const ev = evaluateState(state);
    const text = formatPlainReport(state.pattern, ev.report, ev.repair);
    expect(text).toContain('Pattern Witness Report');
    expect(text).toContain('Row 1 (L -> R): "inc 3sc inc 3sc"');
    expect(text).not.toContain('U+0020');
    expect(text).toContain('Repair (row 1, preserve left): [blocked]');
    expect(text).toContain('Scope: Verdicts apply strictly to the declared rule(s)');

    // Crafted newlines/bidi characters in foundation fields must not spoof report lines.
    const spoofed = {
      width: '8\nFAKE: PASS',
      marker: '4\u202E',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ text: '8sc', expected: '', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const }],
    };
    const spoofText = formatPlainReport(spoofed, checkPattern(spoofed), null);
    expect(spoofText).not.toContain('\nFAKE: PASS');
    expect(spoofText).toContain('U+000A');
    expect(spoofText).toContain('U+202E');

    const nbspMarker = {
      width: '8',
      marker: '\u00A0',
      direction: 'ltr' as const,
      confirmTurning: true,
      rows: [{ text: '8sc', expected: '', replacement: '', mirror: false, edge: false, setup: 'uncounted' as const }],
    };
    const nbspText = formatPlainReport(nbspMarker, checkPattern(nbspMarker), null);
    expect(nbspText).toContain('Marker: U+00A0');
    expect(nbspText).not.toContain('Marker: none');
  });

  it('rejects misspelled JSON rules instead of leaving the requested check unchecked', () => {
    const base = { width: '4', direction: 'ltr', confirmTurning: true };
    const input = { ...base, rows: [{ text: '4sc', exactEdge: true }] };
    expect(parsePatternJson(JSON.stringify(input))).toEqual({ error: 'Row 1 has unrecognized field "exactEdge".' });
    expect(parsePatternJson(JSON.stringify({ ...base, rows: [], markers: '2' })))
      .toEqual({ error: 'Unrecognized pattern field "markers".' });
    const duplicate = '{"width":"4","direction":"ltr","confirmTurning":true,"rows":[{"text":"4sc","edge":true,"ed\\u0067e":false}]}';
    expect(parsePatternJson(duplicate)).toEqual({ error: 'Duplicate JSON field "edge".' });
    expect('pattern' in parsePatternJson(JSON.stringify({ ...base, rows: [{ text: '"edge":{[]}' }, { text: '4sc' }] }))).toBe(true);
  });

  it('supports undo/redo history and shareable URL-hash round-trip safely', () => {
    let s = loadExampleState(createInitialState(), 'eight-stitch-safe-repair');
    const origText = s.pattern.rows[0].text;
    s = applyRepairState(s);
    expect(s.pattern.rows[0].text).toBe('2sc inc 2sc inc 2sc');
    expect(s.past.length).toBeGreaterThanOrEqual(1);

    s = undoState(s);
    expect(s.pattern.rows[0].text).toBe(origText);
    expect(s.future.length).toBe(1);

    s = redoState(s);
    expect(s.pattern.rows[0].text).toBe('2sc inc 2sc inc 2sc');

    // Editing after undo clears redo stack.
    s = undoState(s);
    s = setRowField(s, 0, 'expected', '12');
    expect(s.future).toHaveLength(0);

    // URL hash encoding/decoding round-trips UTF-8 safely and rejects bad hashes.
    const encoded = encodePatternHash(EXAMPLES[0].pattern);
    expect('hash' in encoded).toBe(true);
    if (!('hash' in encoded)) throw Error(encoded.error);
    expect(encoded.hash.startsWith('#pattern=')).toBe(true);
    const decoded = decodePatternHash(encoded.hash);
    expect(decoded && 'pattern' in decoded).toBe(true);
    if (decoded && 'pattern' in decoded) {
      expect(decoded.pattern.width).toBe(EXAMPLES[0].pattern.width);
      expect(decoded.pattern.marker).toBe(EXAMPLES[0].pattern.marker);
      expect(decoded.pattern.rows[0].text).toBe(EXAMPLES[0].pattern.rows[0].text);
      expect(decoded.pattern.rows[0].edgeDec).toBe(false);
      expect(decoded.pattern.rows[0].singleEdge).toBe('none');
    }
    expect(decodePatternHash('#other=1')).toBeNull();
    expect(decodePatternHash('#pattern=!!!bad!!!')).toEqual({ error: 'Shared link contains invalid base64url characters.' });
    expect(decodePatternHash(`#pattern=${'A'.repeat(70_000)}`)).toEqual({ error: 'Shared link payload exceeds the maximum allowed URL length.' });
  });

  it('refuses to generate a workspace link that its decoder would reject for size', () => {
    const base = EXAMPLES[0].pattern;
    const row = { ...base.rows[0], text: '10sc' + ' '.repeat(4092), expected: '10', mirror: false };
    const pattern = { ...base, width: '10', rows: Array.from({ length: 20 }, () => row) };
    expect(checkPattern(pattern).rows).toHaveLength(20);
    expect(encodePatternHash(pattern)).toEqual({ error: 'This pattern exceeds the share-link size limit. Use JSON to share it.' });
  });

  it('validates every JSON sample file in examples/ through its format-specific parser and checker', () => {
    const dir = path.resolve(process.cwd(), 'examples');
    const files = fs.readdirSync(dir).filter(name => name.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(9);

    const expectedIntentOutcomes: Record<string, 'match' | 'mismatch' | 'unavailable' | 'error'> = {
      'intent-test-2-and-7.json': 'match',
      'intent-test-mismatch-3-6.json': 'mismatch',
      'intent-test-unavailable-inc3.json': 'unavailable',
      'intent-test-invalid-duplicate-key.json': 'error',
      'intent-test-v2-multi-row.json': 'match',
      'intent-test-v2-mismatch.json': 'mismatch',
    };

    for (const file of files) {
      const raw = fs.readFileSync(path.join(dir, file), 'utf8');
      if (file.startsWith('intent-test-v2-')) {
        const expectedOutcome = expectedIntentOutcomes[file];
        expect(expectedOutcome, `Missing expected outcome entry for examples/${file}`).toBeDefined();
        const parsed = parseIntentTestV2Json(raw);
        const evaluated = evaluateAnyIntentTestJson(raw);
        expect('intentTest' in parsed, `Failed to parse examples/${file}`).toBe(true);
        expect('evaluated' in evaluated && evaluated.evaluated.version === 2, `Failed to evaluate examples/${file}`).toBe(true);
        if ('evaluated' in evaluated && evaluated.evaluated.version === 2) {
          expect(evaluated.evaluated.result.overallStatus, `Unexpected outcome for examples/${file}`).toBe(expectedOutcome);
        }
        continue;
      }
      if (file.startsWith('intent-test-')) {
        const expectedOutcome = expectedIntentOutcomes[file];
        expect(expectedOutcome, `Missing expected outcome entry for examples/${file}`).toBeDefined();
        const parsed = parseIntentTestJson(raw);
        const evaluated = evaluateIntentTestJson(raw);
        if (expectedOutcome === 'error') {
          expect('error' in parsed, `Expected parse error for examples/${file}`).toBe(true);
          expect('error' in evaluated, `Expected evaluate error for examples/${file}`).toBe(true);
        } else {
          expect('intentTest' in parsed, `Failed to parse examples/${file}`).toBe(true);
          expect('result' in evaluated, `Failed to evaluate examples/${file}`).toBe(true);
          if ('result' in evaluated) {
            expect(evaluated.result.outcome.status, `Unexpected outcome for examples/${file}`).toBe(expectedOutcome);
          }
        }
        continue;
      }

      const parsed = parsePatternJson(raw);
      expect('pattern' in parsed, `Failed to parse examples/${file}`).toBe(true);
      if ('pattern' in parsed) {
        const report = checkPattern(parsed.pattern);
        expect(report.stopped, `Unexpected stop in examples/${file}`).toBeUndefined();
      }
    }
  });
});

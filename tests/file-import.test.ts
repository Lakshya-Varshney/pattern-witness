import { describe, expect, it, vi } from 'vitest';
import { parseIntentTestJson } from '../src/core/intent-test';
import { parsePatternJson } from '../src/core/io';
import {
  ImportGuard,
  createImportGuard,
  readBoundedUtf8File,
  type BoundedFileInput,
} from '../src/ui/file-import';
import {
  createInitialState,
  loadExampleState,
  loadMismatchDemoState,
  redoState,
  setExpectedIncreasesState,
  setFoundationField,
  setRowField,
  undoState,
} from '../src/ui/state';

function makeFile(
  bytes: Uint8Array,
  overrides: Partial<BoundedFileInput> = {},
): { file: BoundedFileInput; arrayBufferSpy: ReturnType<typeof vi.fn<() => Promise<ArrayBuffer>>> } {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const arrayBufferSpy = vi.fn<() => Promise<ArrayBuffer>>().mockResolvedValue(copy.buffer);
  const file: BoundedFileInput = {
    name: 'candidate.json',
    size: bytes.byteLength,
    arrayBuffer: arrayBufferSpy,
    ...overrides,
  };
  return { file, arrayBufferSpy };
}

describe('readBoundedUtf8File hardening', () => {
  it('rejects oversized, negative, and non-finite file.size before calling arrayBuffer()', async () => {
    for (const badSize of [101, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { file, arrayBufferSpy } = makeFile(new Uint8Array([123, 125]), { size: badSize });
      const result = await readBoundedUtf8File(file, 100);
      expect(result).toEqual({ error: 'Selected file exceeds the 100 bytes import limit.' });
      expect(arrayBufferSpy).not.toHaveBeenCalled();
    }

    const { file: kibFile, arrayBufferSpy: kibSpy } = makeFile(new Uint8Array(0), { size: 256 * 1024 + 1 });
    expect(await readBoundedUtf8File(kibFile, 256 * 1024)).toEqual({
      error: 'Selected file exceeds the 256 KiB import limit.',
    });
    expect(kibSpy).not.toHaveBeenCalled();
  });

  it('rejects when buffer.byteLength exceeds maxBytes even if file.size underreports', async () => {
    const { file, arrayBufferSpy } = makeFile(new Uint8Array(101).fill(0x20), { size: 10 });
    const result = await readBoundedUtf8File(file, 100);
    expect(arrayBufferSpy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ error: 'Selected file exceeds the 100 bytes import limit.' });
  });

  it('rejects invalid UTF-8 byte sequences with fatal decoding and preserves UTF-8 BOM for JSON rejection', async () => {
    for (const bytes of [
      new Uint8Array([0xff, 0xfe]),
      new Uint8Array([0xe2, 0x82]),
      new Uint8Array([0x80]),
    ]) {
      const { file } = makeFile(bytes);
      expect(await readBoundedUtf8File(file, 1024)).toEqual({
        error: 'Selected file is not valid UTF-8 text.',
      });
    }

    const jsonBytes = new TextEncoder().encode('{"width":"8","direction":"ltr","confirmTurning":true,"rows":[{"text":"8sc"}]}');
    const bomBytes = new Uint8Array(3 + jsonBytes.length);
    bomBytes.set([0xef, 0xbb, 0xbf], 0);
    bomBytes.set(jsonBytes, 3);
    const { file: bomFile } = makeFile(bomBytes);
    const read = await readBoundedUtf8File(bomFile, 4096);
    expect('text' in read).toBe(true);
    if (!('text' in read)) return;
    expect(read.text.startsWith('\uFEFF')).toBe(true);
    expect(parseIntentTestJson(read.text)).toEqual({ error: 'Intent test JSON must not start with a UTF-8 BOM.' });
    const legacyRead = await readBoundedUtf8File(bomFile, 4096, 'strip-bom');
    expect(legacyRead).toEqual({ text: new TextDecoder().decode(jsonBytes) });
    if ('text' in legacyRead) expect(parsePatternJson(legacyRead.text)).toHaveProperty('pattern');
  });

  it('reads valid UTF-8 text within limit and handles arrayBuffer() read failures', async () => {
    const text = '{"hello":"crochet \u2713"}';
    const { file } = makeFile(new TextEncoder().encode(text));
    expect(await readBoundedUtf8File(file, 1024)).toEqual({ text });

    const failingFile: BoundedFileInput = {
      name: 'broken.json',
      size: 16,
      arrayBuffer: () => Promise.reject(new Error('disk error')),
    };
    expect(await readBoundedUtf8File(failingFile, 1024)).toEqual({
      error: 'Could not read the selected file.',
    });
  });
});

describe('ImportGuard async race, cancellation, and draftEpoch invalidation', () => {
  it('invalidates delayed File A when File B begins, on cancel, and across draftEpoch bumps', async () => {
    const guard = new ImportGuard();
    const otherGuard = createImportGuard();
    expect(otherGuard).toBeInstanceOf(ImportGuard);

    let state = createInitialState();
    const tokenA = guard.begin('intent', state.draftEpoch);
    expect(guard.isCurrent('intent', tokenA, state.draftEpoch)).toBe(true);

    // Delayed File A is superseded by File B on the same channel.
    const tokenB = guard.begin('intent', state.draftEpoch);
    expect(guard.isCurrent('intent', tokenA, state.draftEpoch)).toBe(false);
    expect(guard.isCurrent('intent', tokenB, state.draftEpoch)).toBe(true);

    // All import controls share the draft, so superseding a read also works across channels.
    const witnessToken = guard.begin('witness', state.draftEpoch);
    expect(guard.isCurrent('intent', tokenB, state.draftEpoch)).toBe(false);
    guard.cancel('intent');
    expect(guard.isCurrent('intent', tokenB, state.draftEpoch)).toBe(false);
    expect(guard.isCurrent('witness', witnessToken, state.draftEpoch)).toBe(true);
    guard.cancel('witness');
    expect(guard.isCurrent('witness', witnessToken, state.draftEpoch)).toBe(false);

    // Draft mutations bump draftEpoch and invalidate in-flight reads.
    const beforeEdit = state.draftEpoch;
    const tokenEdit = guard.begin('intent', beforeEdit);
    state = setRowField(state, 0, 'text', '2sc inc 2sc inc 2sc');
    expect(state.draftEpoch).toBeGreaterThan(beforeEdit);
    expect(guard.isCurrent('intent', tokenEdit, state.draftEpoch)).toBe(false);

    const transitions: Array<() => typeof state> = [
      () => setFoundationField(state, 'marker', '4'),
      () => setExpectedIncreasesState(state, 0, '2, 7'),
      () => loadMismatchDemoState(state),
      () => undoState(state),
      () => redoState(state),
      () => loadExampleState(state, 'eight-stitch-rtl'),
    ];
    for (const step of transitions) {
      const prevEpoch = state.draftEpoch;
      const t = guard.begin('json', prevEpoch);
      state = step();
      expect(state.draftEpoch).toBeGreaterThan(prevEpoch);
      expect(guard.isCurrent('json', t, state.draftEpoch)).toBe(false);
    }
  });
});

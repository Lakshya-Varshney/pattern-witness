export type ImportChannel = 'intent' | 'witness' | 'json';

export interface BoundedFileInput {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type BoundedUtf8ReadResult = { text: string } | { error: string };

function formatByteLimit(maxBytes: number): string {
  return maxBytes % 1024 === 0 ? `${maxBytes / 1024} KiB` : `${maxBytes} bytes`;
}

/**
 * Reads an untrusted browser File within a strict byte ceiling and decodes it as fatal UTF-8.
 * Intent Test imports preserve a leading BOM for validation. Legacy JSON uploads strip it.
 */
export async function readBoundedUtf8File(
  file: BoundedFileInput,
  maxBytes: number,
  bom: 'preserve-bom' | 'strip-bom' = 'preserve-bom',
): Promise<BoundedUtf8ReadResult> {
  if (!Number.isFinite(file.size) || file.size < 0 || file.size > maxBytes) {
    return { error: `Selected file exceeds the ${formatByteLimit(maxBytes)} import limit.` };
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return { error: 'Could not read the selected file.' };
  }

  if (buffer.byteLength > maxBytes) {
    return { error: `Selected file exceeds the ${formatByteLimit(maxBytes)} import limit.` };
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: bom === 'preserve-bom' }).decode(buffer);
    return { text };
  } catch {
    return { error: 'Selected file is not valid UTF-8 text.' };
  }
}

interface GuardEntry {
  channel: ImportChannel;
  token: number;
  draftEpoch: number;
}

/**
 * All file controls share the draft, so only the latest initiated read can apply.
 */
export class ImportGuard {
  private nextToken = 1;
  private active: GuardEntry | undefined;

  begin(channel: ImportChannel, draftEpoch = 0): number {
    const token = this.nextToken++;
    this.active = { channel, token, draftEpoch };
    return token;
  }

  isCurrent(channel: ImportChannel, token: number, draftEpoch = 0): boolean {
    return this.active?.channel === channel && this.active.token === token && this.active.draftEpoch === draftEpoch;
  }

  cancel(channel: ImportChannel): void {
    if (this.active?.channel === channel) this.active = undefined;
  }
}

export function createImportGuard(): ImportGuard {
  return new ImportGuard();
}

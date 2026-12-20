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
 * Preserves any leading UTF-8 BOM (`ignoreBOM: true`) so downstream JSON checks reject BOM-prefixed JSON.
 */
export async function readBoundedUtf8File(
  file: BoundedFileInput,
  maxBytes: number,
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
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer);
    return { text };
  } catch {
    return { error: 'Selected file is not valid UTF-8 text.' };
  }
}

interface GuardEntry {
  token: number;
  draftEpoch: number;
}

/**
 * Guards async file imports per channel against stale completion, cancellation, and draft edits.
 */
export class ImportGuard {
  private nextToken = 1;
  private readonly active = new Map<ImportChannel, GuardEntry>();

  begin(channel: ImportChannel, draftEpoch = 0): number {
    const token = this.nextToken++;
    this.active.set(channel, { token, draftEpoch });
    return token;
  }

  isCurrent(channel: ImportChannel, token: number, draftEpoch = 0): boolean {
    const entry = this.active.get(channel);
    return entry !== undefined && entry.token === token && entry.draftEpoch === draftEpoch;
  }

  cancel(channel: ImportChannel): void {
    this.active.delete(channel);
  }
}

export function createImportGuard(): ImportGuard {
  return new ImportGuard();
}

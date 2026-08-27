export interface DocumentVersionState {
  version: number;
  lastHash: string | null;
}

export interface DocumentVersionResult extends DocumentVersionState {
  lastHash: string;
  changed: boolean;
}

export function stableHash(content: string): string {
  let hash = 0xcbf29ce484222325n;
  const bytes = new TextEncoder().encode(content);
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

export function advanceDocumentVersion(
  state: DocumentVersionState,
  content: string
): DocumentVersionResult {
  const lastHash = stableHash(content);
  const changed = state.lastHash !== lastHash;
  return {
    version: state.version === 0 ? 1 : changed ? state.version + 1 : state.version,
    lastHash,
    changed
  };
}

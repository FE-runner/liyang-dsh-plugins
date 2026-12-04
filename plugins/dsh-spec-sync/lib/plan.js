/** Diff planning between remote files and knowledge-base documents. Pure. */

/**
 * Classify remote files against the documents already in the knowledge base.
 *
 * `remote` entries are `{ path, hash }` where hash is the sha256 of the raw bytes.
 * `server` entries are `{ external_id, content_hash }`, already trimmed to the
 * project's sync scope by the caller. `remoteOnly` therefore means "a document
 * inside the scope whose file no longer exists upstream".
 */
export function planSync({ remote, server }) {
  const docs = new Map();
  for (const doc of server ?? []) {
    if (doc?.external_id) docs.set(doc.external_id, doc.content_hash);
  }

  const seen = new Set();
  const add = [];
  const update = [];
  const unchanged = [];

  for (const file of remote ?? []) {
    seen.add(file.path);
    if (!docs.has(file.path)) {
      add.push({ path: file.path, hash: file.hash });
      continue;
    }
    if (docs.get(file.path) === file.hash) unchanged.push({ path: file.path, hash: file.hash });
    else update.push({ path: file.path, hash: file.hash, previousHash: docs.get(file.path) });
  }

  const remoteOnly = [];
  for (const [externalId, contentHash] of docs) {
    if (!seen.has(externalId)) remoteOnly.push({ externalId, contentHash });
  }
  remoteOnly.sort((left, right) => left.externalId.localeCompare(right.externalId));

  return { add, update, unchanged, remoteOnly };
}

/** Total files scanned upstream; the invariant is add + update + unchanged === total. */
export function scannedTotal(plan) {
  return (plan?.add?.length ?? 0) + (plan?.update?.length ?? 0) + (plan?.unchanged?.length ?? 0);
}

/** True when a run has nothing to write. */
export function isNoop(plan) {
  return (plan?.add?.length ?? 0) === 0 && (plan?.update?.length ?? 0) === 0;
}
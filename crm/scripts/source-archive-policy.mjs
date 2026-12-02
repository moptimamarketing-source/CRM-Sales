// Pure helpers shared by scripts/build-source-archive.mjs and the
// /kod-sumber route. No I/O here, so tests can import it directly.
//
// Why this exists: PTMO CRM is AGPL-3.0-only (see LICENSE and NOTICE).
// Section 13 requires that every user of the running app can get the
// complete source of the version they are using. The build packs the
// committed tree into public/source-archive/, and /kod-sumber serves it.

/** Directory (relative to the project root) that holds the archive. */
export const ARCHIVE_DIR = "public/source-archive";
/** Archive file name inside ARCHIVE_DIR. */
export const ARCHIVE_FILE = "source.tar.gz";
/** Metadata file name inside ARCHIVE_DIR. */
export const META_FILE = "source.json";

// Committed paths that must never be published. The archive only holds
// git-tracked files, so these should never match; if one does, a secret
// or data file was committed and the build stops instead of leaking it.
const FORBIDDEN_PATTERNS = [
  /(^|\/)\.env(\.[^/]*)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(sqlite3?|db|dump)$/i,
  /(^|\/)service-account[^/]*\.json$/i,
];

// Example env files carry variable names only and are meant to be shared.
const ALLOWED_EXAMPLES = /(^|\/)\.env(\.local)?\.example$/i;

/**
 * Return the paths that must not be published.
 * @param {readonly string[]} paths git-tracked paths
 * @returns {string[]}
 */
export function forbiddenPaths(paths) {
  return paths.filter(
    (p) => !ALLOWED_EXAMPLES.test(p) && FORBIDDEN_PATTERNS.some((re) => re.test(p)),
  );
}

/**
 * Folder name every file sits under inside the archive.
 * @param {string} commit full commit sha
 */
export function archivePrefix(commit) {
  return `ptmo-crm-${commit.slice(0, 12)}/`;
}

/**
 * File name offered to the browser when downloading.
 * @param {string} commit full commit sha
 */
export function archiveFileName(commit) {
  return `ptmo-crm-${commit.slice(0, 12)}.tar.gz`;
}

/**
 * @typedef {{ commit: string, committedAt: string, generatedAt: string, dirty: boolean }} SourceMeta
 */

/**
 * Parse source.json. Returns null for anything malformed, so callers can
 * treat "missing" and "broken" the same way.
 * @param {string} text
 * @returns {SourceMeta | null}
 */
export function parseMeta(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    !value ||
    typeof value !== "object" ||
    typeof value.commit !== "string" ||
    !/^[0-9a-f]{40}$/.test(value.commit) ||
    typeof value.committedAt !== "string" ||
    typeof value.generatedAt !== "string" ||
    typeof value.dirty !== "boolean"
  ) {
    return null;
  }
  return {
    commit: value.commit,
    committedAt: value.committedAt,
    generatedAt: value.generatedAt,
    dirty: value.dirty,
  };
}

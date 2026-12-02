// GET /kod-sumber — download the complete source of this running version.
//
// PTMO CRM is AGPL-3.0-only (LICENSE, NOTICE). Section 13 requires that
// every user who interacts with it over the network can get the
// corresponding source, so this route is public: no session needed, and
// middleware.ts does not list it as protected.
//
// The archive is produced at build time by scripts/build-source-archive.mjs
// from the committed git tree. It never contains .env files or databases.

import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import {
  ARCHIVE_DIR,
  ARCHIVE_FILE,
  META_FILE,
  archiveFileName,
  parseMeta,
} from "../../../scripts/source-archive-policy.mjs";

const UNAVAILABLE_MESSAGE =
  "The source archive for this version is not available on this server. " +
  "Ask the PTMO CRM administrator for the source code of this version; " +
  "you are entitled to it under the GNU AGPL v3.\n";

export async function GET(): Promise<Response> {
  // The ignore comment stops Turbopack from tracing the whole project into
  // the standalone build because of this runtime path; public/ is copied
  // into the image separately (Dockerfile), so nothing needs tracing.
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), ARCHIVE_DIR);
  const archivePath = path.join(/*turbopackIgnore: true*/ dir, ARCHIVE_FILE);
  const metaPath = path.join(/*turbopackIgnore: true*/ dir, META_FILE);

  const meta = await readFile(/*turbopackIgnore: true*/ metaPath, "utf8")
    .then(parseMeta)
    .catch(() => null);
  const size = await stat(/*turbopackIgnore: true*/ archivePath)
    .then((s) => s.size)
    .catch(() => null);

  if (!meta || size === null) {
    return new Response(UNAVAILABLE_MESSAGE, {
      status: 503,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const body = Readable.toWeb(
    createReadStream(/*turbopackIgnore: true*/ archivePath),
  ) as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/gzip",
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="${archiveFileName(meta.commit)}"`,
      "X-Source-Commit": meta.commit,
      "Cache-Control": "no-store",
    },
  });
}

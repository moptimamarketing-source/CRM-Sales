#!/usr/bin/env node
// Packs the checked-out git commit into public/source-archive/ so that
// /kod-sumber can offer the complete source of the running version
// (AGPL-3.0 section 13; see LICENSE and NOTICE).
//
// Runs as `prebuild`, so every `npm run build` refreshes the archive.
// Docker builds have no .git (it is in .dockerignore): there the script
// accepts an archive generated on the host beforehand with
// `npm run source:archive`, and stops the build if none exists.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  ARCHIVE_DIR,
  ARCHIVE_FILE,
  META_FILE,
  archivePrefix,
  forbiddenPaths,
  parseMeta,
} from "./source-archive-policy.mjs";

const root = process.cwd();
const outDir = path.join(root, ARCHIVE_DIR);
const archivePath = path.join(outDir, ARCHIVE_FILE);
const metaPath = path.join(outDir, META_FILE);

function git(args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function insideGitCheckout() {
  try {
    return git(["rev-parse", "--is-inside-work-tree"]) === "true";
  } catch {
    return false;
  }
}

if (!insideGitCheckout()) {
  const meta =
    existsSync(metaPath) && existsSync(archivePath)
      ? parseMeta(readFileSync(metaPath, "utf8"))
      : null;
  if (!meta) {
    console.error(
      "[source-archive] No git checkout here and no pre-built archive in " +
        `${ARCHIVE_DIR}/. Run \`npm run source:archive\` on the host before ` +
        "building. Without it users could not download the running source " +
        "at /kod-sumber, which the AGPL licence requires.",
    );
    process.exit(1);
  }
  console.log(
    `[source-archive] No git checkout here; using the pre-built archive for ${meta.commit.slice(0, 12)}.`,
  );
  process.exit(0);
}

const commit = git(["rev-parse", "HEAD"]);
const committedAt = git(["show", "-s", "--format=%cI", "HEAD"]);
const dirty = git(["status", "--porcelain"]).length > 0;
const tracked = git(["ls-tree", "-r", "--name-only", "HEAD"]).split("\n").filter(Boolean);

const blocked = forbiddenPaths(tracked);
if (blocked.length > 0) {
  console.error(
    "[source-archive] Refusing to publish the source: these committed files " +
      "look like secrets or data. Remove them from git first.\n  " +
      blocked.join("\n  "),
  );
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
execFileSync(
  "git",
  ["archive", "--format=tar.gz", `--prefix=${archivePrefix(commit)}`, "-o", archivePath, "HEAD"],
  { cwd: root, stdio: "inherit" },
);
writeFileSync(
  metaPath,
  JSON.stringify({ commit, committedAt, generatedAt: new Date().toISOString(), dirty }, null, 2) + "\n",
);

const megabytes = (statSync(archivePath).size / 1024 / 1024).toFixed(1);
console.log(
  `[source-archive] Packed ${commit.slice(0, 12)} (${megabytes} MB, ${tracked.length} files) into ${ARCHIVE_DIR}/${ARCHIVE_FILE}.`,
);
if (dirty) {
  console.warn(
    "[source-archive] The working tree has uncommitted changes. The archive " +
      "holds the last commit only; commit before deploying so the published " +
      "source matches what runs.",
  );
}

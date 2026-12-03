import { describe, expect, it } from "vitest";

import {
  archiveFileName,
  archivePrefix,
  forbiddenPaths,
  parseMeta,
} from "../../../scripts/source-archive-policy.mjs";

const SHA = "049352c7a1b2c3d4e5f60718293a4b5c6d7e8f90";

describe("forbiddenPaths — nothing secret leaves in the source archive", () => {
  it("blocks env files at any depth", () => {
    expect(
      forbiddenPaths([".env", ".env.local", ".env.production", "apps/x/.env.staging"]),
    ).toEqual([".env", ".env.local", ".env.production", "apps/x/.env.staging"]);
  });

  it("keeps the shared example env files", () => {
    expect(forbiddenPaths([".env.example", ".env.local.example", "docs/.env.example"])).toEqual([]);
  });

  it("blocks keys, certificates and database dumps", () => {
    const bad = ["certs/server.pem", "secrets/app.key", "id_ed25519", "data/local.sqlite", "backup.dump", "gcp/service-account-prod.json"];
    expect(forbiddenPaths(bad)).toEqual(bad);
  });

  it("lets ordinary source files through", () => {
    expect(
      forbiddenPaths(["src/app/page.tsx", "supabase/migrations/001_initial_schema.sql", "keyboard.ts", "README.md"]),
    ).toEqual([]);
  });
});

describe("archive naming", () => {
  it("uses the short commit in both the folder and the download name", () => {
    expect(archivePrefix(SHA)).toBe("ptmo-crm-049352c7a1b2/");
    expect(archiveFileName(SHA)).toBe("ptmo-crm-049352c7a1b2.tar.gz");
  });
});

describe("parseMeta", () => {
  const valid = { commit: SHA, committedAt: "2026-09-16T17:05:00Z", generatedAt: "2026-11-16T09:00:00Z", dirty: false };

  it("accepts well-formed metadata", () => {
    expect(parseMeta(JSON.stringify(valid))).toEqual(valid);
  });

  it("returns null for broken JSON or missing fields", () => {
    expect(parseMeta("{not json")).toBeNull();
    expect(parseMeta(JSON.stringify({ ...valid, commit: "abc" }))).toBeNull();
    expect(parseMeta(JSON.stringify({ ...valid, dirty: "no" }))).toBeNull();
    expect(parseMeta("null")).toBeNull();
  });
});

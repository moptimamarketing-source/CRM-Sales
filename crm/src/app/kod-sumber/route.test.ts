import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

const SHA = "049352c7a1b2c3d4e5f60718293a4b5c6d7e8f90";

describe("GET /kod-sumber", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "kod-sumber-"));
    vi.spyOn(process, "cwd").mockReturnValue(root);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it("answers 503 with an explanation when no archive was built", async () => {
    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.text()).toMatch(/GNU AGPL v3/);
  });

  it("answers 503 when the metadata is broken, rather than serving an unknown archive", async () => {
    const dir = path.join(root, "public", "source-archive");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "source.tar.gz"), "x");
    writeFileSync(path.join(dir, "source.json"), "{broken");
    expect((await GET()).status).toBe(503);
  });

  it("streams the archive as a named download tagged with its commit", async () => {
    const dir = path.join(root, "public", "source-archive");
    mkdirSync(dir, { recursive: true });
    const bytes = Buffer.from("pretend tarball");
    writeFileSync(path.join(dir, "source.tar.gz"), bytes);
    writeFileSync(
      path.join(dir, "source.json"),
      JSON.stringify({ commit: SHA, committedAt: "2026-09-16T17:05:00Z", generatedAt: "2026-11-16T09:00:00Z", dirty: false }),
    );

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/gzip");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="ptmo-crm-049352c7a1b2.tar.gz"');
    expect(res.headers.get("X-Source-Commit")).toBe(SHA);
    expect(res.headers.get("Content-Length")).toBe(String(bytes.length));
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes);
  });
});

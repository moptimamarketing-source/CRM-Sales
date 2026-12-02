import { describe, expect, it } from "vitest";
import {
  expandBranchTokens,
  findForeignBranchMentions,
  hasBranchToken,
} from "./branch-token";

const BRANCHES = ["Cawangan B", "Cawangan E", "Cawangan C", "Cawangan D", "PJ"];

describe("hasBranchToken", () => {
  it("finds the Malay token", () => {
    expect(hasBranchToken("Sila datang ke {{cawangan}}")).toBe(true);
  });

  it("finds the English alias", () => {
    expect(hasBranchToken("Please visit {{branch}}")).toBe(true);
  });

  it("tolerates padding and case", () => {
    expect(hasBranchToken("ke {{ Cawangan }} sebelum 6")).toBe(true);
  });

  it("is false for plain text", () => {
    expect(hasBranchToken("Sila datang ke Cawangan E")).toBe(false);
  });

  it("is false for nullish input", () => {
    expect(hasBranchToken(null)).toBe(false);
    expect(hasBranchToken(undefined)).toBe(false);
    expect(hasBranchToken("")).toBe(false);
  });

  // The /g regex carries `lastIndex` between calls. Without a reset this
  // alternates true/false on identical input, which would make a
  // snippet's warning appear only every other time the picker opened.
  it("returns the same answer when called repeatedly", () => {
    const text = "ke {{cawangan}} ya";
    expect(hasBranchToken(text)).toBe(true);
    expect(hasBranchToken(text)).toBe(true);
    expect(hasBranchToken(text)).toBe(true);
  });
});

describe("expandBranchTokens", () => {
  it("replaces the token with the branch name", () => {
    expect(
      expandBranchTokens("Sila datang ke {{cawangan}} sebelum 6 petang.", "Cawangan E"),
    ).toBe("Sila datang ke Cawangan E sebelum 6 petang.");
  });

  it("replaces every occurrence, mixed spellings and cases", () => {
    expect(
      expandBranchTokens(
        "{{cawangan}} buka pukul 9. Alamat {{ BRANCH }} ada di bawah. — {{Cawangan}}",
        "Cawangan B",
      ),
    ).toBe(
      "Cawangan B buka pukul 9. Alamat Cawangan B ada di bawah. — Cawangan B",
    );
  });

  it("leaves text without tokens untouched", () => {
    expect(expandBranchTokens("Terima kasih!", "Cawangan C")).toBe("Terima kasih!");
  });

  // A blank branch would turn "ke {{cawangan}} sebelum 6" into
  // "ke  sebelum 6" and send it to a parent. Refusing loudly is the
  // whole point — the caller is supposed to have blocked the snippet.
  it("throws rather than expanding to nothing", () => {
    expect(() => expandBranchTokens("ke {{cawangan}}", "")).toThrow();
    expect(() => expandBranchTokens("ke {{cawangan}}", "   ")).toThrow();
  });
});

describe("findForeignBranchMentions", () => {
  it("flags another branch named in the text", () => {
    expect(
      findForeignBranchMentions(
        "Sila datang ke cawangan Cawangan B sebelum 6 petang.",
        "Cawangan E",
        BRANCHES,
      ),
    ).toEqual(["Cawangan B"]);
  });

  it("does not flag the thread's own branch", () => {
    expect(
      findForeignBranchMentions(
        "Sila datang ke cawangan Cawangan E sebelum 6 petang.",
        "Cawangan E",
        BRANCHES,
      ),
    ).toEqual([]);
  });

  it("matches case-insensitively", () => {
    expect(
      findForeignBranchMentions("jumpa di CAWANGAN C ya", "Cawangan E", BRANCHES),
    ).toEqual(["Cawangan C"]);
  });

  it("reports several foreign branches once each", () => {
    expect(
      findForeignBranchMentions(
        "Kelas ganti di Cawangan C atau Cawangan B. Cawangan C penuh.",
        "Cawangan E",
        BRANCHES,
      ),
    ).toEqual(["Cawangan B", "Cawangan C"]);
  });

  it("flags nothing in a tokenised snippet", () => {
    expect(
      findForeignBranchMentions(
        "Sila datang ke {{cawangan}} sebelum 6 petang.",
        "Cawangan E",
        BRANCHES,
      ),
    ).toEqual([]);
  });

  // "Cawangan E" must not match inside "Cawangan Ean", or a snippet would be
  // flagged for a word that merely starts the same way.
  it("does not match a label glued inside a longer word", () => {
    expect(
      findForeignBranchMentions("Kawasan Cawangan Ean itu jauh", "Cawangan C", [
        "Cawangan E",
      ]),
    ).toEqual([]);
  });

  it("does not match a label glued to a digit", () => {
    expect(
      findForeignBranchMentions("Kelas di Cawangan E2 penuh", "Cawangan C", ["Cawangan E"]),
    ).toEqual([]);
  });

  it("matches a label next to punctuation", () => {
    expect(
      findForeignBranchMentions("Cawangan: Cawangan C, pukul 9.", "Cawangan E", BRANCHES),
    ).toEqual(["Cawangan C"]);
  });

  // Two-letter labels collide with ordinary words; a warning that cries
  // wolf gets dismissed, taking the real ones with it.
  it("ignores labels shorter than three characters", () => {
    expect(
      findForeignBranchMentions("Jumpa di PJ nanti", "Cawangan E", BRANCHES),
    ).toEqual([]);
  });

  // Current branch "Cawangan E 2": a search for "Cawangan E" would match the
  // thread's own name and read as a bug to the agent.
  it("skips a label that is a substring of the current branch", () => {
    expect(
      findForeignBranchMentions("Sila ke Cawangan E 2 esok", "Cawangan E 2", [
        "Cawangan E",
        "Cawangan E 2",
      ]),
    ).toEqual([]);
  });

  it("still flags a longer label containing the current one", () => {
    expect(
      findForeignBranchMentions("Sila ke Cawangan E 2 esok", "Cawangan E", [
        "Cawangan E",
        "Cawangan E 2",
      ]),
    ).toEqual(["Cawangan E 2"]);
  });

  it("flags everything when the thread has no branch", () => {
    expect(
      findForeignBranchMentions("Sila ke Cawangan C", null, BRANCHES),
    ).toEqual(["Cawangan C"]);
  });

  it("is empty for nullish text", () => {
    expect(findForeignBranchMentions(null, "Cawangan E", BRANCHES)).toEqual([]);
    expect(findForeignBranchMentions("", "Cawangan E", BRANCHES)).toEqual([]);
  });

  it("treats a label with regex metacharacters literally", () => {
    expect(
      findForeignBranchMentions("Jumpa di C++ Centre ok", "Cawangan E", ["C++ Centre"]),
    ).toEqual(["C++ Centre"]);
  });
});

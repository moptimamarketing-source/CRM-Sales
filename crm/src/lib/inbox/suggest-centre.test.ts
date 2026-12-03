import { describe, it, expect } from "vitest";
import { suggestCentreId } from "@/components/inbox/open-case-dialog";
import type { Centre, Contact, Tag } from "@/types";

const centres = [
  { id: "c-ampang", name: "Cawangan A" },
  { id: "c-cawangane", name: "Cawangan E" },
  { id: "c-cawangane-2", name: "Cawangan E 2" },
] as Pick<Centre, "id" | "name">[];

function contactWith(...names: string[]): Pick<Contact, "tags"> {
  return { tags: names.map((name, i) => ({ id: `t${i}`, name }) as Tag) };
}

describe("suggestCentreId", () => {
  it("matches a tag to the centre with the same name", () => {
    expect(suggestCentreId(contactWith("Cawangan A"), centres)).toBe("c-ampang");
  });

  it("ignores case and surrounding space on both sides", () => {
    expect(suggestCentreId(contactWith("  cawangan a "), centres)).toBe("c-ampang");
  });

  it("returns null when no tag names a centre", () => {
    // The caller leaves the field empty rather than guessing. A case
    // with no centre is better than a case filed against the wrong one.
    expect(suggestCentreId(contactWith("VIP", "Follow-up"), centres)).toBeNull();
  });

  it("returns null for a contact with no tags at all", () => {
    expect(suggestCentreId(contactWith(), centres)).toBeNull();
    expect(suggestCentreId({ tags: undefined }, centres)).toBeNull();
    expect(suggestCentreId(null, centres)).toBeNull();
  });

  it("returns null when there are no centres to match against", () => {
    expect(suggestCentreId(contactWith("Cawangan A"), [])).toBeNull();
  });

  it("does not let 'Cawangan E' claim 'Cawangan E 2'", () => {
    // Whole-name equality, not prefix. A contact tagged for one branch
    // must not pre-select its neighbour — branch-token.ts carries the
    // same rule for the same pair of real centre names.
    expect(suggestCentreId(contactWith("Cawangan E"), centres)).toBe("c-cawangane");
    expect(suggestCentreId(contactWith("Cawangan E 2"), centres)).toBe("c-cawangane-2");
  });

  it("picks by centre order when a contact carries two centre tags", () => {
    // Ambiguous input, so the answer is arbitrary — but it must be
    // STABLE, or the same contact would pre-select a different branch on
    // each render. Centre order decides, and centres load sorted by name.
    const both = contactWith("Cawangan E", "Cawangan A");
    expect(suggestCentreId(both, centres)).toBe("c-ampang");
    expect(suggestCentreId(both, centres)).toBe("c-ampang");
  });
});

import { describe, expect, it } from "vitest";

import {
  ContactFormError,
  IMPORT_LIMIT,
  parseContactFields,
  parseTags,
  planContactImport,
  readContactId,
  readImportPayload,
  type ImportMapping,
} from "./contact-writes";

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

const VALID = { firstName: "Aminah", lastName: "Contoh", email: "Aminah@Example.test", phone: "+60 12-000 0101", company: "Tadika", tags: "trial, ibu-bapa" };

describe("parseContactFields — CRM rules on the OpenKuasa form", () => {
  it("joins first and last name into CRM's single name and lower-cases email", () => {
    expect(parseContactFields(form(VALID))).toEqual({
      name: "Aminah Contoh",
      email: "aminah@example.test",
      phone: "+60 12-000 0101",
      company: "Tadika",
      tags: ["trial", "ibu-bapa"],
      leadStatus: "lead",
      leadScore: 0,
      country: null,
    });
  });

  it("requires a first name and a phone number", () => {
    expect(() => parseContactFields(form({ ...VALID, firstName: "" }))).toThrow("Enter a first name.");
    expect(() => parseContactFields(form({ ...VALID, phone: "" }))).toThrow("Enter a phone number.");
    expect(() => parseContactFields(form({ ...VALID, phone: "12" }))).toThrow("Enter a full phone number.");
  });

  it("accepts a blank email but rejects a malformed one", () => {
    expect(parseContactFields(form({ ...VALID, email: "" })).email).toBeNull();
    expect(() => parseContactFields(form({ ...VALID, email: "not-an-email" }))).toThrow("Enter a valid email.");
  });

  it("reads status, lead score and country with OpenKuasa's rules (migration 052)", () => {
    const fields = parseContactFields(form({ ...VALID, country: "sg", status: "Customers", leadScore: "140" }));
    expect(fields).toMatchObject({ country: "SG", leadStatus: "customer", leadScore: 100 });
    expect(parseContactFields(form(VALID))).toMatchObject({ country: null, leadStatus: "lead", leadScore: 0 });
    expect(() => parseContactFields(form({ ...VALID, country: "Malaysia" }))).toThrow("two-letter country code");
  });

  it("keeps a one-word name and a blank company as null", () => {
    const fields = parseContactFields(form({ ...VALID, lastName: "", company: "" }));
    expect(fields.name).toBe("Aminah");
    expect(fields.company).toBeNull();
  });
});

describe("parseTags (copied from OpenKuasa)", () => {
  it("drops blanks and case-insensitive repeats, keeping the first spelling", () => {
    expect(parseTags("Trial, trial ,  ,VIP  client")).toEqual(["Trial", "VIP client"]);
  });

  it("limits count and length", () => {
    expect(() => parseTags(Array.from({ length: 11 }, (_, i) => `t${i}`).join(","))).toThrow("at most 10");
    expect(() => parseTags("x".repeat(31))).toThrow("30 characters");
  });
});

describe("readContactId", () => {
  it("accepts a uuid and refuses anything else", () => {
    const id = "0b9a8f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    expect(readContactId(form({ contactId: id }))).toBe(id);
    expect(() => readContactId(form({ contactId: "1 or 1=1" }))).toThrow(ContactFormError);
  });
});

const MAPPING: ImportMapping = { firstName: 0, lastName: 1, email: 2, phone: 3, company: null, country: null, status: null, leadScore: null, tags: 4 };

describe("readImportPayload", () => {
  it("reads table and mapping and drops unknown or invalid mapping values", () => {
    const payload = JSON.stringify({ table: [["a"], ["b"]], mapping: { ...MAPPING, phone: -1, extra: 3 } });
    const { table, mapping } = readImportPayload(form({ payload }));
    expect(table).toEqual([["a"], ["b"]]);
    expect(mapping.phone).toBeNull();
    expect("extra" in mapping).toBe(false);
  });

  it("refuses broken JSON or a table that is not text", () => {
    expect(() => readImportPayload(form({ payload: "{" }))).toThrow(ContactFormError);
    expect(() => readImportPayload(form({ payload: JSON.stringify({ table: [[1]], mapping: MAPPING }) }))).toThrow(ContactFormError);
  });
});

describe("planContactImport", () => {
  const header = ["First", "Last", "Email", "Phone", "Tags"];

  it("needs the first-name and phone columns (CRM's required fields)", () => {
    expect(() => planContactImport([header], { ...MAPPING, phone: null })).toThrow("first name and phone");
  });

  it("keeps valid rows, skips bad ones with their line, and de-duplicates by phone", () => {
    const plan = planContactImport(
      [
        header,
        ["Aina", "Razak", "aina@example.test", "+60120000301", "trial"],
        ["", "NoName", "x@example.test", "+60120000302", ""],
        ["Ben", "", "", "60120000301", ""],
        ["", "", "", "", ""],
        ["Chong", "", "bad-email", "+60120000303", ""],
      ],
      MAPPING,
    );
    expect(plan.rows.map((r) => r.name)).toEqual(["Aina Razak"]);
    expect(plan.skipped).toEqual([
      { line: 3, reason: "Enter a first name." },
      { line: 4, reason: "Same phone number as line 2." },
      { line: 6, reason: "Enter a valid email." },
    ]);
  });

  it(`stops at ${IMPORT_LIMIT} rows`, () => {
    const rows = Array.from({ length: IMPORT_LIMIT + 2 }, (_, i) => [`N${i}`, "", "", `+6012${String(i).padStart(7, "0")}`, ""]);
    const plan = planContactImport([header, ...rows], MAPPING);
    expect(plan.rows).toHaveLength(IMPORT_LIMIT);
    expect(plan.skipped).toHaveLength(2);
  });
});

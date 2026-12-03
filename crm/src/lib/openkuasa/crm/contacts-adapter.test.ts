import { describe, expect, it } from "vitest";

import { countryFromPhone, formatDate, mapContactRow, splitName, type CrmContactRow } from "./contacts-adapter";

describe("countryFromPhone", () => {
  it.each([
    ["60120000101", "MY"],
    ["+60 12-000 0101", "MY"],
    ["0123456789", "MY"],
    ["6581234567", "SG"],
    ["62811111111", "ID"],
    ["6738123456", "BN"],
    ["85291234567", "HK"],
    ["447700900123", "GB"],
    ["14155550100", "US"],
  ])("%s -> %s", (phone, country) => {
    expect(countryFromPhone(phone)).toBe(country);
  });

  it("shows the missing-country dash for empty or unknown numbers", () => {
    expect(countryFromPhone("")).toBe("—");
    expect(countryFromPhone(null)).toBe("—");
    expect(countryFromPhone("99912345")).toBe("—");
  });
});

describe("splitName", () => {
  it("splits at the first space and keeps the rest as the last name", () => {
    expect(splitName("Siti Nur Contoh", "+6012")).toEqual({ first: "Siti", last: "Nur Contoh" });
  });

  it("collapses stray spaces", () => {
    expect(splitName("  Aminah   Contoh ", "+6012")).toEqual({ first: "Aminah", last: "Contoh" });
  });

  it("keeps a one-word name as the first name", () => {
    expect(splitName("Hafiz", "+6012")).toEqual({ first: "Hafiz", last: "" });
  });

  it("uses the phone number when the contact has no name", () => {
    expect(splitName(null, "+60120000126")).toEqual({ first: "+60120000126", last: "" });
    expect(splitName("   ", "+60120000126")).toEqual({ first: "+60120000126", last: "" });
  });
});

describe("formatDate", () => {
  it("formats in en-GB, read in UTC, like OpenKuasa", () => {
    expect(formatDate("2026-11-16T23:30:00Z")).toBe("16 Nov 2026");
    expect(formatDate(null)).toBeNull();
  });
});

describe("mapContactRow", () => {
  const row: CrmContactRow = {
    id: "c1",
    name: "Aminah Contoh",
    email: "aminah@example.test",
    company: null,
    phone: "+60120000101",
    phone_normalized: "60120000101",
    user_id: "u1",
    created_at: "2026-11-16T00:00:00Z",
    lead_status: null,
    lead_score: null,
    country: null,
  };

  it("fills the OpenKuasa contact shape from a CRM row", () => {
    const contact = mapContactRow(row, {
      ownerName: "Admin Pilot",
      tags: ["ibu-bapa", "trial"],
      lastInteractionAt: "2026-11-15T08:00:00Z",
    });
    expect(contact).toMatchObject({
      id: "c1",
      first: "Aminah",
      last: "Contoh",
      email: "aminah@example.test",
      company: "Personal",
      phone: "+60120000101",
      country: "MY",
      status: "New Leads",
      score: 0,
      pic: "Admin Pilot",
      lastInteraction: "15 Nov 2026",
      tags: ["ibu-bapa", "trial"],
    });
    // The form shows only a stored country; MY here is derived from the phone.
    expect(contact.form).toMatchObject({ firstName: "Aminah", lastName: "Contoh", country: "", tags: "ibu-bapa, trial" });
  });

  it("shows stored status, score and country (migration 052) over the phone-derived country", () => {
    const contact = mapContactRow({ ...row, lead_status: "customer", lead_score: 91, country: "SG" }, { ownerName: null, tags: [], lastInteractionAt: null });
    expect(contact).toMatchObject({ status: "Customer", score: 91, country: "SG" });
    expect(contact.form).toMatchObject({ status: "customer", leadScore: "91", country: "SG" });
  });

  it("leaves owner and last interaction blank when unknown", () => {
    const contact = mapContactRow(
      { ...row, email: null, phone_normalized: null, phone: "99912345" },
      { ownerName: null, tags: [], lastInteractionAt: null },
    );
    expect(contact.pic).toBeNull();
    expect(contact.lastInteraction).toBeNull();
    expect(contact.email).toBe("");
    expect(contact.country).toBe("—");
    expect(contact.form?.country).toBe("");
  });
});

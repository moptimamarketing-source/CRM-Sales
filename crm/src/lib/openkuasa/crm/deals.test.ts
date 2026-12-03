import { describe, expect, it } from "vitest";

import { canonicalStageName, contactLabel, mapCrmDeal, stageDot, stageProbability, type CrmDealRow } from "./deals";

describe("stage names from CRM", () => {
  it("maps CRM's default names onto OpenKuasa's, keeping others as they are", () => {
    expect(canonicalStageName("New Lead")).toBe("Lead");
    expect(canonicalStageName("Proposal Sent")).toBe("Proposal");
    expect(canonicalStageName("Trial booked")).toBe("Trial booked");
  });

  it("gives CRM's default pipeline OpenKuasa's chances and dots", () => {
    const names = ["New Lead", "Qualified", "Proposal Sent", "Negotiation", "Won"];
    expect(names.map((n, i) => stageProbability(n, i, names.length))).toEqual([10, 30, 50, 70, 100]);
    expect(stageDot(canonicalStageName("New Lead"))).toBe("bg-primary");
    expect(stageDot(canonicalStageName("Proposal Sent"))).toBe("bg-slate-500");
  });

  it("spreads chances evenly for unknown stage names", () => {
    expect(["A", "B", "C", "D"].map((n, i) => stageProbability(n, i, 4))).toEqual([25, 50, 75, 100]);
  });
});

describe("contactLabel (copied from OpenKuasa)", () => {
  it("joins company and name, or falls back", () => {
    expect(contactLabel("Tadika Seri", "Aminah", "Contoh")).toBe("Tadika Seri — Aminah Contoh");
    expect(contactLabel(null, "Hafiz", "")).toBe("Hafiz");
    expect(contactLabel(null, null, null)).toBe("Unnamed contact");
  });
});

describe("mapCrmDeal", () => {
  const row: CrmDealRow = {
    id: "d1",
    title: "Pakej setahun",
    value: "3600.50",
    status: "won",
    pipeline_id: "p1",
    stage_id: "s5",
    contact_id: "c1",
    expected_close_date: "2026-11-30",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-14T03:00:00Z",
    assigned_to: "prof-1",
  };

  it("fills the OpenKuasa deal shape from a CRM deal and its contact", () => {
    const deal = mapCrmDeal(row, { id: "c1", name: "Mei Ling Contoh", company: "Pusat Contoh", phone: "+60120000105" }, "Admin Pilot");
    expect(deal).toMatchObject({
      id: "d1",
      title: "Pakej setahun",
      company: "Pusat Contoh",
      contactName: "Mei Ling Contoh",
      value: 3600.5,
      owner: "Admin Pilot",
      status: "won",
      lastTouch: "14 Nov 2026",
      expectedClose: "2026-11-30",
      wonAt: null,
      lostReason: null,
    });
    expect(deal.tag).toBeUndefined();
    expect(deal.form).toMatchObject({ value: "3600.50", contactLabel: "Pusat Contoh — Mei Ling Contoh" });
  });

  it("falls back when the contact, title, owner or status are missing", () => {
    const deal = mapCrmDeal({ ...row, title: " ", status: "active", value: null, updated_at: null }, null, null);
    expect(deal).toMatchObject({ title: "Untitled deal", company: "Unknown contact", owner: "Unassigned", status: "open", value: 0, lastTouch: "—" });
  });
});

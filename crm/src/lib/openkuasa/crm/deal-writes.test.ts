import { describe, expect, it } from "vitest";

import { ContactFormError } from "./contact-writes";
import { lostReasonProblem, parseCrmDealForm, parseProbability, parseRinggit, parseStageList } from "./deal-writes";

const ID = "11111111-1111-4111-8111-111111111111";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

describe("parseRinggit", () => {
  it("reads ringgit as typed into cents", () => {
    expect(parseRinggit("18000")).toBe(1_800_000);
    expect(parseRinggit("RM 18,000.5")).toBe(1_800_050);
    expect(parseRinggit("")).toBe(0);
  });
  it("refuses other text and values past NUMERIC(12,2)", () => {
    expect(() => parseRinggit("abc")).toThrow(ContactFormError);
    expect(() => parseRinggit("10000000000")).toThrow(/below RM 10,000,000,000/);
  });
});

describe("parseCrmDealForm", () => {
  it("validates and trims the deal form", () => {
    expect(parseCrmDealForm(form({ title: "  Pakej  setahun ", contactId: ID, stageId: ID, value: "3600", tag: "", expectedCloseDate: "" }))).toEqual({
      title: "Pakej setahun",
      contact_id: ID,
      stage_id: ID,
      value_cents: 360_000,
      tag: null,
      expected_close_date: null,
    });
  });
  it("names the field that is wrong", () => {
    expect(() => parseCrmDealForm(form({ title: "", contactId: ID, stageId: ID }))).toThrow(/title/);
    expect(() => parseCrmDealForm(form({ title: "A", contactId: "x", stageId: ID }))).toThrow(/contact/);
    expect(() => parseCrmDealForm(form({ title: "A", contactId: ID, stageId: ID, expectedCloseDate: "2026-02-30" }))).toThrow(/close date/);
  });
});

describe("pipeline parsers", () => {
  it("reads stage lists and win chances", () => {
    expect(parseStageList("Lead, Won")).toEqual(["Lead", "Won"]);
    expect(() => parseStageList("Lead")).toThrow(/at least two/);
    expect(() => parseStageList("Lead, lead")).toThrow(/appears twice/);
    expect(parseProbability("80")).toBe(80);
    expect(() => parseProbability("101")).toThrow(ContactFormError);
  });
  it("asks for a lost reason only when the rule is on", () => {
    expect(lostReasonProblem("", false)).toBeNull();
    expect(lostReasonProblem(" ", true)).toMatch(/requires a reason/);
  });
});

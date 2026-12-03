import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEAD_AUTOMATION,
  leadAutomationFromRow,
  parseSweepResult,
  validateLeadAutomation,
} from "./automation";

describe("validateLeadAutomation", () => {
  it("accepts the defaults", () => {
    expect(validateLeadAutomation(DEFAULT_LEAD_AUTOMATION)).toBeNull();
  });
  it("accepts 0 to switch a rule off", () => {
    expect(validateLeadAutomation({ silent_follow_up_days: 0, silent_cold_days: 2 })).toBeNull();
    expect(validateLeadAutomation({ silent_follow_up_days: 5, silent_cold_days: 0 })).toBeNull();
  });
  it("rejects out-of-range and fractional days", () => {
    expect(validateLeadAutomation({ silent_follow_up_days: -1, silent_cold_days: 14 })).toBe(
      "followUpRange",
    );
    expect(validateLeadAutomation({ silent_follow_up_days: 1.5, silent_cold_days: 14 })).toBe(
      "followUpRange",
    );
    expect(validateLeadAutomation({ silent_follow_up_days: 3, silent_cold_days: 400 })).toBe(
      "coldRange",
    );
  });
  it("needs the cold rule after the follow-up rule", () => {
    expect(validateLeadAutomation({ silent_follow_up_days: 10, silent_cold_days: 10 })).toBe(
      "coldBeforeFollowUp",
    );
  });
});

describe("leadAutomationFromRow", () => {
  it("fills defaults for a missing row or column", () => {
    expect(leadAutomationFromRow(null)).toEqual(DEFAULT_LEAD_AUTOMATION);
    expect(leadAutomationFromRow({ silent_cold_days: 30 })).toEqual({
      ...DEFAULT_LEAD_AUTOMATION,
      silent_cold_days: 30,
    });
    expect(leadAutomationFromRow({ auto_create_leads: false }).auto_create_leads).toBe(false);
  });
});

describe("parseSweepResult", () => {
  it("reads counts and treats anything else as 0", () => {
    expect(
      parseSweepResult({ follow_ups_notified: 2, silent_follow_ups_created: 1, leads_moved_cold: "x" }),
    ).toEqual({ follow_ups_notified: 2, silent_follow_ups_created: 1, leads_moved_cold: 0 });
    expect(parseSweepResult(null)).toEqual({
      follow_ups_notified: 0,
      silent_follow_ups_created: 0,
      leads_moved_cold: 0,
    });
  });
});

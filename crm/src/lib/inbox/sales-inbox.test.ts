import { describe, expect, it } from "vitest";
import {
  STAGE_ALL,
  STAGE_NONE,
  activeMentionQuery,
  closeReasonKey,
  closeReasonValue,
  findMentionedUserIds,
  isAiHandedOff,
  isAiHandling,
  leadByContact,
  matchesStageFilter,
  mentionSuggestions,
  statusUpdate,
} from "./sales-inbox";

const stages = [
  { id: "s1", name: "Lead baru", color: "#000", position: 0 },
  { id: "s2", name: "Dah berbual", color: "#111", position: 1 },
];

describe("leadByContact", () => {
  it("maps each contact to its newest lead", () => {
    const m = leadByContact(
      [
        { id: "d-old", contact_id: "c1", stage_id: "s1", created_at: "2026-01-01" },
        { id: "d-new", contact_id: "c1", stage_id: "s2", created_at: "2026-02-01" },
        { id: "d2", contact_id: "c2", stage_id: "s1", created_at: "2026-01-05" },
      ],
      stages,
    );
    expect(m.get("c1")).toEqual({ dealId: "d-new", stage: stages[1] });
    expect(m.get("c2")?.stage.id).toBe("s1");
  });

  it("skips deals with no contact or an unknown stage", () => {
    const m = leadByContact(
      [
        { id: "a", contact_id: null, stage_id: "s1", created_at: "2026-01-01" },
        { id: "b", contact_id: "c3", stage_id: "gone", created_at: "2026-01-01" },
      ],
      stages,
    );
    expect(m.size).toBe(0);
  });
});

describe("matchesStageFilter", () => {
  const leads = leadByContact(
    [{ id: "d", contact_id: "c1", stage_id: "s2", created_at: "2026-01-01" }],
    stages,
  );
  it("all matches everything", () => {
    expect(matchesStageFilter("c1", STAGE_ALL, leads)).toBe(true);
    expect(matchesStageFilter("c9", STAGE_ALL, leads)).toBe(true);
  });
  it("none matches only contacts without a lead", () => {
    expect(matchesStageFilter("c1", STAGE_NONE, leads)).toBe(false);
    expect(matchesStageFilter("c9", STAGE_NONE, leads)).toBe(true);
  });
  it("a stage id matches that stage only", () => {
    expect(matchesStageFilter("c1", "s2", leads)).toBe(true);
    expect(matchesStageFilter("c1", "s1", leads)).toBe(false);
    expect(matchesStageFilter("c9", "s2", leads)).toBe(false);
  });
});

describe("AI filters", () => {
  it("handling = replied and not paused", () => {
    expect(isAiHandling({ ai_reply_count: 2, ai_autoreply_disabled: false })).toBe(true);
    expect(isAiHandling({ ai_reply_count: 0 })).toBe(false);
    expect(isAiHandling({ ai_reply_count: 3, ai_autoreply_disabled: true })).toBe(false);
  });
  it("handed off = paused with a handoff note", () => {
    expect(
      isAiHandedOff({ ai_autoreply_disabled: true, ai_handoff_summary: "Nak daftar" }),
    ).toBe(true);
    expect(isAiHandedOff({ ai_autoreply_disabled: true, ai_handoff_summary: " " })).toBe(false);
    expect(isAiHandedOff({ ai_autoreply_disabled: false, ai_handoff_summary: "x" })).toBe(false);
  });
});

describe("findMentionedUserIds", () => {
  const people = [
    { user_id: "u1", full_name: "Ali" },
    { user_id: "u2", full_name: "Siti Aminah" },
    { user_id: "u3", full_name: "Siti" },
    { user_id: "u4", full_name: null },
  ];
  it("finds full names after @, case-insensitive", () => {
    expect(findMentionedUserIds("@ali tolong call", people)).toEqual(["u1"]);
  });
  it("prefers the longer name", () => {
    expect(findMentionedUserIds("cc @Siti Aminah", people)).toEqual(["u2"]);
  });
  it("needs a word boundary after the name", () => {
    expect(findMentionedUserIds("@Alia", people)).toEqual([]);
  });
  it("finds several people once each", () => {
    expect(
      findMentionedUserIds("@Ali dan @Siti, @Ali lagi", people).sort(),
    ).toEqual(["u1", "u3"]);
  });
  it("ignores text without @", () => {
    expect(findMentionedUserIds("Ali dan Siti", people)).toEqual([]);
  });
});

describe("mention typing", () => {
  it("reads the partial name being typed", () => {
    expect(activeMentionQuery("tolong @Si")).toBe("Si");
    expect(activeMentionQuery("@")).toBe("");
    expect(activeMentionQuery("emel ali@contoh")).toBeNull();
    expect(activeMentionQuery("tiada mention")).toBeNull();
  });
  it("suggests names starting with the query", () => {
    const people = [
      { user_id: "u1", full_name: "Ali" },
      { user_id: "u2", full_name: "Siti" },
    ];
    expect(mentionSuggestions("s", people).map((p) => p.user_id)).toEqual(["u2"]);
    expect(mentionSuggestions("", people)).toHaveLength(2);
  });
});

describe("close reasons", () => {
  it("stores the preset key", () => {
    expect(closeReasonValue("registered")).toBe("registered");
    expect(closeReasonKey("registered")).toBe("registered");
  });
  it("stores trimmed free text for other", () => {
    expect(closeReasonValue("other", "  pindah negeri ")).toBe("pindah negeri");
    expect(closeReasonValue("other", "   ")).toBeNull();
    expect(closeReasonValue("other", "x".repeat(300))).toHaveLength(200);
    expect(closeReasonKey("pindah negeri")).toBeNull();
  });
  it("closing records when and why; reopening clears both", () => {
    const now = new Date("2026-12-03T10:00:00Z");
    expect(statusUpdate("closed", "noResponse", now)).toEqual({
      status: "closed",
      close_reason: "noResponse",
      closed_at: "2026-12-03T10:00:00.000Z",
    });
    expect(statusUpdate("open", "noResponse", now)).toEqual({
      status: "open",
      close_reason: null,
      closed_at: null,
    });
  });
});

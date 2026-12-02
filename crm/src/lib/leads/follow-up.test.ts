import { describe, expect, it } from "vitest";
import { followUpDueAt, followUpState, nextOpenFollowUps } from "./follow-up";

describe("nextOpenFollowUps", () => {
  it("keeps the earliest open follow-up per contact", () => {
    const map = nextOpenFollowUps([
      { id: "1", contact_id: "c1", due_at: "2026-12-05T10:00:00Z", completed_at: null },
      { id: "2", contact_id: "c1", due_at: "2026-12-03T10:00:00Z", completed_at: null },
      { id: "3", contact_id: "c1", due_at: "2026-12-01T10:00:00Z", completed_at: "2026-12-01T11:00:00Z" },
      { id: "4", contact_id: "c2", due_at: null, completed_at: null },
    ]);
    expect(map.get("c1")?.id).toBe("2");
    expect(map.get("c2")?.id).toBe("4");
  });

  it("prefers a dated follow-up over an undated one", () => {
    const map = nextOpenFollowUps([
      { id: "a", contact_id: "c1", due_at: null, completed_at: null },
      { id: "b", contact_id: "c1", due_at: "2026-12-09T10:00:00Z", completed_at: null },
    ]);
    expect(map.get("c1")?.id).toBe("b");
  });
});

describe("followUpState", () => {
  const now = new Date(2026, 11, 2, 12, 0, 0);

  it("is none without a date", () => {
    expect(followUpState(null, now)).toBe("none");
    expect(followUpState("not a date", now)).toBe("none");
  });

  it("is overdue in the past", () => {
    expect(followUpState(new Date(2026, 11, 2, 9).toISOString(), now)).toBe("overdue");
  });

  it("is today later the same day", () => {
    expect(followUpState(new Date(2026, 11, 2, 18).toISOString(), now)).toBe("today");
  });

  it("is upcoming on a later day", () => {
    expect(followUpState(new Date(2026, 11, 3, 8).toISOString(), now)).toBe("upcoming");
  });
});

describe("followUpDueAt", () => {
  it("adds whole days and lands at 10:00 local", () => {
    const due = new Date(followUpDueAt(3, new Date(2026, 11, 2, 22, 15)));
    expect(due.getDate()).toBe(5);
    expect(due.getHours()).toBe(10);
    expect(due.getMinutes()).toBe(0);
  });
});

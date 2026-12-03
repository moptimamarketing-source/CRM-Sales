import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { listOpenFollowUps, parseDueDate, parseFollowUpForm, readFollowUpId } from "./follow-ups";

const CONTACT = "0b9a8f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

describe("parseDueDate (copied from OpenKuasa)", () => {
  it("turns YYYY-MM-DD into midnight UTC", () => {
    expect(parseDueDate("2026-11-20")).toBe("2026-11-20T00:00:00.000Z");
  });
  it("rejects dates that do not exist or are badly written", () => {
    for (const bad of ["2026-02-30", "2026-13-01", "20-11-2026", "tomorrow"]) {
      expect(() => parseDueDate(bad)).toThrow("Enter a valid due date.");
    }
  });
});

describe("parseFollowUpForm", () => {
  it("builds the row for the active account and the person adding it", () => {
    expect(parseFollowUpForm(form({ contactId: CONTACT, title: "  Call back about fees ", dueDate: "2026-11-20" }), "acc-1", "u-1")).toEqual({
      account_id: "acc-1",
      contact_id: CONTACT,
      title: "Call back about fees",
      due_at: "2026-11-20T00:00:00.000Z",
      owner_user_id: "u-1",
      created_by: "u-1",
    });
  });
  it("needs a contact, a title under 200 characters, and allows no due date", () => {
    expect(() => parseFollowUpForm(form({ contactId: "x", title: "a" }), "acc")).toThrow("could not be found");
    expect(() => parseFollowUpForm(form({ contactId: CONTACT, title: " " }), "acc")).toThrow("Enter what to follow up on.");
    expect(() => parseFollowUpForm(form({ contactId: CONTACT, title: "x".repeat(201) }), "acc")).toThrow("under 200");
    expect(parseFollowUpForm(form({ contactId: CONTACT, title: "a" }), "acc").due_at).toBeNull();
  });
  it("reads a follow-up id only when it is a uuid", () => {
    expect(readFollowUpId(form({ followUpId: CONTACT }))).toBe(CONTACT);
    expect(() => readFollowUpId(form({ followUpId: "1" }))).toThrow("could not be found");
  });
});

describe("listOpenFollowUps", () => {
  it("groups open follow-ups by contact, scoped to the account, and marks overdue by UTC date", async () => {
    const ops: Array<[string, unknown[]]> = [];
    const rows = [
      { id: "f1", contact_id: "c1", title: "Yesterday", due_at: "2026-11-15T00:00:00Z" },
      { id: "f2", contact_id: "c1", title: "Today", due_at: "2026-11-16T00:00:00Z" },
      { id: "f3", contact_id: "c2", title: "No date", due_at: null },
    ];
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "order", "limit"]) {
      builder[m] = (...args: unknown[]) => {
        ops.push([m, args]);
        return builder;
      };
    }
    builder.then = (resolve: (r: unknown) => unknown) => resolve({ data: rows, error: null });
    const client = { from: (table: string) => (ops.push(["from", [table]]), builder) } as unknown as SupabaseClient;

    const result = await listOpenFollowUps(client, "acc-1", 200, new Date("2026-11-16T15:00:00Z"));

    expect(ops).toContainEqual(["from", ["contact_follow_ups"]]);
    expect(ops).toContainEqual(["eq", ["account_id", "acc-1"]]);
    expect(ops).toContainEqual(["is", ["completed_at", null]]);
    expect(result.c1).toEqual([
      { id: "f1", contactId: "c1", title: "Yesterday", due: "15 Nov 2026", overdue: true },
      { id: "f2", contactId: "c1", title: "Today", due: "16 Nov 2026", overdue: false },
    ]);
    expect(result.c2[0]).toMatchObject({ due: null, overdue: false });
  });
});

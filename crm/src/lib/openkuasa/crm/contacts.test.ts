import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getCrmContact, listCrmContacts } from "./contacts";

type Op = [method: string, args: unknown[]];
type Call = { table: string; ops: Op[] };
type Reply = { data: unknown; error: unknown; count?: number | null };
type Responder = (call: Call) => Reply;

/**
 * A stand-in for the Supabase client: every chained call is recorded, and
 * awaiting the chain answers with the responder for that table.
 */
function fakeClient(responders: Record<string, Responder>) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "in", "order", "limit", "not", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          call.ops.push([method, args]);
          return builder;
        };
      }
      builder.then = (resolve: (r: Reply) => unknown, reject: (e: unknown) => unknown) => {
        const responder = responders[table];
        if (!responder) return Promise.reject(new Error(`no responder for ${table}`)).then(resolve, reject);
        return Promise.resolve(responder(call)).then(resolve, reject);
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const ACCOUNT = "acc-1";

function contactRow(i: number, extra: Partial<Record<string, unknown>> = {}) {
  return {
    id: `c${i}`,
    name: `Contoh ${i}`,
    email: `c${i}@example.test`,
    company: null,
    phone: `+6012000${String(i).padStart(4, "0")}`,
    phone_normalized: `6012000${String(i).padStart(4, "0")}`,
    user_id: "owner-1",
    created_at: "2026-11-16T00:00:00Z",
    ...extra,
  };
}

const ok = (data: unknown, count?: number): Reply => ({ data, error: null, count });
const opsOf = (calls: Call[], table: string) => calls.filter((c) => c.table === table);
const has = (call: Call, method: string, ...args: unknown[]) =>
  call.ops.some(([m, a]) => m === method && JSON.stringify(a.slice(0, args.length)) === JSON.stringify(args));

afterEach(() => vi.restoreAllMocks());

describe("listCrmContacts", () => {
  it("reads the newest contacts of the active account with an exact count", async () => {
    const { client, calls } = fakeClient({
      contacts: () => ok([contactRow(1)], 26),
      tags: () => ok([]),
      contact_tags: () => ok([]),
      conversations: () => ok([]),
      profiles: () => ok([]),
    });

    const result = await listCrmContacts(client, ACCOUNT, 500);

    const [contacts] = opsOf(calls, "contacts");
    expect(has(contacts, "eq", "account_id", ACCOUNT)).toBe(true);
    expect(has(contacts, "order", "created_at", { ascending: false })).toBe(true);
    expect(has(contacts, "limit", 500)).toBe(true);
    expect(contacts.ops.find(([m]) => m === "select")?.[1][1]).toEqual({ count: "exact" });
    expect(result.total).toBe(26);
  });

  it("joins tags, owner names and the latest interaction onto each contact", async () => {
    const { client, calls } = fakeClient({
      contacts: () => ok([contactRow(1), contactRow(2, { name: "Hafiz", user_id: "owner-2" })], 2),
      tags: () => ok([{ id: "t1", name: "trial" }, { id: "t2", name: "Ibu-bapa" }]),
      contact_tags: () =>
        ok([
          { contact_id: "c1", tag_id: "t1" },
          { contact_id: "c1", tag_id: "t2" },
          { contact_id: "c1", tag_id: "t-other-account" },
        ]),
      conversations: () =>
        ok([
          { contact_id: "c1", last_message_at: "2026-11-10T09:00:00Z" },
          { contact_id: "c1", last_message_at: "2026-11-14T09:00:00Z" },
        ]),
      profiles: () =>
        ok([
          { user_id: "owner-1", full_name: "Admin Pilot", email: "admin@okpilot.test" },
          { user_id: "owner-2", full_name: null, email: "agent@okpilot.test" },
        ]),
    });

    const { contacts } = await listCrmContacts(client, ACCOUNT);

    expect(contacts[0]).toMatchObject({
      first: "Contoh",
      last: "1",
      tags: ["Ibu-bapa", "trial"],
      pic: "Admin Pilot",
      lastInteraction: "14 Nov 2026",
      country: "MY",
    });
    expect(contacts[1]).toMatchObject({ first: "Hafiz", last: "", tags: [], pic: "agent", lastInteraction: null });

    expect(has(opsOf(calls, "tags")[0], "eq", "account_id", ACCOUNT)).toBe(true);
    const [conversations] = opsOf(calls, "conversations");
    expect(has(conversations, "eq", "account_id", ACCOUNT)).toBe(true);
    expect(has(conversations, "not", "last_message_at", "is", null)).toBe(true);
  });

  it("asks for related rows in chunks of 100 ids", async () => {
    const rows = Array.from({ length: 250 }, (_, i) => contactRow(i));
    const { client, calls } = fakeClient({
      contacts: () => ok(rows, 250),
      tags: () => ok([]),
      contact_tags: () => ok([]),
      conversations: () => ok([]),
      profiles: () => ok([]),
    });

    await listCrmContacts(client, ACCOUNT, 500);

    const tagCalls = opsOf(calls, "contact_tags");
    expect(tagCalls).toHaveLength(3);
    const sizes = tagCalls.map((c) => (c.ops.find(([m]) => m === "in")?.[1][1] as string[]).length);
    expect(sizes).toEqual([100, 100, 50]);
    expect(opsOf(calls, "conversations")).toHaveLength(3);
  });

  it("throws when the contacts themselves cannot be read", async () => {
    const { client } = fakeClient({ contacts: () => ({ data: null, error: { code: "42P01" } }) });
    await expect(listCrmContacts(client, ACCOUNT)).rejects.toEqual({ code: "42P01" });
  });

  it("still lists contacts when tags, owners or interactions fail, and logs only the error code", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = fakeClient({
      contacts: () => ok([contactRow(1)], 1),
      tags: () => ({ data: null, error: { code: "42501", message: "secret detail c1@example.test" } }),
      contact_tags: () => ok([]),
      conversations: () => ({ data: null, error: { code: "57014" } }),
      profiles: () => ({ data: null, error: { code: "PGRST301" } }),
    });

    const { contacts } = await listCrmContacts(client, ACCOUNT);

    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({ tags: [], pic: null, lastInteraction: null });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("42501");
    expect(logged).not.toContain("example.test");
  });

  it("makes no extra queries for an empty account", async () => {
    const { client, calls } = fakeClient({ contacts: () => ok([], 0) });
    await expect(listCrmContacts(client, ACCOUNT)).resolves.toEqual({ contacts: [], total: 0 });
    expect(calls.map((c) => c.table)).toEqual(["contacts"]);
  });
});

describe("getCrmContact", () => {
  it("reads one contact by id inside the active account", async () => {
    const { client, calls } = fakeClient({
      contacts: () => ok(contactRow(7)),
      tags: () => ok([]),
      contact_tags: () => ok([]),
      conversations: () => ok([]),
      profiles: () => ok([]),
    });

    const contact = await getCrmContact(client, ACCOUNT, "c7");

    const [contacts] = opsOf(calls, "contacts");
    expect(has(contacts, "eq", "account_id", ACCOUNT)).toBe(true);
    expect(has(contacts, "eq", "id", "c7")).toBe(true);
    expect(contact).toMatchObject({ id: "c7", first: "Contoh", last: "7" });
  });

  it("returns null for an id outside the account", async () => {
    const { client } = fakeClient({ contacts: () => ok(null) });
    await expect(getCrmContact(client, ACCOUNT, "elsewhere")).resolves.toBeNull();
  });
});

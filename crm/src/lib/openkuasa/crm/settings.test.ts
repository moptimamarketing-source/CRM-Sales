import { describe, expect, it } from "vitest";

import { listCrmPipelines } from "./deals";
import { contactsCsv, parseCrmSettingsForm } from "./settings";

describe("contactsCsv (copied from OpenKuasa)", () => {
  it("quotes every cell and defuses spreadsheet formulas", () => {
    const csv = contactsCsv([
      {
        first_name: "=SUM(A1)",
        last_name: 'Ali "Abu"',
        email: null,
        phone: "+60123456789",
        company: null,
        country: "MY",
        status: "lead",
        source: null,
        tags: ["VIP", "Tadika"],
        created_at: "2026-11-15T17:30:00Z",
      },
    ]);
    const [head, row] = csv.split("\r\n");
    expect(head).toBe("first_name,last_name,email,phone,company,country,status,source,tags,added_on");
    expect(row).toBe(`"'=SUM(A1)","Ali ""Abu""","","'+60123456789","","MY","lead","","VIP; Tadika","2026-11-16"`);
  });

  it("reads the deal rule switch", () => {
    const on = new FormData();
    on.set("requireLostReason", "on");
    expect(parseCrmSettingsForm(on)).toEqual({ requireLostReason: true });
    expect(parseCrmSettingsForm(new FormData())).toEqual({ requireLostReason: false });
  });
});

/** A query builder that resolves to `result` whatever is chained on it. */
function query(result: unknown, seen: string[]) {
  const builder: Record<string, unknown> = {};
  for (const name of ["select", "eq", "in", "order"]) {
    builder[name] = (arg: unknown) => {
      if (name === "select") seen.push(String(arg));
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return builder;
}

describe("listCrmPipelines without migration 053", () => {
  it("falls back to the base columns on 42703 and derives the default and chances", async () => {
    const seen: string[] = [];
    const responses = [
      { data: null, error: { code: "42703" } },
      { data: [{ id: "p1", name: "Sales Pipeline" }, { id: "p2", name: "Kedua" }], error: null },
      { data: null, error: { code: "42703" } },
      {
        data: [
          { id: "s1", pipeline_id: "p1", name: "New Lead", position: 0 },
          { id: "s2", pipeline_id: "p1", name: "Won", position: 1 },
        ],
        error: null,
      },
    ];
    const client = { from: () => query(responses.shift(), seen) } as never;
    const [first, second] = await listCrmPipelines(client, "acc");
    expect(seen[0]).toContain("is_default");
    expect(seen[1]).not.toContain("is_default");
    expect(seen[3]).not.toContain("probability_percent");
    expect(first).toMatchObject({ id: "p1", isDefault: true });
    expect(first.stages.map((s) => s.probability)).toEqual([10, 100]);
    expect(second.isDefault).toBe(false);
  });
});

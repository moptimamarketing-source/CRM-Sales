import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEAD_STAGES,
  LEAD_PIPELINE_NAME,
  defaultLeadStageRows,
  findLeadPipeline,
} from "./stages";

describe("lead stages", () => {
  it("finds the Lead Sales pipeline by name, ignoring case and spaces", () => {
    const list = [
      { id: "a", name: "Sales Pipeline" },
      { id: "b", name: "  lead sales " },
    ];
    expect(findLeadPipeline(list)?.id).toBe("b");
  });

  it("returns null when the account has no Lead Sales pipeline", () => {
    expect(findLeadPipeline([{ name: "Sales Pipeline" }])).toBeNull();
  });

  it("builds stage rows in order, positions from 0", () => {
    const rows = defaultLeadStageRows("p1");
    expect(rows).toHaveLength(DEFAULT_LEAD_STAGES.length);
    expect(rows.map((r) => r.position)).toEqual(rows.map((_, i) => i));
    expect(rows.every((r) => r.pipeline_id === "p1")).toBe(true);
    expect(rows[0].name).toBe("Lead baru");
  });

  it("marks paid, registered and cold stages for the silent-lead rule", () => {
    const rows = defaultLeadStageRows("p1");
    const skipped = rows.filter((r) => r.skip_silent_rule).map((r) => r.name);
    expect(skipped).toEqual(["Bayaran disahkan", "Daftar", "Sejuk / tutup"]);
    expect(rows.filter((r) => r.is_cold_stage).map((r) => r.name)).toEqual(["Sejuk / tutup"]);
  });

  it("has unique stage names", () => {
    const names = DEFAULT_LEAD_STAGES.map((s) => s.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(LEAD_PIPELINE_NAME).toBe("Lead Sales");
  });
});

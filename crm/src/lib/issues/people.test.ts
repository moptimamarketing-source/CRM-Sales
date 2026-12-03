import { describe, expect, it } from "vitest";
import { peopleByUserId } from "./people";

describe("peopleByUserId", () => {
  const rows = [
    { id: "profile-1", user_id: "user-1", full_name: "Agen Contoh", email: "agen@contoh.test" },
    { id: "profile-2", user_id: "user-2", full_name: null, email: "admin@contoh.test" },
  ];

  it("keys names by user_id, which is what issues.assigned_to stores", () => {
    const map = peopleByUserId(rows);
    expect(map["user-1"]).toBe("Agen Contoh");
    expect(map["profile-1"]).toBeUndefined();
  });

  it("falls back to email when there is no full name", () => {
    expect(peopleByUserId(rows)["user-2"]).toBe("admin@contoh.test");
  });
});

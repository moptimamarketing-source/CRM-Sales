import { beforeEach, describe, expect, it, vi } from "vitest";

// next/navigation's redirect/notFound throw control-flow errors; stand-ins
// that throw recognisable errors let the test see which one fired.
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

vi.mock("@/lib/auth/account", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/account")>();
  return { ...actual, requireRole: vi.fn() };
});

import { ForbiddenError, UnauthorizedError, requireRole, type AccountContext } from "@/lib/auth/account";

import {
  OPENKUASA_PREVIEW_MIN_ROLE,
  canOpenOpenKuasaPreview,
  requireOpenKuasaPreviewAccess,
} from "./preview-access";

const requireRoleMock = vi.mocked(requireRole);

describe("canOpenOpenKuasaPreview", () => {
  it("lets owners and admins in", () => {
    expect(canOpenOpenKuasaPreview("owner")).toBe(true);
    expect(canOpenOpenKuasaPreview("admin")).toBe(true);
  });

  it("keeps agents and viewers out", () => {
    expect(canOpenOpenKuasaPreview("agent")).toBe(false);
    expect(canOpenOpenKuasaPreview("viewer")).toBe(false);
  });
});

describe("requireOpenKuasaPreviewAccess", () => {
  beforeEach(() => {
    requireRoleMock.mockReset();
  });

  it("asks for at least the admin role", async () => {
    const ctx = { userId: "u1", accountId: "a1", role: "admin" } as AccountContext;
    requireRoleMock.mockResolvedValue(ctx);
    await expect(requireOpenKuasaPreviewAccess()).resolves.toBe(ctx);
    expect(requireRoleMock).toHaveBeenCalledWith(OPENKUASA_PREVIEW_MIN_ROLE);
    expect(OPENKUASA_PREVIEW_MIN_ROLE).toBe("admin");
  });

  it("sends signed-out callers to /login", async () => {
    requireRoleMock.mockRejectedValue(new UnauthorizedError());
    await expect(requireOpenKuasaPreviewAccess()).rejects.toThrow("REDIRECT:/login");
  });

  it("shows agents the 404 page instead of the preview", async () => {
    requireRoleMock.mockRejectedValue(new ForbiddenError("This action requires the 'admin' role or higher"));
    await expect(requireOpenKuasaPreviewAccess()).rejects.toThrow("NOT_FOUND");
  });

  it("does not swallow unexpected failures", async () => {
    requireRoleMock.mockRejectedValue(new Error("database down"));
    await expect(requireOpenKuasaPreviewAccess()).rejects.toThrow("database down");
  });
});

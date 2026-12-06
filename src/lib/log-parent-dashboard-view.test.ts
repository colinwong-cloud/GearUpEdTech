import { describe, expect, it, vi, beforeEach } from "vitest";

const rpcMock = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

describe("logParentDashboardView", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("skips rpc when ids missing", async () => {
    const { logParentDashboardView } = await import("./log-parent-dashboard-view");
    const result = await logParentDashboardView({
      parentId: null,
      studentId: "s1",
    });
    expect(result.ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("calls rpc with parent and student ids", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    const { logParentDashboardView } = await import("./log-parent-dashboard-view");
    const result = await logParentDashboardView({
      parentId: "parent-uuid",
      studentId: "student-uuid",
    });
    expect(result.ok).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("log_parent_dashboard_view", {
      p_parent_id: "parent-uuid",
      p_student_id: "student-uuid",
    });
  });

  it("surfaces supabase rpc errors", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "permission denied" } });
    const { logParentDashboardView } = await import("./log-parent-dashboard-view");
    const result = await logParentDashboardView({
      parentId: "p",
      studentId: "s",
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("permission denied");
  });
});
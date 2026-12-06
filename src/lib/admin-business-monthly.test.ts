import { describe, expect, it } from "vitest";
import {
  ADMIN_BUSINESS_MONTHLY_CHART_TIMEOUT_MESSAGE,
  ADMIN_PARENT_DASHBOARD_VIEWS_EMPTY_MESSAGE,
  buildLogParentDashboardViewRpcParams,
  isAllZeroRegistrationsAndPracticeSkeleton,
  parentDashboardViewsAllZero,
  shouldRejectTrendAsTimeoutSkeleton,
  sumTrendPracticeStudents,
  sumTrendRegistrations,
} from "./admin-business-monthly";

const sampleTrend = [
  {
    y: 2026,
    m: 5,
    key: "2026-05",
    registrations: 34,
    practice_students: 22,
    parent_views: 0,
    male: 10,
    female: 8,
    undisclosed: 16,
  },
  {
    y: 2026,
    m: 6,
    key: "2026-06",
    registrations: 0,
    practice_students: 24,
    parent_views: 0,
    male: 0,
    female: 0,
    undisclosed: 0,
  },
];

describe("admin-business-monthly", () => {
  it("uses exact timeout copy for owner-facing charts", () => {
    expect(ADMIN_BUSINESS_MONTHLY_CHART_TIMEOUT_MESSAGE).toBe(
      "圖表載入逾時，請重試"
    );
  });

  it("uses parent dashboard empty-state copy", () => {
    expect(ADMIN_PARENT_DASHBOARD_VIEWS_EMPTY_MESSAGE).toBe(
      "暫無家長儀表板瀏覽記錄"
    );
  });

  it("detects all-zero registration/practice skeleton", () => {
    const zeros = sampleTrend.map((row) => ({
      ...row,
      registrations: 0,
      practice_students: 0,
    }));
    expect(isAllZeroRegistrationsAndPracticeSkeleton(zeros)).toBe(true);
    expect(isAllZeroRegistrationsAndPracticeSkeleton(sampleTrend)).toBe(false);
  });

  it("rejects zero skeleton when student counts prove activity", () => {
    const zeros = sampleTrend.map((row) => ({
      ...row,
      registrations: 0,
      practice_students: 0,
    }));
    expect(
      shouldRejectTrendAsTimeoutSkeleton({
        trend: zeros,
        alltimeStudents: 122,
        mtNewStudents: 0,
        trendLoadStatus: "degraded",
      })
    ).toBe(true);
    expect(
      shouldRejectTrendAsTimeoutSkeleton({
        trend: sampleTrend,
        alltimeStudents: 122,
        mtNewStudents: 0,
        trendLoadStatus: "degraded",
      })
    ).toBe(false);
    expect(
      shouldRejectTrendAsTimeoutSkeleton({
        trend: zeros,
        alltimeStudents: 0,
        mtNewStudents: 3,
        trendLoadStatus: "degraded",
      })
    ).toBe(true);
  });

  it("sums trend metrics", () => {
    expect(sumTrendRegistrations(sampleTrend)).toBe(34);
    expect(sumTrendPracticeStudents(sampleTrend)).toBe(46);
  });

  it("treats all-zero parent views as empty log", () => {
    expect(parentDashboardViewsAllZero(sampleTrend)).toBe(true);
    expect(
      parentDashboardViewsAllZero([{ ...sampleTrend[0], parent_views: 2 }])
    ).toBe(false);
  });

  it("builds rpc params only when both ids present", () => {
    expect(
      buildLogParentDashboardViewRpcParams({
        parentId: "p1",
        studentId: "s1",
      })
    ).toEqual({ p_parent_id: "p1", p_student_id: "s1" });
    expect(
      buildLogParentDashboardViewRpcParams({ parentId: "", studentId: "s1" })
    ).toBeNull();
  });
});
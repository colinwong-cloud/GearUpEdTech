/** Admin 業務概覽 — monthly trend helpers (API + UI). */

export const ADMIN_BUSINESS_MONTHLY_CHART_TIMEOUT_MESSAGE = "圖表載入逾時，請重試";

export const ADMIN_PARENT_DASHBOARD_VIEWS_EMPTY_MESSAGE =
  "暫無家長儀表板瀏覽記錄";

export type AdminTrendPoint = {
  y: number;
  m: number;
  key: string;
  registrations: number;
  practice_students: number;
  parent_views: number;
  male: number;
  female: number;
  undisclosed: number;
  free_tier_new_users?: number;
  paid_tier_new_users?: number;
};

export type MonthlyTrendLoadStatus = "rpc" | "degraded" | "unavailable";

export function isStatementTimeoutMessage(message: string): boolean {
  return /statement timeout|canceling statement due to statement timeout/i.test(message);
}

export function normalizeTrendRow(row: Record<string, unknown>): AdminTrendPoint {
  return {
    y: Number(row.y ?? 0),
    m: Number(row.m ?? 0),
    key: String(row.key ?? ""),
    registrations: Number(row.registrations ?? 0),
    practice_students: Number(row.practice_students ?? 0),
    parent_views: Number(row.parent_views ?? 0),
    male: Number(row.male ?? 0),
    female: Number(row.female ?? 0),
    undisclosed: Number(row.undisclosed ?? 0),
    free_tier_new_users: Number(row.free_tier_new_users ?? 0),
    paid_tier_new_users: Number(row.paid_tier_new_users ?? 0),
  };
}

export function sumTrendRegistrations(trend: AdminTrendPoint[]): number {
  return trend.reduce((acc, row) => acc + row.registrations, 0);
}

export function sumTrendPracticeStudents(trend: AdminTrendPoint[]): number {
  return trend.reduce((acc, row) => acc + row.practice_students, 0);
}

/** True when every month is all-zero for registration + practice (timeout skeleton). */
export function isAllZeroRegistrationsAndPracticeSkeleton(
  trend: AdminTrendPoint[]
): boolean {
  if (!trend.length) return true;
  return trend.every(
    (row) => row.registrations === 0 && row.practice_students === 0
  );
}

/**
 * Detect presenting the timeout zero skeleton as a successful KPI load.
 * Parent views may legitimately be all zero; registrations/practice should not
 * both be zero for 12 months when all-time or MTD student counts are positive.
 */
export function shouldRejectTrendAsTimeoutSkeleton(params: {
  trend: AdminTrendPoint[];
  alltimeStudents: number;
  mtNewStudents: number;
  trendLoadStatus: MonthlyTrendLoadStatus;
}): boolean {
  const { trend, alltimeStudents, mtNewStudents, trendLoadStatus } = params;
  if (trendLoadStatus === "rpc") return false;
  if (!isAllZeroRegistrationsAndPracticeSkeleton(trend)) return false;
  return alltimeStudents > 0 || mtNewStudents > 0;
}

export function parentDashboardViewsAllZero(trend: AdminTrendPoint[]): boolean {
  if (!trend.length) return true;
  return trend.every((row) => row.parent_views === 0);
}

export function buildLogParentDashboardViewRpcParams(params: {
  parentId: string | null | undefined;
  studentId: string | null | undefined;
}): { p_parent_id: string; p_student_id: string } | null {
  const parentId = params.parentId?.trim();
  const studentId = params.studentId?.trim();
  if (!parentId || !studentId) return null;
  return { p_parent_id: parentId, p_student_id: studentId };
}
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminTrendPoint } from "@/lib/admin-business-monthly";

const HK_OFFSET_MS = 8 * 60 * 60 * 1000;
const TEST_MOBILE_FILTER = "9999%";

type MonthWindowPart = { row: AdminTrendPoint; m0: string; m1: string };

function hkYesterdayDateParts(now = new Date()): { yst: string; parts: MonthWindowPart[] } {
  const hkNow = new Date(now.getTime() + HK_OFFSET_MS);
  const y = hkNow.getUTCFullYear();
  const m = hkNow.getUTCMonth();
  const d = hkNow.getUTCDate();
  const ystUtc = new Date(Date.UTC(y, m, d - 1));
  const yst = ystUtc.toISOString().slice(0, 10);
  const monthStartUtc = new Date(Date.UTC(y, m, 1));

  const parts: MonthWindowPart[] = [];
  for (let i = 11; i >= 0; i -= 1) {
    const cursor = new Date(
      Date.UTC(monthStartUtc.getUTCFullYear(), monthStartUtc.getUTCMonth() - i, 1)
    );
    const yy = cursor.getUTCFullYear();
    const mm = cursor.getUTCMonth() + 1;
    const m0 = `${yy}-${String(mm).padStart(2, "0")}-01`;
    const lastDay = new Date(Date.UTC(yy, mm, 0));
    let m1 = lastDay.toISOString().slice(0, 10);
    if (m1 > yst) m1 = yst;
    parts.push({
      m0,
      m1,
      row: {
        y: yy,
        m: mm,
        key: `${yy}-${String(mm).padStart(2, "0")}`,
        registrations: 0,
        practice_students: 0,
        parent_views: 0,
        male: 0,
        female: 0,
        undisclosed: 0,
        free_tier_new_users: 0,
        paid_tier_new_users: 0,
      },
    });
  }
  return { yst, parts };
}

async function countStudentsRegistrations(
  admin: SupabaseClient,
  m0: string,
  m1: string
): Promise<number> {
  const { count, error } = await admin
    .from("students")
    .select("id,parent:parents!inner(mobile_number)", { count: "exact", head: true })
    .not("parent.mobile_number", "like", TEST_MOBILE_FILTER)
    .gte("hkt_reg_date", m0)
    .lte("hkt_reg_date", m1);
  if (error || typeof count !== "number") return 0;
  return count;
}

async function countGenderRegistrations(
  admin: SupabaseClient,
  m0: string,
  m1: string,
  gender: "M" | "F"
): Promise<number> {
  const { count, error } = await admin
    .from("students")
    .select("id,parent:parents!inner(mobile_number)", { count: "exact", head: true })
    .not("parent.mobile_number", "like", TEST_MOBILE_FILTER)
    .gte("hkt_reg_date", m0)
    .lte("hkt_reg_date", m1)
    .eq("gender", gender);
  if (error || typeof count !== "number") return 0;
  return count;
}

async function countPracticeStudents(
  admin: SupabaseClient,
  m0: string,
  m1: string
): Promise<number> {
  const unique = new Set<string>();
  const pageSize = 1000;
  for (let offset = 0; offset < 100000; offset += pageSize) {
    const { data, error } = await admin
      .from("quiz_sessions")
      .select("student_id, students!inner(parent:parents!inner(mobile_number))")
      .not("student_id", "is", null)
      .gt("questions_attempted", 0)
      .gte("hkt_practice_date", m0)
      .lte("hkt_practice_date", m1)
      .not("students.parent.mobile_number", "like", TEST_MOBILE_FILTER)
      .range(offset, offset + pageSize - 1);
    if (error || !data) break;
    for (const row of data as Array<{ student_id?: string | null }>) {
      if (row.student_id) unique.add(row.student_id);
    }
    if (data.length < pageSize) break;
  }
  return unique.size;
}

async function countParentViews(
  admin: SupabaseClient,
  m0: string,
  m1: string
): Promise<number> {
  const { count, error } = await admin
    .from("parent_dashboard_view_log")
    .select("id,parent:parents!inner(mobile_number)", { count: "exact", head: true })
    .not("parent.mobile_number", "like", TEST_MOBILE_FILTER)
    .gte("hkt_date", m0)
    .lte("hkt_date", m1);
  if (error || typeof count !== "number") return 0;
  return count;
}

/** Service-role fallback when admin_business_monthly_summary times out. */
export async function buildDegradedTrend12m(
  admin: SupabaseClient,
  now = new Date()
): Promise<AdminTrendPoint[]> {
  const { parts } = hkYesterdayDateParts(now);

  const filled = await Promise.all(
    parts.map(async ({ row, m0, m1 }) => {
      const [registrations, practice_students, parent_views, male, female] =
        await Promise.all([
          countStudentsRegistrations(admin, m0, m1),
          countPracticeStudents(admin, m0, m1),
          countParentViews(admin, m0, m1),
          countGenderRegistrations(admin, m0, m1, "M"),
          countGenderRegistrations(admin, m0, m1, "F"),
        ]);
      const undisclosed = Math.max(0, registrations - male - female);
      return {
        y: row.y,
        m: row.m,
        key: row.key,
        registrations,
        practice_students,
        parent_views,
        male,
        female,
        undisclosed,
        free_tier_new_users: 0,
        paid_tier_new_users: 0,
      };
    })
  );

  return filled;
}
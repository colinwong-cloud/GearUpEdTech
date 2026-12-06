import { supabase } from "@/lib/supabase";
import { buildLogParentDashboardViewRpcParams } from "@/lib/admin-business-monthly";

export type LogParentDashboardViewInput = {
  parentId: string | null | undefined;
  studentId: string | null | undefined;
};

/** Fire-and-forget wrapper; surfaces RPC errors to console only. */
export async function logParentDashboardView(
  input: LogParentDashboardViewInput
): Promise<{ ok: boolean; error?: string }> {
  const params = buildLogParentDashboardViewRpcParams(input);
  if (!params) {
    return { ok: false, error: "missing_parent_or_student_id" };
  }

  const { data, error } = await supabase.rpc("log_parent_dashboard_view", params);
  if (error) {
    return { ok: false, error: error.message };
  }

  if (data === false) {
    return { ok: false, error: "rpc_returned_false" };
  }

  // Legacy void-return RPC (pre supabase_log_parent_dashboard_view_boolean_return.sql) returns null.
  return { ok: true };
}
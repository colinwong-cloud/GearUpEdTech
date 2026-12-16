import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertAdminParentPaidGrantAllowedOnDeployment,
  buildParentPaidGrantUpdate,
  isShorteningParentPaidUntil,
  paidGrantEndMustBeAfterNow,
  paidUntilIsoFromHktEndDate,
  parseParentPaidGrantEndDateInput,
  SHORTEN_PAID_UNTIL_ERROR,
} from "@/lib/admin-parent-paid-grant";

type ParentGrantRow = {
  id: string;
  mobile_number: string;
  paid_until: string | null;
};

function normalizeIsoDateTime(raw: unknown): string | null {
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const date = new Date(String(raw));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function isGrantAuditActionTypeError(message: string): boolean {
  return /grant_paid_status|action_type|check constraint|23514/i.test(message);
}

async function tryLogGrantPaidAudit(
  admin: SupabaseClient,
  row: {
    adminUser: string;
    mobile: string;
    parentId: string;
    previousPaidUntil: string | null;
    newPaidUntil: string;
  }
): Promise<void> {
  const { error } = await admin.from("admin_payment_actions").insert({
    action_type: "grant_paid_status",
    status: "success",
    admin_user: row.adminUser,
    mobile_number: row.mobile,
    parent_id: row.parentId,
    payment_order_id: null,
    recurring_profile_id: null,
    message: "Admin complimentary paid status grant",
    payload: {
      previous_paid_until: row.previousPaidUntil,
      new_paid_until: row.newPaidUntil,
    },
  });
  if (error && !isGrantAuditActionTypeError(error.message || "")) {
    throw error;
  }
}

export async function grantParentPaidStatusUntil(
  admin: SupabaseClient,
  input: {
    mobile: string;
    endDateHkt: string;
    acknowledgeShorten: boolean;
    adminUser: string;
  }
): Promise<{
  mobile_number: string;
  parent_id: string;
  previous_paid_until: string | null;
  paid_until: string;
  subscription_tier: "paid";
}> {
  const mobile = input.mobile.trim();
  if (!mobile) {
    throw new Error("請輸入電話號碼");
  }

  assertAdminParentPaidGrantAllowedOnDeployment(mobile);

  const endDateYmd = parseParentPaidGrantEndDateInput(input.endDateHkt);
  const paidUntilIso = paidUntilIsoFromHktEndDate(endDateYmd);
  if (!paidGrantEndMustBeAfterNow(paidUntilIso)) {
    throw new Error("付款結束日必須晚於現在");
  }

  const { data, error } = await admin
    .from("parents")
    .select("id,mobile_number,paid_until")
    .eq("mobile_number", mobile)
    .maybeSingle();
  if (error) throw error;
  const parent = (data as ParentGrantRow | null) ?? null;
  if (!parent) {
    throw new Error("找不到此電話號碼");
  }

  const previousPaidUntil = normalizeIsoDateTime(parent.paid_until);
  if (
    isShorteningParentPaidUntil(previousPaidUntil, paidUntilIso) &&
    !input.acknowledgeShorten
  ) {
    throw new Error(SHORTEN_PAID_UNTIL_ERROR);
  }

  // Finance lock: only paid_until + subscription_tier — never paid_started_at.
  const updatePayload = buildParentPaidGrantUpdate(paidUntilIso);
  const update = await admin.from("parents").update(updatePayload).eq("id", parent.id);
  if (update.error) throw update.error;

  await tryLogGrantPaidAudit(admin, {
    adminUser: input.adminUser,
    mobile,
    parentId: parent.id,
    previousPaidUntil,
    newPaidUntil: paidUntilIso,
  });

  return {
    mobile_number: mobile,
    parent_id: parent.id,
    previous_paid_until: previousPaidUntil,
    paid_until: paidUntilIso,
    subscription_tier: "paid",
  };
}
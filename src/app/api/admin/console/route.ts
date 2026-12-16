import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;
import { createClient } from "@supabase/supabase-js";
import { requireAdminSession } from "@/lib/server/admin-session";
import {
  finalizePaymentByIntent,
  getAirwallexAccessToken,
  getAirwallexBaseUrl,
} from "@/lib/server/payment-finalize";
import {
  confirmTutorMonthRefund,
  enquireTutorPayment,
  grantTutorPaid30Days,
  previewTutorMonthRefund,
  tutorPaymentMonitor,
} from "@/lib/server/tutor-admin-billing";
import {
  getCurrentHktMonthKey,
  getHktMonthRangeIso,
  isValidMonthKey,
} from "@/lib/admin-paid-summary";
import {
  buildGradeLevelPracticeFrequencyRows,
  buildStudentPracticeSummaryRows,
  type RawGradePracticeSessionRow,
  type RawPracticeSessionRow,
} from "@/lib/admin-student-practice-summary";
import {
  CHINESE_QUIZ_SUBJECT,
  ENGLISH_QUIZ_SUBJECT,
  LEGACY_PRIMARY_QUIZ_SUBJECT_KEY,
  PRIMARY_QUIZ_SUBJECT,
} from "@/lib/quiz-subjects";
import { provisionTutorPortalAccount, resetTutorPasswordByCodeForAdmin } from "@/lib/server/tutor-session";
import { ADMIN_ASSIGNED_USAGE_LIMIT, tutorPasswordError } from "@/lib/tutor-registration";
import {
  isMissingCronRunTableError,
  isMitCronRunOverdue,
} from "@/lib/server/recurring-mit-cron";
import { triggerDueMitSweep } from "@/lib/server/recurring-mit-sweep";
import {
  adminStampGiftCodesExport,
  adminStampGiftCodesImport,
  adminStampGiftCreate,
  adminStampGiftList,
  adminStampGiftUpdate,
  adminStampProgramSetOpen,
  adminStampProgramSettingsGet,
  adminStampRedemptionReport,
  adminStampStudentAdjustCardGet,
  adminStampStudentProgressList,
  adminStampStudentProgressResume,
  adminStampStudentSetProgress,
} from "@/lib/server/admin-stamp-card";
import {
  adminHomePageNoticeGet,
  adminHomePageNoticeUpdate,
} from "@/lib/server/admin-home-page-notice";
import { buildGiftCodesExportCsv } from "@/lib/admin-stamp-card";
import { PENDING_QUESTIONS_SQL_FILE } from "@/lib/pending-questions";
import { grantParentPaidStatusUntil } from "@/lib/server/admin-parent-paid-grant";
import { writeParentHkWalletOneoffEnabled } from "@/lib/server/parent-hk-wallet-oneoff";

type AdminAction =
  | "search_parent"
  | "parent_students_practice_summary"
  | "grade_level_practice_frequency_summary"
  | "today_practice_details_summary"
  | "mtd_parent_questions_summary"
  | "add_quota"
  | "get_guoyu_ocr_quota_by_mobile"
  | "adjust_guoyu_ocr_quota_by_mobile"
  | "get_guoyu_tts_quota_by_mobile"
  | "adjust_guoyu_tts_quota_by_mobile"
  | "get_zhongwen_xiezuo_quota_by_mobile"
  | "adjust_zhongwen_xiezuo_quota_by_mobile"
  | "delete_parent"
  | "get_settings"
  | "set_setting"
  | "set_email_notification"
  | "search_questions"
  | "update_question"
  | "pending_questions_list"
  | "pending_question_get"
  | "pending_question_update"
  | "pending_questions_bulk_approve"
  | "pending_questions_bulk_reject"
  | "pending_batch_insert"
  | "discount_code_list"
  | "discount_code_create"
  | "discount_code_update"
  | "discount_code_delete"
  | "discount_code_usage_summary"
  | "tutor_referral_code_create"
  | "tutor_referral_code_summary"
  | "tutor_referral_code_usage_details"
  | "tutor_referral_password_reset"
  | "payment_status_enquiry"
  | "payment_recurring_monitor_summary"
  | "payment_monthly_paid_summary"
  | "payment_cancel_future_payment"
  | "payment_refund_last_preview"
  | "payment_refund_last_confirm"
  | "payment_status_grant_paid"
  | "payment_status_hk_wallet_oneoff_set"
  | "tutor_payment_enquiry"
  | "tutor_payment_monitor"
  | "tutor_payment_grant_30"
  | "tutor_payment_refund_preview"
  | "tutor_payment_refund_confirm"
  | "stamp_program_settings_get"
  | "stamp_program_settings_set_open"
  | "stamp_gift_list"
  | "stamp_gift_create"
  | "stamp_gift_update"
  | "stamp_gift_codes_import"
  | "stamp_gift_codes_export"
  | "stamp_redemption_report"
  | "stamp_student_progress_list"
  | "stamp_student_progress_resume"
  | "stamp_student_adjust_card_get"
  | "stamp_student_set_progress"
  | "home_page_notice_get"
  | "home_page_notice_update";

type RequestBody = {
  action?: AdminAction;
  payload?: Record<string, unknown>;
};

type GradeSummarySubject = "all" | "Math" | "Chinese" | "English";
type TodayPracticeDetailSessionRow = {
  student_id: string;
  subject: string | null;
  questions_attempted: number | null;
  created_at: string | null;
  hkt_practice_date?: string | null;
};

const DISCOUNT_CODE_RE = /^[A-Za-z0-9]{6}$/;
const TUTOR_REFERRAL_CODE_RE = /^\d{6}$/;
const TUTOR_REFERRAL_MOBILE_RE = /^\d{8}$/;
const TUTOR_REFERRAL_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const RECURRING_ACTIVE_STATUSES = new Set(["active", "paused"]);
const REFUND_SUCCESS_STATUSES = new Set(["RECEIVED", "ACCEPTED", "SETTLED"]);
const PAYMENT_OPS_TABLE_HINT =
  "缺少付款管理資料表，請先在 Supabase 執行 supabase_admin_payment_ops.sql。";
const TUTOR_REFERRAL_TABLE_HINT =
  "缺少教師編號資料欄位，請先在 Supabase 執行 supabase_tutor_referral_contact_fields.sql（或最新版 supabase_tutor_referral_codes.sql）。";
const TUTOR_PORTAL_TABLE_HINT =
  "缺少導師入口資料表，請先在 Supabase 執行 supabase_tutor_portal_auth.sql。";
const TUTOR_SELF_REGISTRATION_HINT =
  "缺少導師自行登記欄位，請先在 Supabase 執行 supabase_tutor_self_registration.sql。";

function normalizeIsoDateTime(raw: unknown): string | null {
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const date = new Date(String(raw));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function getHktDayRangeIso(reference = new Date()): {
  dayKey: string;
  startIso: string;
  endIso: string;
} {
  const HKT_OFFSET_MS = 8 * 60 * 60 * 1000;
  const hktNowMs = reference.getTime() + HKT_OFFSET_MS;
  const hktNow = new Date(hktNowMs);
  const year = hktNow.getUTCFullYear();
  const month = hktNow.getUTCMonth();
  const day = hktNow.getUTCDate();
  const dayKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const hktMidnightUtcMs = Date.UTC(year, month, day) - HKT_OFFSET_MS;
  const startIso = new Date(hktMidnightUtcMs).toISOString();
  const endIso = new Date(hktMidnightUtcMs + 24 * 60 * 60 * 1000).toISOString();
  return { dayKey, startIso, endIso };
}

function buildLast12MonthsTemplate(now = new Date()): {
  month: string;
  amount_hkd: number;
  paid_count: number;
}[] {
  const result: { month: string; amount_hkd: number; paid_count: number }[] = [];
  for (let i = 11; i >= 0; i -= 1) {
    const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const month = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
    result.push({ month, amount_hkd: 0, paid_count: 0 });
  }
  return result;
}

function toMonthKey(rawIso: string | null): string | null {
  if (!rawIso) return null;
  const date = new Date(rawIso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function toSafeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

function normalizeMethodToken(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  return normalized || null;
}

function formatPaymentMethodDisplay({
  methodLabel,
  methodType,
  methodBrand,
  fallback,
}: {
  methodLabel: string | null;
  methodType: string | null;
  methodBrand: string | null;
  fallback: string | null;
}): string | null {
  const token =
    normalizeMethodToken(methodLabel) ||
    normalizeMethodToken(methodType) ||
    normalizeMethodToken(fallback);
  const brand = normalizeMethodToken(methodBrand);

  if (!token) return null;

  if (token === "applepay" || token === "apple pay") return "Apple Pay";
  if (token === "googlepay" || token === "google pay") return "Google Pay";
  if (token === "alipayhk" || token === "alipay_hk" || token === "alipay hk") return "Alipay HK";
  if (token === "wechatpay" || token === "wechat_pay" || token === "wechat pay hk") return "WeChat Pay HK";
  if (token === "visa") return "Card (Visa)";
  if (token === "mastercard" || token === "master card") return "Card (Mastercard)";
  if (token === "card") {
    if (brand === "visa") return "Card (Visa)";
    if (brand === "mastercard" || brand === "master card") return "Card (Mastercard)";
    return "Card";
  }
  if (token === "fps") return "FPS";
  return token;
}

function readString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function normalizeGradeSummarySubject(value: unknown): GradeSummarySubject | null {
  const raw = String(value ?? "").trim();
  if (!raw) return "all";
  const lowered = raw.toLowerCase();
  if (lowered === "all" || lowered === "all subject" || lowered === "all_subject") return "all";
  if (lowered === "math" || raw === LEGACY_PRIMARY_QUIZ_SUBJECT_KEY) return PRIMARY_QUIZ_SUBJECT;
  if (lowered === "chinese") return CHINESE_QUIZ_SUBJECT;
  if (lowered === "english") return ENGLISH_QUIZ_SUBJECT;
  return null;
}

function normalizePracticeSessionSubject(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "Unknown";
  const lowered = raw.toLowerCase();
  if (lowered === "math" || raw === LEGACY_PRIMARY_QUIZ_SUBJECT_KEY) return PRIMARY_QUIZ_SUBJECT;
  if (lowered === "chinese") return CHINESE_QUIZ_SUBJECT;
  if (lowered === "english") return ENGLISH_QUIZ_SUBJECT;
  return raw;
}

type AirwallexApiBody = {
  json: Record<string, unknown> | null;
  text: string;
};

async function readAirwallexApiBody(res: Response): Promise<AirwallexApiBody> {
  const text = await res.text();
  if (!text) return { json: null, text: "" };
  try {
    return {
      json: JSON.parse(text) as Record<string, unknown>,
      text,
    };
  } catch {
    return { json: null, text };
  }
}

function formatAirwallexError({
  action,
  status,
  body,
}: {
  action: string;
  status: number;
  body: AirwallexApiBody;
}): string {
  const json = body.json || {};
  const code = typeof json.code === "string" ? json.code : "";
  const message = typeof json.message === "string" ? json.message : "";
  if (code || message) {
    return `Airwallex ${action} failed (${status})${code ? ` [${code}]` : ""}: ${message || "Unknown error"}`;
  }
  const snippet = body.text.replace(/\s+/g, " ").slice(0, 220);
  return `Airwallex ${action} failed (${status})${snippet ? `: ${snippet}` : ""}`;
}

function normalizeRefundStatus(status: string | null): string {
  const normalized = (status || "").trim().toUpperCase();
  if (!normalized) return "initiated";
  return normalized.toLowerCase();
}

function isMissingPaymentOpsTableError(message: string): boolean {
  return /parent_payment_refunds|admin_payment_actions|42P01|does not exist/i.test(message);
}

function isMissingTutorReferralTableError(message: string): boolean {
  return /tutor_referral_codes|tutor_referral_usages|tutor_mobile|tutor_email|42P01|42703|does not exist/i.test(message);
}

function isMissingTutorPortalTableError(message: string): boolean {
  return /tutor_portal_accounts|42P01|42703|does not exist/i.test(message);
}

const PENDING_QUESTIONS_TABLE_HINT =
  `缺少待審題目資料表或函數，請先在 Supabase 執行 ${PENDING_QUESTIONS_SQL_FILE} 及 supabase_question_pending_review_261_grants.sql。`;

function isMissingPendingQuestionsError(message: string): boolean {
  return /pending_questions|question_generation_batches|admin_list_pending_questions|admin_pending_batch_insert|42P01|42883|does not exist/i.test(
    message
  );
}

function throwPendingQuestionsSetupError(error: { message?: string }): never {
  const message = String(error.message ?? "");
  if (isMissingPendingQuestionsError(message)) {
    throw new Error(PENDING_QUESTIONS_TABLE_HINT);
  }
  throw new Error(message || "待審題目操作失敗");
}
type AdminClient = ReturnType<typeof getAdminClient> extends infer T ? Exclude<T, null> : never;

type ReferralDb = {
  public: {
    Tables: {
      tutor_referral_codes: {
        Row: {
          id: string;
          code: string;
          tutor_name: string;
          tutor_mobile: string | null;
          tutor_email: string | null;
          usage_limit: number;
          current_uses: number;
          is_active: boolean;
          registration_source: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          tutor_name: string;
          tutor_mobile?: string | null;
          tutor_email?: string | null;
          usage_limit?: number;
          current_uses?: number;
          is_active?: boolean;
          registration_source?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          tutor_name?: string;
          tutor_mobile?: string | null;
          tutor_email?: string | null;
          usage_limit?: number;
          current_uses?: number;
          is_active?: boolean;
          registration_source?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      tutor_referral_usages: {
        Row: {
          id: string;
          code_id: string;
          code: string;
          tutor_name: string;
          tutor_mobile: string | null;
          tutor_email: string | null;
          mobile_number: string;
          parent_id: string | null;
          used_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          code_id: string;
          code: string;
          tutor_name: string;
          tutor_mobile?: string | null;
          tutor_email?: string | null;
          mobile_number: string;
          parent_id?: string | null;
          used_at?: string;
          created_at?: string;
        };
        Update: {
          code_id?: string;
          code?: string;
          tutor_name?: string;
          tutor_mobile?: string | null;
          tutor_email?: string | null;
          mobile_number?: string;
          parent_id?: string | null;
          used_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

type ReferralAdminClient = ReturnType<typeof createClient<ReferralDb>>;

function asReferralAdminClient(admin: AdminClient): ReferralAdminClient {
  return admin as unknown as ReferralAdminClient;
}

type ParentRow = {
  id: string;
  mobile_number: string;
  parent_name: string | null;
  subscription_tier: string | null;
  paid_started_at: string | null;
  paid_until: string | null;
  hk_wallet_oneoff_enabled?: boolean | null;
};

type RecurringProfileRow = {
  id: string;
  parent_id: string | null;
  mobile_number?: string | null;
  status: string | null;
  airwallex_payment_consent_id: string | null;
  airwallex_payment_method_id?: string | null;
  payment_method_label: string | null;
  payment_method_type: string | null;
  payment_method_brand: string | null;
  next_charge_at?: string | null;
  last_charged_at?: string | null;
  last_order_status?: string | null;
  last_error?: string | null;
};

type PaidOrderRow = {
  id: string;
  parent_id: string | null;
  mobile_number: string;
  merchant_order_id?: string | null;
  status: string;
  paid_at: string | null;
  created_at: string;
  final_amount_hkd: number | string | null;
  payment_method: string | null;
  payment_method_label?: string | null;
  payment_method_type?: string | null;
  payment_method_brand?: string | null;
  is_recurring_payment?: boolean | null;
  airwallex_payment_intent_id?: string | null;
  airwallex_payment_attempt_id?: string | null;
};

type RecurringMonitorOrderRow = {
  id: string;
  mobile_number: string;
  status: string;
  created_at: string;
  paid_at: string | null;
  merchant_order_id?: string | null;
  airwallex_payment_intent_id?: string | null;
  is_recurring_payment?: boolean | null;
  payment_method?: string | null;
  final_amount_hkd?: number | string | null;
};

async function ensurePaymentOpsTables(admin: AdminClient) {
  const { error: refundProbeErr } = await admin
    .from("parent_payment_refunds")
    .select("id")
    .limit(1);
  if (refundProbeErr && isMissingPaymentOpsTableError(refundProbeErr.message)) {
    throw new Error(PAYMENT_OPS_TABLE_HINT);
  }
  if (refundProbeErr) throw refundProbeErr;

  const { error: actionProbeErr } = await admin
    .from("admin_payment_actions")
    .select("id")
    .limit(1);
  if (actionProbeErr && isMissingPaymentOpsTableError(actionProbeErr.message)) {
    throw new Error(PAYMENT_OPS_TABLE_HINT);
  }
  if (actionProbeErr) throw actionProbeErr;
}

async function ensureTutorReferralTables(admin: AdminClient) {
  const referralAdmin = asReferralAdminClient(admin);
  const codeProbe = await referralAdmin.from("tutor_referral_codes").select("id").limit(1);
  if (codeProbe.error && isMissingTutorReferralTableError(codeProbe.error.message || "")) {
    throw new Error(TUTOR_REFERRAL_TABLE_HINT);
  }
  if (codeProbe.error) throw codeProbe.error;

  const usageProbe = await referralAdmin.from("tutor_referral_usages").select("id").limit(1);
  if (usageProbe.error && isMissingTutorReferralTableError(usageProbe.error.message || "")) {
    throw new Error(TUTOR_REFERRAL_TABLE_HINT);
  }
  if (usageProbe.error) throw usageProbe.error;

  const sourceProbe = await referralAdmin
    .from("tutor_referral_codes")
    .select("registration_source")
    .limit(1);
  if (sourceProbe.error && /registration_source/i.test(sourceProbe.error.message || "")) {
    throw new Error(TUTOR_SELF_REGISTRATION_HINT);
  }
  if (sourceProbe.error) throw sourceProbe.error;
}

async function getParentByMobile(admin: AdminClient, mobile: string): Promise<ParentRow | null> {
  let response = await admin
    .from("parents")
    .select(
      "id,mobile_number,parent_name,subscription_tier,paid_started_at,paid_until,hk_wallet_oneoff_enabled"
    )
    .eq("mobile_number", mobile)
    .maybeSingle();
  if (response.error && /hk_wallet_oneoff_enabled/i.test(response.error.message || "")) {
    response = await admin
      .from("parents")
      .select("id,mobile_number,parent_name,subscription_tier,paid_started_at,paid_until")
      .eq("mobile_number", mobile)
      .maybeSingle();
  }
  if (response.error) throw response.error;
  const row = (response.data as ParentRow | null) ?? null;
  if (row && row.hk_wallet_oneoff_enabled == null) {
    row.hk_wallet_oneoff_enabled = false;
  }
  return row;
}

async function getRecurringProfileByMobile(
  admin: AdminClient,
  mobile: string
): Promise<RecurringProfileRow | null> {
  const { data, error } = await admin
    .from("parent_recurring_profiles")
    .select(
      "id,parent_id,status,airwallex_payment_consent_id,airwallex_payment_method_id,payment_method_label,payment_method_type,payment_method_brand,next_charge_at,last_error"
    )
    .eq("mobile_number", mobile)
    .maybeSingle();
  if (error) {
    if (isMissingPaymentOpsTableError(error.message)) return null;
    const recurringErrMsg = error.message || "";
    if (/parent_recurring_profiles|42P01|does not exist/i.test(recurringErrMsg)) {
      return null;
    }
    throw error;
  }
  return (data as RecurringProfileRow | null) ?? null;
}

type RecurringCronRunRow = {
  id: string;
  started_at: string;
  finished_at: string | null;
  trigger_host: string | null;
  vercel_cron_schedule: string | null;
  processed: number | null;
  paid: number | null;
  failed: number | null;
  skipped: number | null;
  eligible_due: number | null;
  status: string | null;
  error: string | null;
};

async function getLatestRecurringCronRun(admin: AdminClient): Promise<{
  table_ready: boolean;
  last_started_at: string | null;
  last_finished_at: string | null;
  last_status: string | null;
  last_processed: number | null;
  last_paid: number | null;
  last_failed: number | null;
  last_skipped: number | null;
  last_eligible_due: number | null;
  last_error: string | null;
  last_host: string | null;
  overdue: boolean;
}> {
  const empty = {
    table_ready: false,
    last_started_at: null,
    last_finished_at: null,
    last_status: null,
    last_processed: null,
    last_paid: null,
    last_failed: null,
    last_skipped: null,
    last_eligible_due: null,
    last_error: null,
    last_host: null,
    overdue: true,
  };
  const { data, error } = await admin
    .from("recurring_cron_runs")
    .select(
      "id,started_at,finished_at,trigger_host,vercel_cron_schedule,processed,paid,failed,skipped,eligible_due,status,error"
    )
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (isMissingCronRunTableError(error.message || "")) {
      return empty;
    }
    throw error;
  }
  const row = (data as RecurringCronRunRow | null) ?? null;
  if (!row) {
    return { ...empty, table_ready: true };
  }
  return {
    table_ready: true,
    last_started_at: normalizeIsoDateTime(row.started_at),
    last_finished_at: normalizeIsoDateTime(row.finished_at),
    last_status: readString(row.status),
    last_processed: typeof row.processed === "number" ? row.processed : null,
    last_paid: typeof row.paid === "number" ? row.paid : null,
    last_failed: typeof row.failed === "number" ? row.failed : null,
    last_skipped: typeof row.skipped === "number" ? row.skipped : null,
    last_eligible_due: typeof row.eligible_due === "number" ? row.eligible_due : null,
    last_error: readString(row.error),
    last_host: readString(row.trigger_host),
    overdue: isMitCronRunOverdue(row.started_at),
  };
}

async function getLatestPaidOrder(admin: AdminClient, mobile: string): Promise<PaidOrderRow | null> {
  const rich = await admin
    .from("parent_payment_orders")
    .select(
      "id,parent_id,mobile_number,status,paid_at,created_at,final_amount_hkd,payment_method,payment_method_label,payment_method_type,payment_method_brand,is_recurring_payment,airwallex_payment_intent_id,airwallex_payment_attempt_id"
    )
    .eq("mobile_number", mobile)
    .eq("status", "paid")
    .order("paid_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (rich.error) {
    const msg = rich.error.message || "";
    if (
      /payment_method_label|payment_method_type|payment_method_brand|is_recurring_payment|airwallex_payment_attempt_id/i.test(
        msg
      )
    ) {
      const fallback = await admin
        .from("parent_payment_orders")
        .select(
          "id,parent_id,mobile_number,status,paid_at,created_at,final_amount_hkd,payment_method,airwallex_payment_intent_id"
        )
        .eq("mobile_number", mobile)
        .eq("status", "paid")
        .order("paid_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (fallback.error) throw fallback.error;
      return (fallback.data as PaidOrderRow | null) ?? null;
    }
    throw rich.error;
  }
  return (rich.data as PaidOrderRow | null) ?? null;
}

async function logAdminPaymentAction({
  admin,
  actionType,
  status,
  adminUser,
  mobile,
  parentId,
  paymentOrderId,
  recurringProfileId,
  message,
  payload,
}: {
  admin: AdminClient;
  actionType: "cancel_future_payment" | "refund_last_payment";
  status: "success" | "failed";
  adminUser: string;
  mobile: string;
  parentId: string | null;
  paymentOrderId: string | null;
  recurringProfileId: string | null;
  message: string | null;
  payload: Record<string, unknown> | null;
}) {
  const { error } = await admin.from("admin_payment_actions").insert({
    action_type: actionType,
    status,
    admin_user: adminUser,
    mobile_number: mobile,
    parent_id: parentId,
    payment_order_id: paymentOrderId,
    recurring_profile_id: recurringProfileId,
    message,
    payload,
  });
  if (error) throw error;
}

async function disablePaymentConsent({
  consentId,
}: {
  consentId: string;
}): Promise<{ disabled: boolean; status: string | null }> {
  const baseUrl = getAirwallexBaseUrl();
  const accessToken = await getAirwallexAccessToken(baseUrl);
  const res = await fetch(
    `${baseUrl}/api/v1/pa/payment_consents/${encodeURIComponent(consentId)}/disable`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ request_id: crypto.randomUUID() }),
      cache: "no-store",
    }
  );
  const body = await readAirwallexApiBody(res);
  if (!res.ok) {
    const code = readString(body.json?.code)?.toLowerCase() || "";
    const message = readString(body.json?.message)?.toLowerCase() || "";
    if (
      code === "invalid_status_for_operation" ||
      message.includes("disabled") ||
      message.includes("cannot be used")
    ) {
      return { disabled: true, status: "DISABLED" };
    }
    throw new Error(
      formatAirwallexError({
        action: "payment_consents/disable",
        status: res.status,
        body,
      })
    );
  }
  return {
    disabled: true,
    status: readString(body.json?.status),
  };
}

async function cancelRecurringLocally({
  admin,
  profileId,
}: {
  admin: AdminClient;
  profileId: string;
}) {
  const { error } = await admin
    .from("parent_recurring_profiles")
    .update({
      status: "cancelled",
      last_order_status: "cancelled",
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", profileId);
  if (error) throw error;
}

async function downgradeParentToFree({
  admin,
  parentId,
}: {
  admin: AdminClient;
  parentId: string;
}) {
  const downgradeAt = new Date(Date.now() - 1000).toISOString();
  const { error } = await admin
    .from("parents")
    .update({
      subscription_tier: "free",
      paid_until: downgradeAt,
    })
    .eq("id", parentId);
  if (error) throw error;
}

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return createClient(url, key);
}

const QUOTA_POOL_ANCHOR_SUBJECT = "Math";
const MOBILE_SHARED_QUOTA_POLICY_VERSION = "mobile-shared-quota-v1";
const BASE_MONTHLY_MOBILE_QUOTA = 200;
const QUOTA_TOPUP_DESCRIPTIONS = new Set(["管理員手動增加", "ADMIN_QUOTA_TOPUP"]);
const QUOTA_USAGE_DESCRIPTIONS = new Set([
  "FREE_TIER_USAGE",
  "ADMIN_QUOTA_USAGE",
  "練習作答扣除",
]);
type QuotaMode = "mobile_shared_pool";

function normalizeQuotaMode(): QuotaMode {
  return "mobile_shared_pool";
}

function getCurrentHktMonthRangeIso() {
  const HKT_OFFSET_MS = 8 * 60 * 60 * 1000;
  const now = new Date();
  const hktNow = new Date(now.getTime() + HKT_OFFSET_MS);
  const year = hktNow.getUTCFullYear();
  const month = hktNow.getUTCMonth();
  const monthStartUtcMs = Date.UTC(year, month, 1) - HKT_OFFSET_MS;
  const nextMonthStartUtcMs = Date.UTC(year, month + 1, 1) - HKT_OFFSET_MS;
  return {
    startIso: new Date(monthStartUtcMs).toISOString(),
    endIso: new Date(nextMonthStartUtcMs).toISOString(),
  };
}

async function computeMobileSharedQuota({
  admin,
  studentIds,
  isPaidTier,
}: {
  admin: AdminClient;
  studentIds: string[];
  isPaidTier: boolean;
}): Promise<{ total: number; topup: number; usage: number }> {
  if (isPaidTier) {
    return { total: -1, topup: 0, usage: 0 };
  }
  if (!studentIds.length) {
    return { total: BASE_MONTHLY_MOBILE_QUOTA, topup: 0, usage: 0 };
  }

  const { startIso, endIso } = getCurrentHktMonthRangeIso();
  const { data: txRows, error: txErr } = await admin
    .from("balance_transactions")
    .select("change_amount,description")
    .in("student_id", studentIds)
    .gte("created_at", startIso)
    .lt("created_at", endIso);
  if (txErr) throw txErr;

  let topup = 0;
  let usage = 0;
  const rows = ((txRows ?? []) as { change_amount: number | null; description: string | null }[]);
  for (const row of rows) {
    const description = String(row.description ?? "").trim();
    const change = Number(row.change_amount ?? 0);
    if (!description || !Number.isFinite(change)) continue;
    if (QUOTA_TOPUP_DESCRIPTIONS.has(description) && change > 0) {
      topup += change;
    }
    if (QUOTA_USAGE_DESCRIPTIONS.has(description) && change < 0) {
      usage += Math.abs(change);
    }
  }
  return {
    total: Math.max(BASE_MONTHLY_MOBILE_QUOTA + topup - usage, 0),
    topup,
    usage,
  };
}

function logAntiMissingMobileSharedQuota(event: string, payload: Record<string, unknown>) {
  console.info(
    `[anti-missing][quota][mobile-shared] ${event} ${JSON.stringify({
      policy_version: MOBILE_SHARED_QUOTA_POLICY_VERSION,
      ...payload,
    })}`
  );
}

export async function POST(req: NextRequest) {
  const adminSession = requireAdminSession(req);
  if (!adminSession) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const adminUser = adminSession.sub || "admin";

  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Set SUPABASE_SERVICE_ROLE_KEY in Vercel" },
      { status: 503 }
    );
  }

  let body: RequestBody;
  try {
    body = (await req.json()) as RequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const action = body.action;
  const payload = body.payload ?? {};
  if (!action) {
    return NextResponse.json({ error: "Missing action" }, { status: 400 });
  }

  if (action === "payment_recurring_monitor_summary") {
    try {
      await triggerDueMitSweep(`admin-${action}`);
    } catch (err) {
      console.error(
        "[anti-missing][payment][mit-cron] admin-sweep-failed",
        JSON.stringify({
          action,
          message: err instanceof Error ? err.message : "unknown",
        })
      );
    }
  }

  try {
    switch (action) {
      case "search_parent": {
        const mobile = String(payload.p_mobile ?? "");
        const { data, error } = await admin.rpc("admin_search_parent", {
          p_mobile: mobile,
        });
        if (error) throw error;
        return NextResponse.json({ data: data ?? null });
      }
      case "parent_students_practice_summary": {
        const mobile = String(payload.mobile_number ?? payload.p_mobile ?? "").trim();
        const requestedMonth = String(payload.month ?? "").trim();
        const monthKey = requestedMonth || getCurrentHktMonthKey();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        if (!isValidMonthKey(monthKey)) {
          return NextResponse.json({ error: "月份格式必須為 YYYY-MM" }, { status: 400 });
        }
        const { startIso, endIso } = getHktMonthRangeIso(monthKey);

        const { data: parentRow, error: parentErr } = await admin
          .from("parents")
          .select("id,mobile_number,parent_name,email")
          .eq("mobile_number", mobile)
          .maybeSingle();
        if (parentErr) throw parentErr;
        if (!parentRow) {
          return NextResponse.json({
            data: {
              found: false,
              month: monthKey,
              students: [],
              summary_rows: [],
            },
          });
        }

        const { data: studentRows, error: studentErr } = await admin
          .from("students")
          .select("id,student_name,grade_level,gender,school_id")
          .eq("parent_id", parentRow.id)
          .order("created_at", { ascending: true })
          .limit(2000);
        if (studentErr) throw studentErr;

        const schoolIdSet = new Set<string>();
        for (const row of studentRows ?? []) {
          const schoolId = readString(row.school_id);
          if (schoolId) schoolIdSet.add(schoolId);
        }

        const schoolMap = new Map<
          string,
          { name_zh: string | null; name_en: string | null; district: string | null }
        >();
        const schoolIds = Array.from(schoolIdSet);
        for (const chunk of chunkArray(schoolIds, 500)) {
          const { data: schoolRows, error: schoolErr } = await admin
            .from("schools")
            .select("id,name_zh,name_en,district")
            .in("id", chunk);
          if (schoolErr) throw schoolErr;
          for (const school of schoolRows ?? []) {
            schoolMap.set(String(school.id), {
              name_zh: readString(school.name_zh),
              name_en: readString(school.name_en),
              district: readString(school.district),
            });
          }
        }

        const students = (studentRows ?? []).map((row) => {
          const schoolId = readString(row.school_id);
          const school = schoolId ? schoolMap.get(schoolId) : null;
          const genderRaw = readString(row.gender)?.toUpperCase() ?? null;
          const genderLabel =
            genderRaw === "M" ? "Boy" : genderRaw === "F" ? "Girl" : null;
          const schoolName = school
            ? school.name_zh || school.name_en || null
            : null;
          return {
            id: String(row.id),
            student_name: readString(row.student_name) || "",
            grade_level: readString(row.grade_level) || "",
            gender: genderRaw,
            gender_label: genderLabel,
            school_id: schoolId,
            school_name: schoolName,
            school_district: school?.district ?? null,
          };
        });

        const studentIds = students.map((row) => row.id).filter(Boolean);
        const sessions: RawPracticeSessionRow[] = [];
        for (const chunk of chunkArray(studentIds, 400)) {
          const richRes = await admin
            .from("quiz_sessions")
            .select("student_id,subject,score,questions_attempted,created_at,hkt_practice_date")
            .in("student_id", chunk)
            .gt("questions_attempted", 0)
            .gte("created_at", startIso)
            .lt("created_at", endIso)
            .order("created_at", { ascending: false })
            .limit(50000);
          if (richRes.error) {
            const richErrMsg = richRes.error.message || "";
            if (/hkt_practice_date|column .* does not exist|42703/i.test(richErrMsg)) {
              const fallbackRes = await admin
                .from("quiz_sessions")
                .select("student_id,subject,score,questions_attempted,created_at")
                .in("student_id", chunk)
                .gt("questions_attempted", 0)
                .gte("created_at", startIso)
                .lt("created_at", endIso)
                .order("created_at", { ascending: false })
                .limit(50000);
              if (fallbackRes.error) throw fallbackRes.error;
              sessions.push(
                ...((fallbackRes.data as RawPracticeSessionRow[] | null) ?? [])
              );
            } else {
              throw richRes.error;
            }
          } else {
            sessions.push(...((richRes.data as RawPracticeSessionRow[] | null) ?? []));
          }
        }
        const summaryRows = buildStudentPracticeSummaryRows(sessions);

        return NextResponse.json({
          data: {
            found: true,
            month: monthKey,
            parent: {
              id: String(parentRow.id),
              mobile_number: String(parentRow.mobile_number || ""),
              parent_name: readString(parentRow.parent_name),
              email: readString(parentRow.email),
            },
            students,
            summary_rows: summaryRows,
          },
        });
      }
      case "grade_level_practice_frequency_summary": {
        const requestedMonth = String(payload.month ?? "").trim();
        const monthKey = requestedMonth || getCurrentHktMonthKey();
        const subjectKey = normalizeGradeSummarySubject(payload.subject);
        if (!isValidMonthKey(monthKey)) {
          return NextResponse.json({ error: "月份格式必須為 YYYY-MM" }, { status: 400 });
        }
        if (!subjectKey) {
          return NextResponse.json(
            { error: "科目必須為 all/Chinese/English/Math" },
            { status: 400 }
          );
        }
        const { startIso, endIso } = getHktMonthRangeIso(monthKey);

        let sessions: RawGradePracticeSessionRow[] = [];
        const richRes = await admin
          .from("quiz_sessions")
          .select("student_id,subject,questions_attempted,time_spent_seconds")
          .gte("created_at", startIso)
          .lt("created_at", endIso)
          .order("created_at", { ascending: false })
          .limit(50000);
        if (richRes.error) {
          const errMsg = richRes.error.message || "";
          if (/time_spent_seconds|column .* does not exist|42703/i.test(errMsg)) {
            const fallbackRes = await admin
              .from("quiz_sessions")
              .select("student_id,subject,questions_attempted")
              .gte("created_at", startIso)
              .lt("created_at", endIso)
              .order("created_at", { ascending: false })
              .limit(50000);
            if (fallbackRes.error) throw fallbackRes.error;
            sessions = ((fallbackRes.data as RawGradePracticeSessionRow[] | null) ?? []).map(
              (row) => ({
                student_id: row.student_id,
                subject: row.subject,
                questions_attempted: row.questions_attempted,
                time_spent_seconds: null,
              })
            );
          } else {
            throw richRes.error;
          }
        } else {
          sessions = (richRes.data as RawGradePracticeSessionRow[] | null) ?? [];
        }

        const filteredSessions =
          subjectKey === "all"
            ? sessions
            : sessions.filter(
                (row) => normalizePracticeSessionSubject(row.subject) === subjectKey
              );

        const studentIdSet = new Set<string>();
        for (const row of filteredSessions) {
          const studentId = String(row.student_id || "").trim();
          if (studentId) studentIdSet.add(studentId);
        }

        const studentGradeMap = new Map<string, string>();
        for (const chunk of chunkArray(Array.from(studentIdSet), 400)) {
          const { data: students, error: studentsErr } = await admin
            .from("students")
            .select("id,grade_level")
            .in("id", chunk);
          if (studentsErr) throw studentsErr;
          for (const student of students ?? []) {
            const id = readString(student.id);
            if (!id) continue;
            studentGradeMap.set(id, readString(student.grade_level) || "未設定年級");
          }
        }

        const rows = buildGradeLevelPracticeFrequencyRows(filteredSessions, studentGradeMap);
        return NextResponse.json({
          data: {
            month: monthKey,
            subject: subjectKey,
            rows,
          },
        });
      }
      case "today_practice_details_summary": {
        const { dayKey, startIso, endIso } = getHktDayRangeIso();

        let sessions: TodayPracticeDetailSessionRow[] = [];
        const richRes = await admin
          .from("quiz_sessions")
          .select("student_id,subject,questions_attempted,created_at,hkt_practice_date")
          .gt("questions_attempted", 0)
          .gte("created_at", startIso)
          .lt("created_at", endIso)
          .order("created_at", { ascending: true })
          .limit(50000);
        if (richRes.error) {
          const richErrMsg = richRes.error.message || "";
          if (/hkt_practice_date|column .* does not exist|42703/i.test(richErrMsg)) {
            const fallbackRes = await admin
              .from("quiz_sessions")
              .select("student_id,subject,questions_attempted,created_at")
              .gt("questions_attempted", 0)
              .gte("created_at", startIso)
              .lt("created_at", endIso)
              .order("created_at", { ascending: true })
              .limit(50000);
            if (fallbackRes.error) throw fallbackRes.error;
            sessions = (fallbackRes.data as TodayPracticeDetailSessionRow[] | null) ?? [];
          } else {
            throw richRes.error;
          }
        } else {
          sessions = (richRes.data as TodayPracticeDetailSessionRow[] | null) ?? [];
        }

        const studentIdSet = new Set<string>();
        for (const row of sessions) {
          const studentId = readString(row.student_id);
          if (studentId) studentIdSet.add(studentId);
        }

        const studentMap = new Map<string, { student_name: string; parent_id: string | null }>();
        for (const chunk of chunkArray(Array.from(studentIdSet), 400)) {
          const { data: students, error: studentsErr } = await admin
            .from("students")
            .select("id,student_name,parent_id")
            .in("id", chunk);
          if (studentsErr) throw studentsErr;
          for (const student of students ?? []) {
            const studentId = readString(student.id);
            if (!studentId) continue;
            studentMap.set(studentId, {
              student_name: readString(student.student_name) || "未命名學生",
              parent_id: readString(student.parent_id),
            });
          }
        }

        const parentIdSet = new Set<string>();
        for (const student of studentMap.values()) {
          if (student.parent_id) parentIdSet.add(student.parent_id);
        }

        const parentMobileById = new Map<string, string>();
        for (const chunk of chunkArray(Array.from(parentIdSet), 400)) {
          const { data: parents, error: parentsErr } = await admin
            .from("parents")
            .select("id,mobile_number")
            .in("id", chunk);
          if (parentsErr) throw parentsErr;
          for (const parent of parents ?? []) {
            const parentId = readString(parent.id);
            if (!parentId) continue;
            parentMobileById.set(parentId, readString(parent.mobile_number) || "—");
          }
        }

        const rows = sessions
          .map((session) => {
            const studentId = readString(session.student_id);
            if (!studentId) return null;
            const student = studentMap.get(studentId);
            if (!student) return null;
            const practiceTime = normalizeIsoDateTime(session.created_at);
            if (!practiceTime) return null;
            const questionsAttempted = Math.max(0, toSafeNumber(session.questions_attempted));
            if (questionsAttempted <= 0) return null;
            return {
              practice_time: practiceTime,
              parent_mobile:
                (student.parent_id ? parentMobileById.get(student.parent_id) : null) || "—",
              student_name: student.student_name,
              subject: normalizePracticeSessionSubject(session.subject),
              questions_attempted: questionsAttempted,
            };
          })
          .filter((row): row is NonNullable<typeof row> => Boolean(row))
          .sort((a, b) => a.practice_time.localeCompare(b.practice_time));

        return NextResponse.json({
          data: {
            day: dayKey,
            rows,
          },
        });
      }
      case "mtd_parent_questions_summary": {
        const monthKey = getCurrentHktMonthKey();
        const { startIso } = getHktMonthRangeIso(monthKey);
        const nowIso = new Date().toISOString();

        type MtdSessionRow = {
          student_id: string;
          questions_attempted: number | null;
        };

        const { data: sessionRows, error: sessionsErr } = await admin
          .from("quiz_sessions")
          .select("student_id,questions_attempted")
          .gt("questions_attempted", 0)
          .gte("created_at", startIso)
          .lt("created_at", nowIso)
          .limit(50000);
        if (sessionsErr) throw sessionsErr;

        const sessions = (sessionRows as MtdSessionRow[] | null) ?? [];
        const studentIdSet = new Set<string>();
        for (const row of sessions) {
          const studentId = readString(row.student_id);
          if (studentId) studentIdSet.add(studentId);
        }

        const studentParentMap = new Map<string, string>();
        for (const chunk of chunkArray(Array.from(studentIdSet), 400)) {
          const { data: students, error: studentsErr } = await admin
            .from("students")
            .select("id,parent_id")
            .in("id", chunk);
          if (studentsErr) throw studentsErr;
          for (const student of students ?? []) {
            const studentId = readString(student.id);
            const parentId = readString(student.parent_id);
            if (!studentId || !parentId) continue;
            studentParentMap.set(studentId, parentId);
          }
        }

        const parentIdSet = new Set<string>();
        for (const parentId of studentParentMap.values()) {
          if (parentId) parentIdSet.add(parentId);
        }

        const parentMobileMap = new Map<string, string>();
        for (const chunk of chunkArray(Array.from(parentIdSet), 400)) {
          const { data: parents, error: parentsErr } = await admin
            .from("parents")
            .select("id,mobile_number")
            .in("id", chunk);
          if (parentsErr) throw parentsErr;
          for (const parent of parents ?? []) {
            const parentId = readString(parent.id);
            if (!parentId) continue;
            parentMobileMap.set(parentId, readString(parent.mobile_number) || "—");
          }
        }

        const totalsByParentMobile = new Map<string, number>();
        for (const row of sessions) {
          const studentId = readString(row.student_id);
          if (!studentId) continue;
          const parentId = studentParentMap.get(studentId);
          if (!parentId) continue;
          const parentMobile = parentMobileMap.get(parentId) || "—";
          const questions = Math.max(0, toSafeNumber(row.questions_attempted));
          if (!questions) continue;
          totalsByParentMobile.set(
            parentMobile,
            (totalsByParentMobile.get(parentMobile) ?? 0) + questions
          );
        }

        const rows = Array.from(totalsByParentMobile.entries())
          .map(([parent_mobile, total_questions]) => ({
            parent_mobile,
            total_questions,
          }))
          .sort(
            (a, b) =>
              b.total_questions - a.total_questions ||
              a.parent_mobile.localeCompare(b.parent_mobile)
          );

        return NextResponse.json({
          data: {
            month: monthKey,
            rows,
          },
        });
      }
      case "get_guoyu_ocr_quota_by_mobile": {
        const mobile = String(payload.p_mobile ?? "").trim();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        const { data, error } = await admin.rpc("admin_get_parent_guoyu_ocr_quota", {
          p_mobile: mobile,
        });
        if (error) {
          const msg = error.message ?? "";
          if (msg.includes("admin_get_parent_guoyu_ocr_quota")) {
            return NextResponse.json(
              { error: "OCR 配額維護 RPC 尚未部署（supabase_guoyu_admin_quota_v2.sql）" },
              { status: 503 }
            );
          }
          throw error;
        }
        return NextResponse.json({ data: data ?? { found: false } });
      }
      case "adjust_guoyu_ocr_quota_by_mobile": {
        const mobile = String(payload.p_mobile ?? "").trim();
        const direction = String(payload.p_direction ?? "").trim();
        const amount = Number(payload.p_amount ?? 0);
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          return NextResponse.json({ error: "請輸入有效數量" }, { status: 400 });
        }
        const { data, error } = await admin.rpc("admin_adjust_parent_guoyu_ocr_quota", {
          p_mobile: mobile,
          p_direction: direction,
          p_amount: amount,
        });
        if (error) {
          const msg = error.message ?? "";
          if (msg.includes("admin_adjust_parent_guoyu_ocr_quota")) {
            return NextResponse.json(
              { error: "OCR 配額維護 RPC 尚未部署（supabase_guoyu_admin_quota_v2.sql）" },
              { status: 503 }
            );
          }
          throw error;
        }
        const row = (data ?? {}) as { ok?: boolean; error?: string };
        if (row.ok === false) {
          if (row.error === "clamp_reject") {
            return NextResponse.json(
              { error: "調整超出允許範圍，請重新查詢後再試" },
              { status: 400 }
            );
          }
          if (row.error === "parent_not_found") {
            return NextResponse.json({ error: "找不到此電話號碼" }, { status: 404 });
          }
          return NextResponse.json({ error: "調整失敗" }, { status: 400 });
        }
        return NextResponse.json({ data });
      }
      case "get_guoyu_tts_quota_by_mobile": {
        const mobile = String(payload.p_mobile ?? "").trim();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        const { data, error } = await admin.rpc("admin_get_parent_guoyu_tts_quota", {
          p_mobile: mobile,
        });
        if (error) {
          const msg = error.message ?? "";
          if (msg.includes("admin_get_parent_guoyu_tts_quota")) {
            return NextResponse.json(
              { error: "TTS 配額維護 RPC 尚未部署（supabase_guoyu_admin_quota_v2.sql）" },
              { status: 503 }
            );
          }
          throw error;
        }
        return NextResponse.json({ data: data ?? { found: false } });
      }
      case "adjust_guoyu_tts_quota_by_mobile": {
        const mobile = String(payload.p_mobile ?? "").trim();
        const direction = String(payload.p_direction ?? "").trim();
        const amount = Number(payload.p_amount ?? 0);
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          return NextResponse.json({ error: "請輸入有效數量" }, { status: 400 });
        }
        const { data, error } = await admin.rpc("admin_adjust_parent_guoyu_tts_quota", {
          p_mobile: mobile,
          p_direction: direction,
          p_amount: amount,
        });
        if (error) {
          const msg = error.message ?? "";
          if (msg.includes("admin_adjust_parent_guoyu_tts_quota")) {
            return NextResponse.json(
              { error: "TTS 配額維護 RPC 尚未部署（supabase_guoyu_admin_quota_v2.sql）" },
              { status: 503 }
            );
          }
          throw error;
        }
        const row = (data ?? {}) as { ok?: boolean; error?: string };
        if (row.ok === false) {
          if (row.error === "clamp_reject") {
            return NextResponse.json(
              { error: "調整超出允許範圍，請重新查詢後再試" },
              { status: 400 }
            );
          }
          if (row.error === "parent_not_found") {
            return NextResponse.json({ error: "找不到此電話號碼" }, { status: 404 });
          }
          return NextResponse.json({ error: "調整失敗" }, { status: 400 });
        }
        return NextResponse.json({ data });
      }
      case "get_zhongwen_xiezuo_quota_by_mobile": {
        const mobile = String(payload.p_mobile ?? "").trim();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        const { data, error } = await admin.rpc("admin_get_parent_zhongwen_xiezuo_quota", {
          p_mobile: mobile,
        });
        if (error) {
          const msg = error.message ?? "";
          if (msg.includes("admin_get_parent_zhongwen_xiezuo_quota")) {
            return NextResponse.json(
              { error: "中文寫作配額維護 RPC 尚未部署（supabase_parent_zhongwen_xiezuo_usage.sql）" },
              { status: 503 }
            );
          }
          throw error;
        }
        return NextResponse.json({ data: data ?? { found: false } });
      }
      case "adjust_zhongwen_xiezuo_quota_by_mobile": {
        const mobile = String(payload.p_mobile ?? "").trim();
        const direction = String(payload.p_direction ?? "").trim();
        const amount = Number(payload.p_amount ?? 0);
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          return NextResponse.json({ error: "請輸入有效數量" }, { status: 400 });
        }
        const { data, error } = await admin.rpc("admin_adjust_parent_zhongwen_xiezuo_quota", {
          p_mobile: mobile,
          p_direction: direction,
          p_amount: amount,
        });
        if (error) {
          const msg = error.message ?? "";
          if (msg.includes("admin_adjust_parent_zhongwen_xiezuo_quota")) {
            return NextResponse.json(
              { error: "中文寫作配額維護 RPC 尚未部署（supabase_parent_zhongwen_xiezuo_usage.sql）" },
              { status: 503 }
            );
          }
          throw error;
        }
        const row = (data ?? {}) as { ok?: boolean; error?: string };
        if (row.ok === false) {
          if (row.error === "clamp_reject") {
            return NextResponse.json(
              { error: "調整超出允許範圍，請重新查詢後再試" },
              { status: 400 }
            );
          }
          if (row.error === "parent_not_found") {
            return NextResponse.json({ error: "找不到此電話號碼" }, { status: 404 });
          }
          return NextResponse.json({ error: "調整失敗" }, { status: 400 });
        }
        return NextResponse.json({ data });
      }
      case "add_quota": {
        const amount = Number(payload.p_amount ?? 0);
        if (!Number.isFinite(amount) || amount <= 0) {
          return NextResponse.json({ error: "p_amount 必須為正整數" }, { status: 400 });
        }
        const mode = normalizeQuotaMode();
        const mobile = String(payload.p_mobile ?? payload.mobile_number ?? "").trim();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }

        const { data: parentRow, error: parentErr } = await admin
          .from("parents")
          .select("id,mobile_number")
          .eq("mobile_number", mobile)
          .maybeSingle();
        if (parentErr) throw parentErr;
        if (!parentRow?.id) {
          return NextResponse.json({ error: "找不到此電話號碼" }, { status: 404 });
        }
        const responseMobile = String(parentRow.mobile_number ?? mobile);
        const { data: studentRows, error: studentErr } = await admin
          .from("students")
          .select("id")
          .eq("parent_id", parentRow.id)
          .limit(2000);
        if (studentErr) throw studentErr;
        const targetStudentIds = (studentRows ?? [])
          .map((row) => String(row.id ?? "").trim())
          .filter(Boolean);
        if (!targetStudentIds.length) {
          return NextResponse.json({ error: "此電話尚未建立學生資料" }, { status: 400 });
        }
        const { data: tierData, error: tierErr } = await admin.rpc("get_parent_tier_status", {
          p_mobile: responseMobile,
        });
        if (tierErr) throw tierErr;
        const isPaidTier = Boolean((tierData as { is_paid?: boolean } | null)?.is_paid);

        const { data: existingRows, error: existingErr } = await admin
          .from("student_balances")
          .select("student_id,subject,remaining_questions")
          .in("student_id", targetStudentIds);
        if (existingErr) throw existingErr;

        const sharedBeforeSummary = await computeMobileSharedQuota({
          admin,
          studentIds: targetStudentIds,
          isPaidTier,
        });
        const sharedTotalBefore = sharedBeforeSummary.total;
        const sortedRows = [...(existingRows ?? [])].sort((a, b) => {
          const diff = Number(b.remaining_questions ?? 0) - Number(a.remaining_questions ?? 0);
          if (diff !== 0) return diff;
          const aStudent = String(a.student_id ?? "");
          const bStudent = String(b.student_id ?? "");
          return aStudent.localeCompare(bStudent);
        });
        const anchorStudentId =
          String(sortedRows[0]?.student_id ?? "").trim() || targetStudentIds[0];
        const anchorSubject = String(sortedRows[0]?.subject ?? "").trim() || QUOTA_POOL_ANCHOR_SUBJECT;

        logAntiMissingMobileSharedQuota("add-quota-mobile-shared-request", {
          mode,
          mobile_number: responseMobile,
          add_amount: amount,
          student_count: targetStudentIds.length,
          anchor_student_id: anchorStudentId,
          anchor_subject: anchorSubject,
          shared_total_before: sharedTotalBefore,
        });

        const { error: addQuotaErr } = await admin.rpc("admin_add_quota", {
          p_student_id: anchorStudentId,
          p_subject: anchorSubject,
          p_amount: amount,
        });
        if (addQuotaErr) throw addQuotaErr;

        const { data: balanceRows, error: balanceErr } = await admin
          .from("student_balances")
          .select("student_id,subject,remaining_questions")
          .in("student_id", targetStudentIds);
        if (balanceErr) throw balanceErr;

        const byStudent = new Map<string, Record<string, number>>();
        for (const targetStudentId of targetStudentIds) {
          byStudent.set(targetStudentId, {});
        }
        for (const row of balanceRows ?? []) {
          const sid = String(row.student_id ?? "").trim();
          const subj = String(row.subject ?? "").trim();
          if (!sid || !subj) continue;
          const remaining = Number(row.remaining_questions ?? 0);
          const bucket = byStudent.get(sid) ?? {};
          bucket[subj] = remaining;
          byStudent.set(sid, bucket);
        }

        const balancesAfter = targetStudentIds.map((targetStudentId) => {
          const bySubject = byStudent.get(targetStudentId) ?? {};
          const totalRemaining = Object.values(bySubject).reduce(
            (sum, remaining) => sum + Number(remaining || 0),
            0
          );
          return {
            student_id: targetStudentId,
            by_subject: bySubject,
            total_remaining: totalRemaining,
          };
        });
        const sharedAfterSummary = await computeMobileSharedQuota({
          admin,
          studentIds: targetStudentIds,
          isPaidTier,
        });
        const sharedTotalAfter = sharedAfterSummary.total;
        logAntiMissingMobileSharedQuota("add-quota-mobile-shared-applied", {
          mode,
          mobile_number: responseMobile,
          add_amount: amount,
          student_count: targetStudentIds.length,
          anchor_student_id: anchorStudentId,
          anchor_subject: anchorSubject,
          shared_total_before: sharedTotalBefore,
          shared_total_after: sharedTotalAfter,
          tier_is_paid: isPaidTier,
          monthly_topped_up_before: sharedBeforeSummary.topup,
          monthly_usage_before: sharedBeforeSummary.usage,
          monthly_topped_up_after: sharedAfterSummary.topup,
          monthly_usage_after: sharedAfterSummary.usage,
        });

        return NextResponse.json({
          data: {
            mode,
            mobile_number: responseMobile,
            student_count: targetStudentIds.length,
            subject_count: 1,
            units_added_total: amount,
            targeted_students: targetStudentIds,
            targeted_subjects: ["MOBILE_SHARED_POOL"],
            balances_after: balancesAfter,
            shared_total_before: sharedTotalBefore,
            shared_total_after: sharedTotalAfter,
            is_paid: isPaidTier,
            pool_anchor_student_id: anchorStudentId,
            pool_anchor_subject: anchorSubject,
          },
        });
      }
      case "delete_parent": {
        const mobile = String(payload.p_mobile ?? "");
        const { data, error } = await admin.rpc("admin_delete_parent", {
          p_mobile: mobile,
        });
        if (error) throw error;
        return NextResponse.json({ data });
      }
      case "get_settings": {
        const { data, error } = await admin.rpc("admin_get_settings");
        if (error) throw error;
        return NextResponse.json({ data: data ?? {} });
      }
      case "set_setting": {
        const key = String(payload.p_key ?? "");
        const value = String(payload.p_value ?? "");
        const { error } = await admin.rpc("admin_set_setting", {
          p_key: key,
          p_value: value,
        });
        if (error) throw error;
        return NextResponse.json({ data: { ok: true } });
      }
      case "set_email_notification": {
        const email = String(payload.p_email ?? "");
        const enabled = Boolean(payload.p_enabled);
        const { data, error } = await admin.rpc("admin_set_email_notification", {
          p_email: email,
          p_enabled: enabled,
        });
        if (error) throw error;
        return NextResponse.json({ data });
      }
      case "search_questions": {
        const query = String(payload.p_query ?? "");
        const { data, error } = await admin.rpc("admin_search_questions", {
          p_query: query,
        });
        if (error) throw error;
        return NextResponse.json({ data: data ?? [] });
      }
      case "update_question": {
        const { error } = await admin.rpc("admin_update_question", {
          p_id: String(payload.p_id ?? ""),
          p_content: payload.p_content,
          p_opt_a: payload.p_opt_a,
          p_opt_b: payload.p_opt_b,
          p_opt_c: payload.p_opt_c,
          p_opt_d: payload.p_opt_d,
          p_correct_answer: payload.p_correct_answer,
          p_explanation: payload.p_explanation,
        });
        if (error) throw error;
        return NextResponse.json({ data: { ok: true } });
      }
      case "pending_questions_list": {
        const { data, error } = await admin.rpc("admin_list_pending_questions", {
          p_grade_level: payload.p_grade_level ?? null,
          p_subject: payload.p_subject ?? null,
          p_batch_key: payload.p_batch_key ?? null,
          p_review_status: payload.p_review_status ?? "pending",
          p_limit: Number(payload.p_limit ?? 100),
          p_offset: Number(payload.p_offset ?? 0),
        });
        if (error) throwPendingQuestionsSetupError(error);
        return NextResponse.json({ data: data ?? { items: [], total: 0 } });
      }
      case "pending_question_get": {
        const { data, error } = await admin.rpc("admin_get_pending_question", {
          p_id: String(payload.p_id ?? ""),
        });
        if (error) throwPendingQuestionsSetupError(error);
        return NextResponse.json({ data: data ?? null });
      }
      case "pending_question_update": {
        const { data, error } = await admin.rpc("admin_update_pending_question", {
          p_id: String(payload.p_id ?? ""),
          p_content: payload.p_content,
          p_opt_a: payload.p_opt_a,
          p_opt_b: payload.p_opt_b,
          p_opt_c: payload.p_opt_c,
          p_opt_d: payload.p_opt_d,
          p_correct_answer: payload.p_correct_answer,
          p_explanation: payload.p_explanation,
          p_question_type: payload.p_question_type ?? null,
        });
        if (error) throwPendingQuestionsSetupError(error);
        return NextResponse.json({ data: data ?? { ok: true } });
      }
      case "pending_questions_bulk_approve": {
        const rawIds = payload.p_ids;
        const pIds = Array.isArray(rawIds) ? rawIds.map((id) => String(id)) : [];
        const { data, error } = await admin.rpc("admin_bulk_approve_pending_questions", {
          p_ids: pIds,
        });
        if (error) throwPendingQuestionsSetupError(error);
        return NextResponse.json({ data: data ?? { approved_count: 0, skipped_count: 0 } });
      }
      case "pending_questions_bulk_reject": {
        const rawIds = payload.p_ids;
        const pIds = Array.isArray(rawIds) ? rawIds.map((id) => String(id)) : [];
        const { data, error } = await admin.rpc("admin_bulk_reject_pending_questions", {
          p_ids: pIds,
        });
        if (error) throwPendingQuestionsSetupError(error);
        return NextResponse.json({ data: data ?? { rejected_count: 0, skipped_count: 0 } });
      }
      case "pending_batch_insert": {
        const { data, error } = await admin.rpc("admin_pending_batch_insert", {
          p_batch_key: String(payload.p_batch_key ?? ""),
          p_grade_level: String(payload.p_grade_level ?? ""),
          p_subject: String(payload.p_subject ?? ""),
          p_requested_pdf_seed_count: Number(payload.p_requested_pdf_seed_count ?? 0),
          p_requested_ai_seed_count: Number(payload.p_requested_ai_seed_count ?? 0),
          p_requested_new_question_count: Number(payload.p_requested_new_question_count ?? 0),
          p_actual_pdf_seed_count:
            payload.p_actual_pdf_seed_count === undefined || payload.p_actual_pdf_seed_count === null
              ? null
              : Number(payload.p_actual_pdf_seed_count),
          p_actual_ai_seed_count:
            payload.p_actual_ai_seed_count === undefined || payload.p_actual_ai_seed_count === null
              ? null
              : Number(payload.p_actual_ai_seed_count),
          p_type_mix_plan: payload.p_type_mix_plan ?? null,
          p_question_key_prefix: String(payload.p_question_key_prefix ?? "GEN261-"),
          p_questions: payload.p_questions ?? [],
        });
        if (error) throwPendingQuestionsSetupError(error);
        return NextResponse.json({ data: data ?? { inserted_count: 0 } });
      }
      case "discount_code_list": {
        const q = String(payload.q ?? "").trim();
        let query = admin
          .from("discount_codes")
          .select("id,code,discount_percent,salesperson,is_active,created_at")
          .order("created_at", { ascending: false })
          .limit(500);
        if (q) {
          const safeQ = q.replace(/,/g, " ");
          query = query.or(`code.ilike.%${safeQ}%,salesperson.ilike.%${safeQ}%`);
        }
        const { data, error } = await query;
        if (error) throw error;
        return NextResponse.json({ data: data ?? [] });
      }
      case "discount_code_create": {
        const code = String(payload.code ?? "").trim().toUpperCase();
        const discountPercent = Number(payload.discount_percent ?? 0);
        const salesperson = String(payload.salesperson ?? "").trim();
        const isActive = payload.is_active === undefined ? true : Boolean(payload.is_active);
        const createdAt = normalizeIsoDateTime(payload.created_at);

        if (!DISCOUNT_CODE_RE.test(code)) {
          return NextResponse.json({ error: "折扣碼必須為 6 位英數字" }, { status: 400 });
        }
        if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
          return NextResponse.json({ error: "折扣百分比必須介乎 0 至 100" }, { status: 400 });
        }
        if (!salesperson) {
          return NextResponse.json({ error: "請輸入業務員名稱" }, { status: 400 });
        }
        if (payload.created_at !== undefined && payload.created_at !== null && !createdAt) {
          return NextResponse.json({ error: "建立時間格式無效" }, { status: 400 });
        }

        const insertPayload: Record<string, unknown> = {
          code,
          discount_percent: discountPercent,
          salesperson,
          is_active: isActive,
        };
        if (createdAt) insertPayload.created_at = createdAt;

        const { data, error } = await admin
          .from("discount_codes")
          .insert(insertPayload)
          .select("id,code,discount_percent,salesperson,is_active,created_at")
          .single();
        if (error) throw error;
        return NextResponse.json({ data });
      }
      case "discount_code_update": {
        const id = String(payload.id ?? "").trim();
        const code = String(payload.code ?? "").trim().toUpperCase();
        const discountPercent = Number(payload.discount_percent ?? 0);
        const salesperson = String(payload.salesperson ?? "").trim();
        const isActive = payload.is_active === undefined ? true : Boolean(payload.is_active);
        const createdAt = normalizeIsoDateTime(payload.created_at);

        if (!id) {
          return NextResponse.json({ error: "缺少折扣碼 ID" }, { status: 400 });
        }
        if (!DISCOUNT_CODE_RE.test(code)) {
          return NextResponse.json({ error: "折扣碼必須為 6 位英數字" }, { status: 400 });
        }
        if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
          return NextResponse.json({ error: "折扣百分比必須介乎 0 至 100" }, { status: 400 });
        }
        if (!salesperson) {
          return NextResponse.json({ error: "請輸入業務員名稱" }, { status: 400 });
        }
        if (payload.created_at !== undefined && payload.created_at !== null && !createdAt) {
          return NextResponse.json({ error: "建立時間格式無效" }, { status: 400 });
        }

        const updatePayload: Record<string, unknown> = {
          code,
          discount_percent: discountPercent,
          salesperson,
          is_active: isActive,
        };
        if (createdAt) updatePayload.created_at = createdAt;

        const { data, error } = await admin
          .from("discount_codes")
          .update(updatePayload)
          .eq("id", id)
          .select("id,code,discount_percent,salesperson,is_active,created_at")
          .single();
        if (error) throw error;
        return NextResponse.json({ data });
      }
      case "discount_code_delete": {
        const id = String(payload.id ?? "").trim();
        if (!id) {
          return NextResponse.json({ error: "缺少折扣碼 ID" }, { status: 400 });
        }
        const { error } = await admin.from("discount_codes").delete().eq("id", id);
        if (error) throw error;
        return NextResponse.json({ data: { ok: true } });
      }
      case "discount_code_usage_summary": {
        const month = String(payload.month ?? "").trim();
        const salespersonFilter = String(payload.salesperson ?? "").trim().toLowerCase();
        if (month && !/^\d{4}-\d{2}$/.test(month)) {
          return NextResponse.json({ error: "月份格式必須為 YYYY-MM" }, { status: 400 });
        }

        let usageQuery = admin
          .from("parent_payment_orders")
          .select(
            "id,created_at,paid_at,mobile_number,merchant_order_id,status,payment_method,discount_code,discount_percent,amount_hkd,final_amount_hkd"
          )
          .not("discount_code", "is", null)
          .neq("discount_code", "")
          .order("created_at", { ascending: false })
          .limit(10000);

        if (month) {
          const [y, m] = month.split("-").map((v) => Number(v));
          const start = new Date(Date.UTC(y, m - 1, 1));
          const end = new Date(Date.UTC(y, m, 1));
          usageQuery = usageQuery.gte("created_at", start.toISOString()).lt("created_at", end.toISOString());
        }

        const { data: usageRows, error: usageError } = await usageQuery;
        if (usageError) throw usageError;

        const { data: discountRows, error: discountError } = await admin
          .from("discount_codes")
          .select("code,salesperson");
        if (discountError) throw discountError;

        const salespersonByCode = new Map<string, string>();
        for (const row of discountRows ?? []) {
          salespersonByCode.set(String(row.code ?? "").toUpperCase(), String(row.salesperson ?? "").trim());
        }

        type UsageRecord = {
          id: string;
          usage_date: string;
          usage_month: string;
          created_at: string;
          paid_at: string | null;
          discount_code: string;
          salesperson: string | null;
          discount_percent: number;
          amount_hkd: number;
          final_amount_hkd: number;
          discount_amount_hkd: number;
          status: string;
          mobile_number: string;
          merchant_order_id: string;
          payment_method: string | null;
        };

        const records: UsageRecord[] = [];
        for (const row of usageRows ?? []) {
          const discountCode = String(row.discount_code ?? "").trim().toUpperCase();
          if (!discountCode) continue;
          const createdAtRaw = String(row.created_at ?? "");
          const createdAt = normalizeIsoDateTime(createdAtRaw);
          if (!createdAt) continue;
          const salesperson = salespersonByCode.get(discountCode) ?? null;
          if (salespersonFilter && (salesperson || "").toLowerCase() !== salespersonFilter) {
            continue;
          }
          const amount = Number(row.amount_hkd ?? 0);
          const finalAmount = Number(row.final_amount_hkd ?? 0);
          records.push({
            id: String(row.id ?? ""),
            usage_date: createdAt.slice(0, 10),
            usage_month: createdAt.slice(0, 7),
            created_at: createdAt,
            paid_at: normalizeIsoDateTime(row.paid_at),
            discount_code: discountCode,
            salesperson,
            discount_percent: Number(row.discount_percent ?? 0),
            amount_hkd: amount,
            final_amount_hkd: finalAmount,
            discount_amount_hkd: Math.max(amount - finalAmount, 0),
            status: String(row.status ?? ""),
            mobile_number: String(row.mobile_number ?? ""),
            merchant_order_id: String(row.merchant_order_id ?? ""),
            payment_method:
              row.payment_method === null || row.payment_method === undefined
                ? null
                : String(row.payment_method),
          });
        }

        const summaryMap = new Map<
          string,
          {
            usage_month: string;
            salesperson: string;
            usage_count: number;
            paid_count: number;
            gross_amount_hkd: number;
            final_amount_hkd: number;
            discount_amount_hkd: number;
          }
        >();
        for (const rec of records) {
          const salesperson = rec.salesperson || "未分配";
          const key = `${rec.usage_month}__${salesperson}`;
          const prev = summaryMap.get(key) ?? {
            usage_month: rec.usage_month,
            salesperson,
            usage_count: 0,
            paid_count: 0,
            gross_amount_hkd: 0,
            final_amount_hkd: 0,
            discount_amount_hkd: 0,
          };
          prev.usage_count += 1;
          const isPaid = rec.status.trim().toLowerCase() === "paid";
          if (isPaid) {
            prev.paid_count += 1;
            // Monetary totals should reflect successful payments only.
            prev.gross_amount_hkd += rec.amount_hkd;
            prev.final_amount_hkd += rec.final_amount_hkd;
            prev.discount_amount_hkd += rec.discount_amount_hkd;
          }
          summaryMap.set(key, prev);
        }

        const summary = Array.from(summaryMap.values()).sort((a, b) => {
          if (a.usage_month === b.usage_month) return a.salesperson.localeCompare(b.salesperson);
          return a.usage_month < b.usage_month ? 1 : -1;
        });

        const salespersons = Array.from(
          new Set(records.map((r) => r.salesperson).filter((v): v is string => Boolean(v && v.trim())))
        ).sort((a, b) => a.localeCompare(b));

        return NextResponse.json({
          data: {
            summary,
            records,
            salespersons,
          },
        });
      }
      case "tutor_referral_code_create": {
        await ensureTutorReferralTables(admin);
        const referralAdmin = asReferralAdminClient(admin);
        const code = String(payload.code ?? "").trim();
        const tutorName = String(payload.tutor_name ?? "").trim();
        const tutorMobile = String(payload.tutor_mobile ?? "").trim();
        const tutorEmailRaw = String(payload.tutor_email ?? "").trim();
        const tutorEmail = tutorEmailRaw ? tutorEmailRaw.toLowerCase() : null;
        const initialPassword = String(payload.initial_password ?? "");
        const createdAt = normalizeIsoDateTime(payload.created_at);

        if (!TUTOR_REFERRAL_CODE_RE.test(code)) {
          return NextResponse.json({ error: "教師編號必須為 6 位數字" }, { status: 400 });
        }
        if (!tutorName) {
          return NextResponse.json({ error: "請輸入教師名稱" }, { status: 400 });
        }
        if (!TUTOR_REFERRAL_MOBILE_RE.test(tutorMobile)) {
          return NextResponse.json({ error: "請輸入 8 位數字教師手機" }, { status: 400 });
        }
        if (tutorEmail && !TUTOR_REFERRAL_EMAIL_RE.test(tutorEmail)) {
          return NextResponse.json({ error: "教師電郵格式不正確" }, { status: 400 });
        }
        const passwordError = tutorPasswordError(initialPassword);
        if (passwordError) {
          return NextResponse.json({ error: passwordError }, { status: 400 });
        }
        if (payload.created_at !== undefined && payload.created_at !== null && !createdAt) {
          return NextResponse.json({ error: "建立時間格式無效" }, { status: 400 });
        }

        const insertPayload: ReferralDb["public"]["Tables"]["tutor_referral_codes"]["Insert"] = {
          code,
          tutor_name: tutorName,
          tutor_mobile: tutorMobile,
          tutor_email: tutorEmail,
          usage_limit: ADMIN_ASSIGNED_USAGE_LIMIT,
          current_uses: 0,
          is_active: true,
          registration_source: "admin",
        };
        if (createdAt) insertPayload.created_at = createdAt;

        const { data, error } = await referralAdmin
          .from("tutor_referral_codes")
          .insert(insertPayload)
          .select("id,code,tutor_name,tutor_mobile,tutor_email,usage_limit,current_uses,is_active,registration_source,created_at")
          .single();
        if (error) {
          if (/registration_source/i.test(error.message || "")) {
            throw new Error(TUTOR_SELF_REGISTRATION_HINT);
          }
          if (isMissingTutorReferralTableError(error.message || "")) {
            throw new Error(TUTOR_REFERRAL_TABLE_HINT);
          }
          if (/uq_tutor_referral_codes_active_email|tutor_email/i.test(error.message || "")) {
            return NextResponse.json({ error: "此教師電郵已有啟用中的教師編號" }, { status: 409 });
          }
          if (/uq_tutor_referral_codes_active_mobile|tutor_mobile/i.test(error.message || "")) {
            return NextResponse.json({ error: "此教師手機已有啟用中的教師編號" }, { status: 409 });
          }
          if (/duplicate key|unique/i.test(error.message || "")) {
            return NextResponse.json({ error: "教師編號已存在" }, { status: 409 });
          }
          throw error;
        }
        try {
          await provisionTutorPortalAccount({
            codeId: String(data.id),
            code,
            password: initialPassword,
          });
        } catch (accountError) {
          await referralAdmin.from("tutor_referral_codes").delete().eq("id", data.id);
          const accountMessage = accountError instanceof Error ? accountError.message : "";
          if (isMissingTutorPortalTableError(accountMessage)) {
            throw new Error(TUTOR_PORTAL_TABLE_HINT);
          }
          throw accountError;
        }
        return NextResponse.json({ data });
      }
      case "tutor_referral_code_summary": {
        await ensureTutorReferralTables(admin);
        const referralAdmin = asReferralAdminClient(admin);
        const q = String(payload.q ?? "").trim();

        let query = referralAdmin
          .from("tutor_referral_codes")
          .select("id,code,tutor_name,tutor_mobile,tutor_email,usage_limit,current_uses,is_active,registration_source,created_at")
          .order("created_at", { ascending: false })
          .limit(1000);
        if (q) {
          const safeQ = q.replace(/,/g, " ");
          query = query.or(
            `code.ilike.%${safeQ}%,tutor_name.ilike.%${safeQ}%,tutor_mobile.ilike.%${safeQ}%,tutor_email.ilike.%${safeQ}%`
          );
        }
        const { data: codes, error: codesErr } = await query;
        if (codesErr) {
          if (isMissingTutorReferralTableError(codesErr.message || "")) {
            throw new Error(TUTOR_REFERRAL_TABLE_HINT);
          }
          throw codesErr;
        }

        return NextResponse.json({
          data:
            (codes ?? []).map((row) => ({
              id: String(row.id ?? ""),
              code: String(row.code ?? ""),
              tutor_name: String(row.tutor_name ?? ""),
              tutor_mobile: readString(row.tutor_mobile),
              tutor_email: readString(row.tutor_email),
              usage_limit: Number(row.usage_limit ?? 50),
              current_uses: Number(row.current_uses ?? 0),
              is_active: Boolean(row.is_active),
              registration_source: String(row.registration_source ?? "admin"),
              created_at: normalizeIsoDateTime(row.created_at) || "",
            })) ?? [],
        });
      }
      case "tutor_referral_code_usage_details": {
        await ensureTutorReferralTables(admin);
        const referralAdmin = asReferralAdminClient(admin);
        const code = String(payload.code ?? "").trim();
        if (!TUTOR_REFERRAL_CODE_RE.test(code)) {
          return NextResponse.json({ error: "教師編號必須為 6 位數字" }, { status: 400 });
        }

        const { data: codeRow, error: codeErr } = await referralAdmin
          .from("tutor_referral_codes")
          .select("id,code,tutor_name,tutor_mobile,tutor_email,usage_limit,current_uses,is_active,created_at")
          .eq("code", code)
          .maybeSingle();
        if (codeErr) {
          if (isMissingTutorReferralTableError(codeErr.message || "")) {
            throw new Error(TUTOR_REFERRAL_TABLE_HINT);
          }
          throw codeErr;
        }
        if (!codeRow) {
          return NextResponse.json({
            data: {
              found: false,
              code: null,
              rows: [],
            },
          });
        }

        const { data: usageRows, error: usageErr } = await referralAdmin
          .from("tutor_referral_usages")
          .select("id,used_at,mobile_number,parent_id")
          .eq("code_id", String(codeRow.id))
          .order("used_at", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(10000);
        if (usageErr) {
          if (isMissingTutorReferralTableError(usageErr.message || "")) {
            throw new Error(TUTOR_REFERRAL_TABLE_HINT);
          }
          throw usageErr;
        }

        const usedMobiles = Array.from(
          new Set((usageRows ?? []).map((row) => String(row.mobile_number ?? "").trim()).filter(Boolean))
        );
        const parentStatusByMobile = new Map<string, "free" | "paid">();
        const nowMs = Date.now();
        for (const chunk of chunkArray(usedMobiles, 500)) {
          const { data: parentRows, error: parentErr } = await admin
            .from("parents")
            .select("mobile_number,subscription_tier,paid_until")
            .in("mobile_number", chunk)
            .limit(10000);
          if (parentErr) throw parentErr;
          for (const parentRow of parentRows ?? []) {
            const mobileNumber = String(parentRow.mobile_number ?? "").trim();
            if (!mobileNumber) continue;
            const tier = String(parentRow.subscription_tier ?? "").trim().toLowerCase();
            const paidUntilIso = normalizeIsoDateTime(parentRow.paid_until);
            const isPaid =
              paidUntilIso !== null
                ? new Date(paidUntilIso).getTime() >= nowMs
                : tier === "paid";
            parentStatusByMobile.set(mobileNumber, isPaid ? "paid" : "free");
          }
        }

        return NextResponse.json({
          data: {
            found: true,
            code: {
              id: String(codeRow.id),
              code: String(codeRow.code ?? ""),
              tutor_name: String(codeRow.tutor_name ?? ""),
              tutor_mobile: readString(codeRow.tutor_mobile),
              tutor_email: readString(codeRow.tutor_email),
              usage_limit: Number(codeRow.usage_limit ?? 50),
              current_uses: Number(codeRow.current_uses ?? 0),
              is_active: Boolean(codeRow.is_active),
              created_at: normalizeIsoDateTime(codeRow.created_at) || "",
            },
            rows: (usageRows ?? []).map((row) => ({
              id: String(row.id ?? ""),
              used_at: normalizeIsoDateTime(row.used_at) || "",
              mobile_number: String(row.mobile_number ?? ""),
              parent_id: readString(row.parent_id),
              parent_status:
                parentStatusByMobile.get(String(row.mobile_number ?? "").trim()) ?? "free",
            })),
          },
        });
      }
      case "tutor_referral_password_reset": {
        await ensureTutorReferralTables(admin);
        const code = String(payload.code ?? "").trim();
        if (!TUTOR_REFERRAL_CODE_RE.test(code)) {
          return NextResponse.json({ error: "教師編號必須為 6 位數字" }, { status: 400 });
        }
        try {
          const result = await resetTutorPasswordByCodeForAdmin({ code });
          if (!result.ok) {
            return NextResponse.json({ error: result.error }, { status: result.status });
          }
          return NextResponse.json({
            data: {
              code: result.code,
              tutor_name: result.tutorName,
              is_active: result.isActiveCode,
              reset_password: "123456",
              must_change_password: true,
              message: "已重設此教師編號密碼為 123456，下次登入需先更新密碼。",
            },
          });
        } catch (error) {
          const errMsg = error instanceof Error ? error.message : "";
          if (isMissingTutorPortalTableError(errMsg)) {
            throw new Error(TUTOR_PORTAL_TABLE_HINT);
          }
          throw error;
        }
      }
      case "payment_status_enquiry": {
        const mobile = String(payload.mobile_number ?? payload.p_mobile ?? "").trim();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }

        const parent = await getParentByMobile(admin, mobile);

        if (!parent) {
          return NextResponse.json({ data: { found: false } });
        }

        const paidUntilIso = normalizeIsoDateTime(parent.paid_until);
        const isPaidNow =
          paidUntilIso !== null && new Date(paidUntilIso).getTime() >= Date.now();

        let recurringProfile = await getRecurringProfileByMobile(admin, mobile);

        const now = new Date();
        const historyStartIso = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)
        ).toISOString();

        let paidOrders: PaidOrderRow[] = [];
        const richOrdersRes = await admin
          .from("parent_payment_orders")
          .select(
            "id,parent_id,mobile_number,status,paid_at,created_at,final_amount_hkd,payment_method,payment_method_label,payment_method_type,payment_method_brand,is_recurring_payment,airwallex_payment_intent_id,airwallex_payment_attempt_id"
          )
          .eq("mobile_number", mobile)
          .eq("status", "paid")
          .gte("created_at", historyStartIso)
          .order("paid_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false })
          .limit(500);
        if (richOrdersRes.error) {
          const ordersErrMsg = richOrdersRes.error.message || "";
          if (
            /payment_method_label|payment_method_type|payment_method_brand|is_recurring_payment/i.test(
              ordersErrMsg
            )
          ) {
            const fallbackOrdersRes = await admin
              .from("parent_payment_orders")
              .select(
                "id,parent_id,mobile_number,status,paid_at,created_at,final_amount_hkd,payment_method,airwallex_payment_intent_id"
              )
              .eq("mobile_number", mobile)
              .eq("status", "paid")
              .gte("created_at", historyStartIso)
              .order("paid_at", { ascending: false, nullsFirst: false })
              .order("created_at", { ascending: false })
              .limit(500);
            if (fallbackOrdersRes.error) throw fallbackOrdersRes.error;
            paidOrders = (fallbackOrdersRes.data as PaidOrderRow[] | null) ?? [];
          } else {
            throw richOrdersRes.error;
          }
        } else {
          paidOrders = (richOrdersRes.data as PaidOrderRow[] | null) ?? [];
        }

        const latestPaidOrder = paidOrders[0] ?? null;

        // Repair incomplete MIT linkage when admin looks up this parent.
        const linkageReadyNow = Boolean(
          recurringProfile?.airwallex_payment_consent_id &&
            recurringProfile?.airwallex_payment_method_id &&
            recurringProfile?.payment_method_type
        );
        const repairIntentId = readString(latestPaidOrder?.airwallex_payment_intent_id);
        const latestOrderIsOneoff = latestPaidOrder?.is_recurring_payment === false;
        if (isPaidNow && !linkageReadyNow && repairIntentId && !latestOrderIsOneoff) {
          await finalizePaymentByIntent({
            supabaseAdmin: admin,
            paymentIntentId: repairIntentId,
            merchantOrderId: null,
            paid: true,
            paymentAttemptId: readString(latestPaidOrder?.airwallex_payment_attempt_id),
            rawPayload: {
              source: "admin_payment_status_enquiry_repair",
              mobile_number: mobile,
            },
          });
          recurringProfile = await getRecurringProfileByMobile(admin, mobile);
        }

        const recurringStatus = recurringProfile?.status
          ? String(recurringProfile.status).toLowerCase()
          : null;
        const isRecurringFromProfile =
          recurringStatus !== null && RECURRING_ACTIVE_STATUSES.has(recurringStatus);
        const isRecurringFromLatestOrder = Boolean(latestPaidOrder?.is_recurring_payment);
        const isRecurring = isRecurringFromProfile || isRecurringFromLatestOrder;

        const billedByMonth = buildLast12MonthsTemplate(now);
        const monthLookup = new Map(billedByMonth.map((row) => [row.month, row]));
        for (const row of paidOrders) {
          const timeIso =
            normalizeIsoDateTime(row.paid_at) || normalizeIsoDateTime(row.created_at);
          const monthKey = toMonthKey(timeIso);
          if (!monthKey) continue;
          const bucket = monthLookup.get(monthKey);
          if (!bucket) continue;
          bucket.amount_hkd = Math.round((bucket.amount_hkd + toSafeNumber(row.final_amount_hkd)) * 100) / 100;
          bucket.paid_count += 1;
        }

        const billedTotal = Math.round(
          billedByMonth.reduce((sum, row) => sum + row.amount_hkd, 0) * 100
        ) / 100;
        const paymentMethod = formatPaymentMethodDisplay({
          methodLabel:
            recurringProfile?.payment_method_label ?? latestPaidOrder?.payment_method_label ?? null,
          methodType:
            recurringProfile?.payment_method_type ?? latestPaidOrder?.payment_method_type ?? null,
          methodBrand:
            recurringProfile?.payment_method_brand ?? latestPaidOrder?.payment_method_brand ?? null,
          fallback: latestPaidOrder?.payment_method ?? null,
        });

        let latestRefund: {
          status: string | null;
          amount_hkd: number;
          created_at: string | null;
          airwallex_refund_id: string | null;
        } | null = null;
        if (latestPaidOrder?.id) {
          const { data: refundData, error: refundErr } = await admin
            .from("parent_payment_refunds")
            .select("status,amount_hkd,created_at,airwallex_refund_id")
            .eq("payment_order_id", latestPaidOrder.id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (refundErr) {
            if (!isMissingPaymentOpsTableError(refundErr.message)) {
              throw refundErr;
            }
          } else if (refundData) {
            latestRefund = {
              status: readString(refundData.status),
              amount_hkd: toSafeNumber(refundData.amount_hkd),
              created_at: normalizeIsoDateTime(refundData.created_at),
              airwallex_refund_id: readString(refundData.airwallex_refund_id),
            };
          }
        }

        const consentCaptured = Boolean(recurringProfile?.airwallex_payment_consent_id);
        const recurringLinkageReady = Boolean(
          recurringProfile?.airwallex_payment_consent_id &&
            recurringProfile?.airwallex_payment_method_id &&
            recurringProfile?.payment_method_type
        );

        return NextResponse.json({
          data: {
            found: true,
            parent: {
              id: parent.id,
              mobile_number: parent.mobile_number,
              parent_name: parent.parent_name,
              tier: isPaidNow ? "paid" : "free",
              is_paid: isPaidNow,
              paid_started_at: normalizeIsoDateTime(parent.paid_started_at),
              paid_until: paidUntilIso,
              hk_wallet_oneoff_enabled: parent.hk_wallet_oneoff_enabled === true,
            },
            recurring: {
              consent_captured: consentCaptured,
              recurring_linkage_ready: recurringLinkageReady,
              recurring_status: recurringStatus,
              payment_method: paymentMethod,
              is_recurring: isRecurring,
              next_charge_at: normalizeIsoDateTime(recurringProfile?.next_charge_at),
              last_error: readString(recurringProfile?.last_error),
            },
            payment: isPaidNow
              ? {
                  current_payment_start_date: normalizeIsoDateTime(parent.paid_started_at),
                  current_payment_end_date: paidUntilIso,
                  payment_method: paymentMethod,
                  is_recurring: isRecurring,
                  recurring_status: recurringStatus,
                  consent_captured: consentCaptured,
                  recurring_linkage_ready: recurringLinkageReady,
                  billed_last_12_months_total_hkd: billedTotal,
                  billed_last_12_months_by_month: billedByMonth,
                  latest_paid_order: latestPaidOrder
                    ? {
                        id: latestPaidOrder.id,
                        paid_at:
                          normalizeIsoDateTime(latestPaidOrder.paid_at) ||
                          normalizeIsoDateTime(latestPaidOrder.created_at),
                        amount_hkd: toSafeNumber(latestPaidOrder.final_amount_hkd),
                        payment_method: paymentMethod,
                      }
                    : null,
                  latest_refund: latestRefund,
                }
              : null,
          },
        });
      }
      case "payment_recurring_monitor_summary": {
        const requestedMonth = String(payload.month ?? "").trim();
        const monthKey = requestedMonth || getCurrentHktMonthKey();
        if (!isValidMonthKey(monthKey)) {
          return NextResponse.json({ error: "月份格式必須為 YYYY-MM" }, { status: 400 });
        }
        const { startIso, endIso } = getHktMonthRangeIso(monthKey);
        const { dayKey, startIso: dayStartIso, endIso: dayEndIso } = getHktDayRangeIso();
        const nowIso = new Date().toISOString();

        const { data: paidParents, error: paidParentsErr } = await admin
          .from("parents")
          .select("id,mobile_number,parent_name,paid_until")
          .not("paid_until", "is", null)
          .gte("paid_until", nowIso)
          .not("mobile_number", "like", "9999%")
          .order("paid_until", { ascending: true })
          .limit(20000);
        if (paidParentsErr) throw paidParentsErr;

        const normalizedParents = (paidParents ?? [])
          .map((row) => ({
            parent_id: String(row.id),
            mobile_number: String(row.mobile_number || "").trim(),
            parent_name:
              row.parent_name === null || row.parent_name === undefined
                ? null
                : String(row.parent_name),
            paid_until: normalizeIsoDateTime(row.paid_until),
          }))
          .filter((row) => Boolean(row.mobile_number && row.paid_until));

        const paidMobiles = normalizedParents.map((row) => row.mobile_number);
        const recurringByMobile = new Map<string, RecurringProfileRow>();
        const monthOrdersByMobile = new Map<string, RecurringMonitorOrderRow[]>();
        const dayOrdersByMobile = new Map<string, RecurringMonitorOrderRow[]>();

        for (const chunk of chunkArray(paidMobiles, 500)) {
          const recurringRes = await admin
            .from("parent_recurring_profiles")
            .select(
              "id,parent_id,mobile_number,status,airwallex_payment_consent_id,airwallex_payment_method_id,payment_method_label,payment_method_type,payment_method_brand,next_charge_at,last_charged_at,last_order_status,last_error"
            )
            .in("mobile_number", chunk);
          if (recurringRes.error) {
            const recurringErrMsg = recurringRes.error.message || "";
            if (!/parent_recurring_profiles|42P01|does not exist/i.test(recurringErrMsg)) {
              throw recurringRes.error;
            }
          } else {
            for (const profile of (recurringRes.data as RecurringProfileRow[] | null) ?? []) {
              const mobile = String(profile.mobile_number || "").trim();
              if (!mobile) continue;
              recurringByMobile.set(mobile, profile);
            }
          }

          let monthOrders: RecurringMonitorOrderRow[] = [];
          const richOrdersRes = await admin
            .from("parent_payment_orders")
            .select(
              "id,mobile_number,status,created_at,paid_at,merchant_order_id,airwallex_payment_intent_id,is_recurring_payment,payment_method,final_amount_hkd"
            )
            .in("mobile_number", chunk)
            .gte("created_at", startIso)
            .lt("created_at", endIso)
            .order("created_at", { ascending: false })
            .limit(20000);
          if (richOrdersRes.error) {
            const ordersErrMsg = richOrdersRes.error.message || "";
            if (/is_recurring_payment/i.test(ordersErrMsg)) {
              const fallbackOrdersRes = await admin
                .from("parent_payment_orders")
                .select("id,mobile_number,status,created_at,paid_at,merchant_order_id,airwallex_payment_intent_id,payment_method,final_amount_hkd")
                .in("mobile_number", chunk)
                .gte("created_at", startIso)
                .lt("created_at", endIso)
                .eq("payment_method", "recurring_auto_charge")
                .order("created_at", { ascending: false })
                .limit(20000);
              if (fallbackOrdersRes.error) throw fallbackOrdersRes.error;
              monthOrders = (fallbackOrdersRes.data as RecurringMonitorOrderRow[] | null) ?? [];
            } else {
              throw richOrdersRes.error;
            }
          } else {
            // Keep all paid recurring-tagged orders for repair candidates.
            // MIT metrics below only count cron auto-charges (recurring_auto_charge).
            monthOrders = ((richOrdersRes.data as RecurringMonitorOrderRow[] | null) ?? []).filter((row) => {
              if (row.is_recurring_payment === true) return true;
              return String(row.payment_method || "").trim().toLowerCase() === "recurring_auto_charge";
            });
          }

          for (const order of monthOrders) {
            const mobile = String(order.mobile_number || "").trim();
            if (!mobile) continue;
            const rows = monthOrdersByMobile.get(mobile) ?? [];
            rows.push(order);
            monthOrdersByMobile.set(mobile, rows);
          }

          let dayOrders: RecurringMonitorOrderRow[] = [];
          const richDayOrdersRes = await admin
            .from("parent_payment_orders")
            .select(
              "id,mobile_number,status,created_at,paid_at,merchant_order_id,airwallex_payment_intent_id,is_recurring_payment,payment_method,final_amount_hkd"
            )
            .in("mobile_number", chunk)
            .gte("created_at", dayStartIso)
            .lt("created_at", dayEndIso)
            .order("created_at", { ascending: false })
            .limit(20000);
          if (richDayOrdersRes.error) {
            const ordersErrMsg = richDayOrdersRes.error.message || "";
            if (/is_recurring_payment/i.test(ordersErrMsg)) {
              const fallbackDayOrdersRes = await admin
                .from("parent_payment_orders")
                .select("id,mobile_number,status,created_at,paid_at,merchant_order_id,airwallex_payment_intent_id,payment_method,final_amount_hkd")
                .in("mobile_number", chunk)
                .gte("created_at", dayStartIso)
                .lt("created_at", dayEndIso)
                .eq("payment_method", "recurring_auto_charge")
                .order("created_at", { ascending: false })
                .limit(20000);
              if (fallbackDayOrdersRes.error) throw fallbackDayOrdersRes.error;
              dayOrders = (fallbackDayOrdersRes.data as RecurringMonitorOrderRow[] | null) ?? [];
            } else {
              throw richDayOrdersRes.error;
            }
          } else {
            // Initial checkout sets is_recurring_payment=true; do not count it as MIT.
            dayOrders = ((richDayOrdersRes.data as RecurringMonitorOrderRow[] | null) ?? []).filter(
              (row) =>
                String(row.payment_method || "").trim().toLowerCase() === "recurring_auto_charge"
            );
          }

          for (const order of dayOrders) {
            const mobile = String(order.mobile_number || "").trim();
            if (!mobile) continue;
            const rows = dayOrdersByMobile.get(mobile) ?? [];
            rows.push(order);
            dayOrdersByMobile.set(mobile, rows);
          }
        }

        for (const orders of monthOrdersByMobile.values()) {
          orders.sort((a, b) => {
            const aTime = normalizeIsoDateTime(a.created_at) || "";
            const bTime = normalizeIsoDateTime(b.created_at) || "";
            return bTime.localeCompare(aTime);
          });
        }
        for (const orders of dayOrdersByMobile.values()) {
          orders.sort((a, b) => {
            const aTime = normalizeIsoDateTime(a.created_at) || "";
            const bTime = normalizeIsoDateTime(b.created_at) || "";
            return bTime.localeCompare(aTime);
          });
        }

        const mobilesNeedingRepair = normalizedParents
          .map((row) => row.mobile_number)
          .filter((mobile) => {
            const profile = recurringByMobile.get(mobile);
            if (!profile) return true;
            const hasConsent = Boolean(profile.airwallex_payment_consent_id);
            const hasMethod = Boolean(profile.airwallex_payment_method_id);
            const hasType = Boolean(readString(profile.payment_method_type));
            const active = String(profile.status || "").trim().toLowerCase() === "active";
            return !(active && hasConsent && hasMethod && hasType);
          });
        const repairedMobiles = new Set<string>();
        for (const mobile of mobilesNeedingRepair.slice(0, 50)) {
          const monthOrders = monthOrdersByMobile.get(mobile) ?? [];
          let latestPaidRecurringOrder = monthOrders.find(
            (row) =>
              String(row.status || "").trim().toLowerCase() === "paid" &&
              Boolean(readString(row.airwallex_payment_intent_id))
          );
          // Fallback: any recent paid order with an intent (not only is_recurring_payment).
          if (!latestPaidRecurringOrder) {
            const anyPaidRes = await admin
              .from("parent_payment_orders")
              .select(
                "id,mobile_number,status,created_at,paid_at,merchant_order_id,airwallex_payment_intent_id,is_recurring_payment,payment_method,final_amount_hkd"
              )
              .eq("mobile_number", mobile)
              .eq("status", "paid")
              .not("airwallex_payment_intent_id", "is", null)
              .order("paid_at", { ascending: false })
              .limit(1);
            if (!anyPaidRes.error && anyPaidRes.data?.[0]) {
              latestPaidRecurringOrder = anyPaidRes.data[0] as RecurringMonitorOrderRow;
            }
          }
          if (!latestPaidRecurringOrder) continue;
          const paymentIntentId = readString(latestPaidRecurringOrder.airwallex_payment_intent_id);
          if (!paymentIntentId) continue;
          const finalized = await finalizePaymentByIntent({
            supabaseAdmin: admin,
            paymentIntentId,
            merchantOrderId: readString(latestPaidRecurringOrder.merchant_order_id),
            paid: true,
            paymentAttemptId: null,
            rawPayload: {
              source: "admin_monitor_repair",
              mobile_number: mobile,
            },
          });
          if (finalized.ok) {
            repairedMobiles.add(mobile);
          }
        }
        if (repairedMobiles.size > 0) {
          for (const chunk of chunkArray(Array.from(repairedMobiles), 500)) {
            const recurringRes = await admin
              .from("parent_recurring_profiles")
              .select(
                "id,parent_id,mobile_number,status,airwallex_payment_consent_id,airwallex_payment_method_id,payment_method_label,payment_method_type,payment_method_brand,next_charge_at,last_charged_at,last_order_status,last_error"
              )
              .in("mobile_number", chunk);
            if (recurringRes.error) continue;
            for (const profile of (recurringRes.data as RecurringProfileRow[] | null) ?? []) {
              const mobile = String(profile.mobile_number || "").trim();
              if (!mobile) continue;
              recurringByMobile.set(mobile, profile);
            }
          }
        }

        const totals = {
          currently_paid_users: normalizedParents.length,
          this_month_success: 0,
          this_month_failed: 0,
          daily_due_profiles: 0,
          daily_requested: 0,
          daily_success: 0,
          daily_failed: 0,
          daily_pending: 0,
          daily_missing: 0,
        };

        const users = normalizedParents.map((parent) => {
          const recurringProfile = recurringByMobile.get(parent.mobile_number) ?? null;
          const recurringStatus = recurringProfile?.status
            ? String(recurringProfile.status).trim().toLowerCase()
            : "no_profile";
          const consentCaptured = Boolean(recurringProfile?.airwallex_payment_consent_id);
          const recurringLinkageReady = Boolean(
            recurringProfile?.airwallex_payment_consent_id &&
              recurringProfile?.airwallex_payment_method_id &&
              recurringProfile?.payment_method_type
          );

          const monthOrders = monthOrdersByMobile.get(parent.mobile_number) ?? [];
          const monthMitOrders = monthOrders.filter(
            (row) =>
              String(row.payment_method || "").trim().toLowerCase() === "recurring_auto_charge"
          );
          const hasMonthPaid = monthMitOrders.some(
            (row) => String(row.status || "").trim().toLowerCase() === "paid"
          );
          const hasMonthFailed = monthMitOrders.some((row) =>
            ["failed", "cancelled"].includes(String(row.status || "").trim().toLowerCase())
          );
          const monthPaymentStatus = hasMonthPaid ? "success" : hasMonthFailed ? "failed" : "no_attempt";

          if (monthPaymentStatus === "success") totals.this_month_success += 1;
          if (monthPaymentStatus === "failed") totals.this_month_failed += 1;

          const latestMonthOrder = monthMitOrders[0] ?? null;
          const dayOrders = dayOrdersByMobile.get(parent.mobile_number) ?? [];
          const latestDayOrder = dayOrders[0] ?? null;
          const nextPaymentDate = normalizeIsoDateTime(recurringProfile?.next_charge_at);
          const dailyDueForMit = Boolean(nextPaymentDate && nextPaymentDate <= nowIso);
          const dailyMitRequested = dayOrders.length > 0;
          const hasDayPaid = dayOrders.some(
            (row) => String(row.status || "").trim().toLowerCase() === "paid"
          );
          const hasDayFailed = dayOrders.some((row) =>
            ["failed", "cancelled"].includes(String(row.status || "").trim().toLowerCase())
          );
          const hasDayPending = dayOrders.some((row) =>
            ["created", "pending"].includes(String(row.status || "").trim().toLowerCase())
          );
          const dailyMitStatus = hasDayPaid
            ? "success"
            : hasDayFailed
              ? "failed"
              : hasDayPending
                ? "pending"
                : dailyDueForMit
                  ? "missing"
                  : "not_required";

          if (dailyDueForMit) totals.daily_due_profiles += 1;
          if (dailyMitRequested) totals.daily_requested += 1;
          if (dailyMitStatus === "success") totals.daily_success += 1;
          if (dailyMitStatus === "failed") totals.daily_failed += 1;
          if (dailyMitStatus === "pending") totals.daily_pending += 1;
          if (dailyMitStatus === "missing") totals.daily_missing += 1;

          return {
            parent_id: parent.parent_id,
            mobile_number: parent.mobile_number,
            parent_name: parent.parent_name,
            paid_until: parent.paid_until,
            current_payment_status: recurringStatus,
            recurring_method_type: readString(recurringProfile?.payment_method_type),
            consent_captured: consentCaptured,
            recurring_linkage_ready: recurringLinkageReady,
            next_payment_date: nextPaymentDate,
            this_month_payment_success: monthPaymentStatus === "success",
            this_month_payment_status: monthPaymentStatus,
            this_month_last_attempt_at: latestMonthOrder
              ? normalizeIsoDateTime(latestMonthOrder.created_at)
              : null,
            daily_due_for_mit: dailyDueForMit,
            daily_mit_requested: dailyMitRequested,
            daily_mit_status: dailyMitStatus,
            daily_mit_last_attempt_at: latestDayOrder
              ? normalizeIsoDateTime(latestDayOrder.created_at)
              : null,
            daily_mit_last_attempt_status: latestDayOrder
              ? readString(latestDayOrder.status)
              : null,
            daily_mit_has_airwallex_intent: dayOrders.some((row) =>
              Boolean(readString(row.airwallex_payment_intent_id))
            ),
          };
        });

        const cronRun = await getLatestRecurringCronRun(admin);

        return NextResponse.json({
          data: {
            month: monthKey,
            day: dayKey,
            totals,
            cron_run: cronRun,
            users: users.sort((a, b) => {
              const aNext = a.next_payment_date || "9999-12-31T23:59:59.000Z";
              const bNext = b.next_payment_date || "9999-12-31T23:59:59.000Z";
              if (aNext !== bNext) return aNext.localeCompare(bNext);
              return a.mobile_number.localeCompare(b.mobile_number);
            }),
          },
        });
      }
      case "payment_monthly_paid_summary": {
        const requestedMonth = String(payload.month ?? "").trim();
        const monthKey = requestedMonth || getCurrentHktMonthKey();
        if (!isValidMonthKey(monthKey)) {
          return NextResponse.json({ error: "月份格式必須為 YYYY-MM" }, { status: 400 });
        }
        const { startIso, endIso } = getHktMonthRangeIso(monthKey);

        let paidOrders: PaidOrderRow[] = [];
        const richOrdersRes = await admin
          .from("parent_payment_orders")
          .select(
            "id,parent_id,mobile_number,merchant_order_id,status,paid_at,created_at,final_amount_hkd,payment_method,payment_method_label,payment_method_type,payment_method_brand,is_recurring_payment,airwallex_payment_intent_id,airwallex_payment_attempt_id"
          )
          .eq("status", "paid")
          .gte("created_at", startIso)
          .lt("created_at", endIso)
          .not("mobile_number", "like", "9999%")
          .order("paid_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false })
          .limit(20000);
        if (richOrdersRes.error) {
          const ordersErrMsg = richOrdersRes.error.message || "";
          if (
            /payment_method_label|payment_method_type|payment_method_brand|is_recurring_payment|airwallex_payment_attempt_id|merchant_order_id/i.test(
              ordersErrMsg
            )
          ) {
            const fallbackOrdersRes = await admin
              .from("parent_payment_orders")
              .select(
                "id,parent_id,mobile_number,merchant_order_id,status,paid_at,created_at,final_amount_hkd,payment_method,airwallex_payment_intent_id"
              )
              .eq("status", "paid")
              .gte("created_at", startIso)
              .lt("created_at", endIso)
              .not("mobile_number", "like", "9999%")
              .order("paid_at", { ascending: false, nullsFirst: false })
              .order("created_at", { ascending: false })
              .limit(20000);
            if (fallbackOrdersRes.error) throw fallbackOrdersRes.error;
            paidOrders = (fallbackOrdersRes.data as PaidOrderRow[] | null) ?? [];
          } else {
            throw richOrdersRes.error;
          }
        } else {
          paidOrders = (richOrdersRes.data as PaidOrderRow[] | null) ?? [];
        }

        const paidMobiles = Array.from(
          new Set(paidOrders.map((row) => String(row.mobile_number || "").trim()).filter(Boolean))
        );
        const parentByMobile = new Map<
          string,
          { id: string; mobile_number: string; parent_name: string | null; paid_started_at: string | null }
        >();
        for (const chunk of chunkArray(paidMobiles, 500)) {
          const { data: parentRows, error: parentErr } = await admin
            .from("parents")
            .select("id,mobile_number,parent_name,paid_started_at")
            .in("mobile_number", chunk)
            .not("mobile_number", "like", "9999%");
          if (parentErr) throw parentErr;
          for (const row of parentRows ?? []) {
            parentByMobile.set(String(row.mobile_number), {
              id: String(row.id),
              mobile_number: String(row.mobile_number),
              parent_name:
                row.parent_name === null || row.parent_name === undefined
                  ? null
                  : String(row.parent_name),
              paid_started_at: normalizeIsoDateTime(row.paid_started_at),
            });
          }
        }

        const { data: paidStartedRows, error: paidStartedErr } = await admin
          .from("parents")
          .select("id,mobile_number,parent_name,paid_started_at")
          .not("paid_started_at", "is", null)
          .gte("paid_started_at", startIso)
          .lt("paid_started_at", endIso)
          .not("mobile_number", "like", "9999%")
          .order("paid_started_at", { ascending: false })
          .limit(10000);
        if (paidStartedErr) throw paidStartedErr;

        const ordersByMobile = new Map<string, PaidOrderRow[]>();
        for (const order of paidOrders) {
          const mobile = String(order.mobile_number || "").trim();
          if (!mobile) continue;
          const group = ordersByMobile.get(mobile) ?? [];
          group.push(order);
          ordersByMobile.set(mobile, group);
        }
        for (const orders of ordersByMobile.values()) {
          orders.sort((a, b) => {
            const aTime =
              normalizeIsoDateTime(a.paid_at) || normalizeIsoDateTime(a.created_at) || "";
            const bTime =
              normalizeIsoDateTime(b.paid_at) || normalizeIsoDateTime(b.created_at) || "";
            return bTime.localeCompare(aTime);
          });
        }

        const parentRows = (paidStartedRows ?? []).map((row) => {
          const mobile = String(row.mobile_number || "").trim();
          const orders = ordersByMobile.get(mobile) ?? [];
          const monthlyAmount = Math.round(
            orders.reduce((sum, item) => sum + toSafeNumber(item.final_amount_hkd), 0) * 100
          ) / 100;
          const latestOrder = orders[0] ?? null;
          const latestPaymentMethod = latestOrder
            ? formatPaymentMethodDisplay({
                methodLabel: latestOrder.payment_method_label ?? null,
                methodType: latestOrder.payment_method_type ?? null,
                methodBrand: latestOrder.payment_method_brand ?? null,
                fallback: latestOrder.payment_method ?? null,
              })
            : null;

          return {
            parent_id: String(row.id),
            mobile_number: mobile,
            parent_name:
              row.parent_name === null || row.parent_name === undefined
                ? null
                : String(row.parent_name),
            paid_started_at: normalizeIsoDateTime(row.paid_started_at),
            monthly_paid_count: orders.length,
            monthly_paid_amount_hkd: monthlyAmount,
            latest_paid_at: latestOrder
              ? normalizeIsoDateTime(latestOrder.paid_at) ||
                normalizeIsoDateTime(latestOrder.created_at)
              : null,
            latest_payment_method: latestPaymentMethod,
          };
        });

        const records = paidOrders.map((order) => {
          const mobile = String(order.mobile_number || "").trim();
          const parentMeta = parentByMobile.get(mobile);
          const paymentMethod = formatPaymentMethodDisplay({
            methodLabel: order.payment_method_label ?? null,
            methodType: order.payment_method_type ?? null,
            methodBrand: order.payment_method_brand ?? null,
            fallback: order.payment_method ?? null,
          });

          return {
            id: String(order.id),
            mobile_number: mobile,
            parent_name: parentMeta?.parent_name ?? null,
            merchant_order_id: String(order.merchant_order_id ?? ""),
            status: String(order.status ?? ""),
            paid_at:
              normalizeIsoDateTime(order.paid_at) || normalizeIsoDateTime(order.created_at),
            created_at: normalizeIsoDateTime(order.created_at) || "",
            final_amount_hkd: toSafeNumber(order.final_amount_hkd),
            payment_method: paymentMethod,
            is_recurring_payment: Boolean(order.is_recurring_payment),
            airwallex_payment_intent_id: readString(order.airwallex_payment_intent_id),
            airwallex_payment_attempt_id: readString(order.airwallex_payment_attempt_id),
          };
        });

        const totalPaidAmountHkd = Math.round(
          records.reduce((sum, row) => sum + toSafeNumber(row.final_amount_hkd), 0) * 100
        ) / 100;
        const totalNewPaidAmountHkd = Math.round(
          parentRows.reduce((sum, row) => sum + toSafeNumber(row.monthly_paid_amount_hkd), 0) * 100
        ) / 100;

        return NextResponse.json({
          data: {
            month: monthKey,
            totals: {
              new_paid_parents: parentRows.length,
              new_paid_parents_amount_hkd: totalNewPaidAmountHkd,
              paid_transactions: records.length,
              paid_amount_hkd: totalPaidAmountHkd,
            },
            parents: parentRows,
            records,
          },
        });
      }
      case "payment_status_grant_paid": {
        const mobile = String(payload.mobile_number ?? payload.p_mobile ?? "").trim();
        const endDateHkt = String(payload.end_date_hkt ?? payload.end_date ?? "").trim();
        const acknowledgeShorten = Boolean(
          payload.acknowledge_shorten ?? payload.acknowledgeShorten
        );
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        try {
          const data = await grantParentPaidStatusUntil(admin, {
            mobile,
            endDateHkt,
            acknowledgeShorten,
            adminUser,
          });
          return NextResponse.json({
            data: {
              ok: true,
              ...data,
              message: `已更新付款狀態，有效至 ${data.paid_until}`,
            },
          });
        } catch (grantErr) {
          const message = grantErr instanceof Error ? grantErr.message : "更新付款狀態失敗";
          const status = /找不到/.test(message)
            ? 404
            : /必須晚於|格式|確認縮短|9999|Preview/.test(message)
              ? 400
              : 500;
          return NextResponse.json({ error: message }, { status });
        }
      }
      case "payment_status_hk_wallet_oneoff_set": {
        const mobile = String(payload.mobile_number ?? payload.p_mobile ?? "").trim();
        const enabledRaw = payload.enabled ?? payload.hk_wallet_oneoff_enabled;
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        if (enabledRaw === undefined || enabledRaw === null) {
          return NextResponse.json({ error: "請指定開啟或關閉" }, { status: 400 });
        }
        const parent = await getParentByMobile(admin, mobile);
        if (!parent) {
          return NextResponse.json({ error: "找不到此電話號碼" }, { status: 404 });
        }
        const enabled = enabledRaw === true || enabledRaw === "true" || enabledRaw === 1;
        try {
          await writeParentHkWalletOneoffEnabled(admin, mobile, enabled);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "更新支付寶／微信支付單次付款開關失敗";
          const status = /尚未套用|9999|Preview/.test(message) ? 400 : 500;
          return NextResponse.json({ error: message }, { status });
        }
        return NextResponse.json({
          data: {
            ok: true,
            mobile_number: mobile,
            hk_wallet_oneoff_enabled: enabled,
            message: enabled
              ? "已開啟此家長的支付寶香港及微信支付單次付款。"
              : "已關閉此家長的支付寶香港及微信支付單次付款。",
          },
        });
      }
      case "payment_cancel_future_payment": {
        await ensurePaymentOpsTables(admin);
        const mobile = String(payload.mobile_number ?? payload.p_mobile ?? "").trim();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        const parent = await getParentByMobile(admin, mobile);
        if (!parent) {
          return NextResponse.json({ error: "找不到此電話號碼" }, { status: 404 });
        }
        const recurringProfile = await getRecurringProfileByMobile(admin, mobile);
        if (!recurringProfile) {
          return NextResponse.json({ error: "此家長沒有可取消的續費設定" }, { status: 400 });
        }

        let consentDisabled = false;
        let consentStatus: string | null = null;
        try {
          if (
            recurringProfile.airwallex_payment_consent_id &&
            String(recurringProfile.status || "").toLowerCase() !== "cancelled"
          ) {
            const disabledResult = await disablePaymentConsent({
              consentId: recurringProfile.airwallex_payment_consent_id,
            });
            consentDisabled = disabledResult.disabled;
            consentStatus = disabledResult.status;
          }

          if (String(recurringProfile.status || "").toLowerCase() !== "cancelled") {
            await cancelRecurringLocally({
              admin,
              profileId: recurringProfile.id,
            });
          }

          await logAdminPaymentAction({
            admin,
            actionType: "cancel_future_payment",
            status: "success",
            adminUser,
            mobile,
            parentId: parent.id,
            paymentOrderId: null,
            recurringProfileId: recurringProfile.id,
            message: "Recurring payment cancelled by admin",
            payload: {
              consent_disabled: consentDisabled,
              consent_status: consentStatus,
              previous_status: recurringProfile.status,
            },
          });

          return NextResponse.json({
            data: {
              ok: true,
              consent_disabled: consentDisabled,
              consent_status: consentStatus,
              recurring_status: "cancelled",
              message: "已取消未來續費",
            },
          });
        } catch (actionErr) {
          await logAdminPaymentAction({
            admin,
            actionType: "cancel_future_payment",
            status: "failed",
            adminUser,
            mobile,
            parentId: parent.id,
            paymentOrderId: null,
            recurringProfileId: recurringProfile.id,
            message: actionErr instanceof Error ? actionErr.message : "Unknown error",
            payload: {
              previous_status: recurringProfile.status,
            },
          });
          throw actionErr;
        }
      }
      case "payment_refund_last_preview": {
        await ensurePaymentOpsTables(admin);
        const mobile = String(payload.mobile_number ?? payload.p_mobile ?? "").trim();
        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        const parent = await getParentByMobile(admin, mobile);
        if (!parent) {
          return NextResponse.json({ data: { found: false } });
        }

        const latestOrder = await getLatestPaidOrder(admin, mobile);
        if (!latestOrder) {
          return NextResponse.json({
            data: {
              found: true,
              eligible: false,
              reason: "找不到可退款的最近付款記錄",
            },
          });
        }

        const { data: existingRefund, error: existingRefundErr } = await admin
          .from("parent_payment_refunds")
          .select("id,status,amount_hkd,created_at,airwallex_refund_id")
          .eq("payment_order_id", latestOrder.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existingRefundErr) {
          if (isMissingPaymentOpsTableError(existingRefundErr.message)) {
            throw new Error(PAYMENT_OPS_TABLE_HINT);
          }
          throw existingRefundErr;
        }

        const paymentMethod = formatPaymentMethodDisplay({
          methodLabel: latestOrder.payment_method_label ?? null,
          methodType: latestOrder.payment_method_type ?? null,
          methodBrand: latestOrder.payment_method_brand ?? null,
          fallback: latestOrder.payment_method ?? null,
        });

        const existingStatus = readString(existingRefund?.status);
        const canRetryFailed = existingStatus === "failed";
        const eligible = !existingRefund || canRetryFailed;

        return NextResponse.json({
          data: {
            found: true,
            eligible,
            reason: eligible ? null : "最近一筆付款已提交退款，不能重複退款",
            parent: {
              id: parent.id,
              mobile_number: parent.mobile_number,
              parent_name: parent.parent_name,
            },
            order: {
              id: latestOrder.id,
              paid_at:
                normalizeIsoDateTime(latestOrder.paid_at) ||
                normalizeIsoDateTime(latestOrder.created_at),
              amount_hkd: toSafeNumber(latestOrder.final_amount_hkd),
              currency: "HKD",
              payment_method: paymentMethod,
            },
            existing_refund: existingRefund
              ? {
                  id: existingRefund.id,
                  status: existingStatus,
                  amount_hkd: toSafeNumber(existingRefund.amount_hkd),
                  created_at: normalizeIsoDateTime(existingRefund.created_at),
                  airwallex_refund_id: readString(existingRefund.airwallex_refund_id),
                }
              : null,
          },
        });
      }
      case "payment_refund_last_confirm": {
        await ensurePaymentOpsTables(admin);
        const mobile = String(payload.mobile_number ?? payload.p_mobile ?? "").trim();
        const orderId = String(payload.order_id ?? "").trim();
        const reason = String(payload.reason ?? "").trim();

        if (!mobile) {
          return NextResponse.json({ error: "請輸入電話號碼" }, { status: 400 });
        }
        if (!orderId) {
          return NextResponse.json({ error: "缺少付款記錄 ID" }, { status: 400 });
        }
        if (!reason) {
          return NextResponse.json({ error: "請輸入退款原因" }, { status: 400 });
        }
        if (reason.length > 128) {
          return NextResponse.json({ error: "退款原因不可超過 128 字" }, { status: 400 });
        }

        const parent = await getParentByMobile(admin, mobile);
        if (!parent) {
          return NextResponse.json({ error: "找不到此電話號碼" }, { status: 404 });
        }

        const latestOrder = await getLatestPaidOrder(admin, mobile);
        if (!latestOrder) {
          return NextResponse.json({ error: "找不到可退款的付款記錄" }, { status: 409 });
        }
        if (latestOrder.id !== orderId) {
          return NextResponse.json(
            { error: "只可退款最近一筆付款，請重新載入後再確認。" },
            { status: 409 }
          );
        }

        const refundAmount = toSafeNumber(latestOrder.final_amount_hkd);
        if (!(refundAmount > 0)) {
          return NextResponse.json({ error: "退款金額無效" }, { status: 409 });
        }

        const paymentAttemptId = readString(latestOrder.airwallex_payment_attempt_id);
        const paymentIntentId = readString(latestOrder.airwallex_payment_intent_id);
        if (!paymentAttemptId && !paymentIntentId) {
          return NextResponse.json(
            { error: "找不到 Airwallex 付款參考，不能退款。" },
            { status: 409 }
          );
        }

        const { data: existingRefund, error: existingRefundErr } = await admin
          .from("parent_payment_refunds")
          .select("id,status,airwallex_refund_id")
          .eq("payment_order_id", latestOrder.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existingRefundErr) {
          if (isMissingPaymentOpsTableError(existingRefundErr.message)) {
            throw new Error(PAYMENT_OPS_TABLE_HINT);
          }
          throw existingRefundErr;
        }
        if (
          existingRefund &&
          String(existingRefund.status || "").toLowerCase() !== "failed"
        ) {
          return NextResponse.json(
            { error: "此付款已提交退款，請勿重複操作。" },
            { status: 409 }
          );
        }

        const refundRequestId = crypto.randomUUID();
        const { data: insertedRefundRows, error: insertRefundErr } = await admin
          .from("parent_payment_refunds")
          .insert({
            payment_order_id: latestOrder.id,
            parent_id: parent.id,
            mobile_number: mobile,
            admin_user: adminUser,
            reason,
            amount_hkd: refundAmount,
            currency: "HKD",
            airwallex_request_id: refundRequestId,
            airwallex_payment_intent_id: paymentIntentId,
            airwallex_payment_attempt_id: paymentAttemptId,
            status: "initiated",
          })
          .select("id")
          .limit(1);
        if (insertRefundErr) {
          const errMsg = insertRefundErr.message || "";
          if (/duplicate key|unique/i.test(errMsg)) {
            return NextResponse.json(
              { error: "此付款已提交退款，請勿重複操作。" },
              { status: 409 }
            );
          }
          if (isMissingPaymentOpsTableError(errMsg)) {
            throw new Error(PAYMENT_OPS_TABLE_HINT);
          }
          throw insertRefundErr;
        }
        const refundRowId = readString(insertedRefundRows?.[0]?.id);
        if (!refundRowId) {
          throw new Error("建立退款記錄失敗");
        }

        try {
          const baseUrl = getAirwallexBaseUrl();
          const accessToken = await getAirwallexAccessToken(baseUrl);
          const refundCreateRes = await fetch(`${baseUrl}/api/v1/pa/refunds/create`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              request_id: refundRequestId,
              reason,
              amount: refundAmount,
              payment_attempt_id: paymentAttemptId || undefined,
              payment_intent_id: paymentAttemptId ? undefined : paymentIntentId,
            }),
            cache: "no-store",
          });
          const refundCreateBody = await readAirwallexApiBody(refundCreateRes);
          if (!refundCreateRes.ok) {
            const failureMessage = formatAirwallexError({
              action: "refunds/create",
              status: refundCreateRes.status,
              body: refundCreateBody,
            });
            await admin
              .from("parent_payment_refunds")
              .update({
                status: "failed",
                failure_code: readString(refundCreateBody.json?.code),
                failure_message: failureMessage,
                raw_response: refundCreateBody.json || { raw: refundCreateBody.text },
                updated_at: new Date().toISOString(),
              })
              .eq("id", refundRowId);
            await logAdminPaymentAction({
              admin,
              actionType: "refund_last_payment",
              status: "failed",
              adminUser,
              mobile,
              parentId: parent.id,
              paymentOrderId: latestOrder.id,
              recurringProfileId: null,
              message: failureMessage,
              payload: {
                refund_row_id: refundRowId,
                refund_request_id: refundRequestId,
              },
            });
            throw new Error(failureMessage);
          }

          const refundId = readString(refundCreateBody.json?.id);
          const refundStatusUpper =
            readString(refundCreateBody.json?.status)?.toUpperCase() || "RECEIVED";
          const normalizedStatus = normalizeRefundStatus(refundStatusUpper);
          await admin
            .from("parent_payment_refunds")
            .update({
              airwallex_refund_id: refundId,
              status: normalizedStatus,
              failure_code: null,
              failure_message: null,
              raw_response: refundCreateBody.json || { raw: refundCreateBody.text },
              updated_at: new Date().toISOString(),
            })
            .eq("id", refundRowId);

          if (!REFUND_SUCCESS_STATUSES.has(refundStatusUpper)) {
            await logAdminPaymentAction({
              admin,
              actionType: "refund_last_payment",
              status: "failed",
              adminUser,
              mobile,
              parentId: parent.id,
              paymentOrderId: latestOrder.id,
              recurringProfileId: null,
              message: `退款狀態異常：${refundStatusUpper}`,
              payload: {
                refund_row_id: refundRowId,
                refund_id: refundId,
                refund_status: refundStatusUpper,
              },
            });
            return NextResponse.json(
              { error: `退款未成功（狀態：${refundStatusUpper}）` },
              { status: 409 }
            );
          }

          const recurringProfile = await getRecurringProfileByMobile(admin, mobile);
          let consentDisabled = false;
          let consentStatus: string | null = null;
          if (
            recurringProfile &&
            String(recurringProfile.status || "").toLowerCase() !== "cancelled"
          ) {
            if (recurringProfile.airwallex_payment_consent_id) {
              const disableResult = await disablePaymentConsent({
                consentId: recurringProfile.airwallex_payment_consent_id,
              });
              consentDisabled = disableResult.disabled;
              consentStatus = disableResult.status;
            }
            await cancelRecurringLocally({
              admin,
              profileId: recurringProfile.id,
            });
          }

          await downgradeParentToFree({
            admin,
            parentId: parent.id,
          });

          await logAdminPaymentAction({
            admin,
            actionType: "refund_last_payment",
            status: "success",
            adminUser,
            mobile,
            parentId: parent.id,
            paymentOrderId: latestOrder.id,
            recurringProfileId: recurringProfile?.id ?? null,
            message: "Refunded last payment and downgraded parent to free",
            payload: {
              refund_row_id: refundRowId,
              refund_id: refundId,
              refund_status: refundStatusUpper,
              consent_disabled: consentDisabled,
              consent_status: consentStatus,
              downgraded_to_free: true,
            },
          });

          return NextResponse.json({
            data: {
              ok: true,
              refund_id: refundId,
              refund_status: refundStatusUpper,
              refund_amount_hkd: refundAmount,
              parent_tier: "free",
              recurring_status: "cancelled",
            },
          });
        } catch (refundErr) {
          if (refundErr instanceof Error && refundErr.message === PAYMENT_OPS_TABLE_HINT) {
            throw refundErr;
          }
          throw refundErr;
        }
      }
      case "tutor_payment_enquiry": {
        const query = String(payload.query ?? payload.mobile_number ?? "").trim();
        if (!query) return NextResponse.json({ error: "請輸入教師手機或 6 位教師編號" }, { status: 400 });
        return NextResponse.json({ data: await enquireTutorPayment(admin, query) });
      }
      case "tutor_payment_monitor": {
        const month = String(payload.month ?? "").trim();
        return NextResponse.json({ data: await tutorPaymentMonitor(admin, month || getCurrentHktMonthKey()) });
      }
      case "tutor_payment_grant_30": {
        const mobile = String(payload.mobile_number ?? "").trim();
        return NextResponse.json({ data: await grantTutorPaid30Days(admin, mobile) });
      }
      case "tutor_payment_refund_preview": {
        const mobile = String(payload.mobile_number ?? "").trim();
        return NextResponse.json({ data: await previewTutorMonthRefund(admin, mobile) });
      }
      case "tutor_payment_refund_confirm": {
        const mobile = String(payload.mobile_number ?? "").trim();
        const orderId = String(payload.order_id ?? "").trim();
        const reason = String(payload.reason ?? "").trim();
        return NextResponse.json({
          data: await confirmTutorMonthRefund(admin, { mobile, orderId, reason, adminUser }),
        });
      }
      case "stamp_program_settings_get": {
        return NextResponse.json({ data: await adminStampProgramSettingsGet(admin) });
      }
      case "stamp_program_settings_set_open": {
        const open = Boolean(payload.open);
        return NextResponse.json({
          data: await adminStampProgramSetOpen(admin, open, adminUser),
        });
      }
      case "stamp_gift_list": {
        return NextResponse.json({ data: await adminStampGiftList(admin) });
      }
      case "stamp_gift_create": {
        return NextResponse.json({ data: await adminStampGiftCreate(admin, payload) });
      }
      case "stamp_gift_update": {
        return NextResponse.json({ data: await adminStampGiftUpdate(admin, payload) });
      }
      case "stamp_gift_codes_import": {
        return NextResponse.json({ data: await adminStampGiftCodesImport(admin, payload) });
      }
      case "stamp_gift_codes_export": {
        const result = await adminStampGiftCodesExport(admin, payload);
        return NextResponse.json({
          data: {
            ...result,
            csv: buildGiftCodesExportCsv(result.rows),
          },
        });
      }
      case "stamp_redemption_report": {
        return NextResponse.json({ data: await adminStampRedemptionReport(admin, payload) });
      }
      case "stamp_student_progress_list": {
        return NextResponse.json({ data: await adminStampStudentProgressList(admin, payload) });
      }
      case "stamp_student_progress_resume": {
        return NextResponse.json({
          data: await adminStampStudentProgressResume(admin, payload, adminUser),
        });
      }
      case "stamp_student_adjust_card_get": {
        return NextResponse.json({
          data: await adminStampStudentAdjustCardGet(admin, payload),
        });
      }
      case "stamp_student_set_progress": {
        return NextResponse.json({
          data: await adminStampStudentSetProgress(admin, payload, adminUser),
        });
      }
      case "home_page_notice_get": {
        return NextResponse.json({ data: await adminHomePageNoticeGet(admin) });
      }
      case "home_page_notice_update": {
        return NextResponse.json({
          data: await adminHomePageNoticeUpdate(admin, {
            enabled: Boolean(payload.enabled),
            body_text:
              payload.body_text === null || payload.body_text === undefined
                ? null
                : String(payload.body_text),
            image_url:
              payload.image_url === null || payload.image_url === undefined
                ? null
                : String(payload.image_url),
            link_url:
              payload.link_url === null || payload.link_url === undefined
                ? null
                : String(payload.link_url),
          }),
        });
      }
      default:
        return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

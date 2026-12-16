import { getHktCalendarDate, isExcludedTestMobileForKpi } from "@/lib/practice-stamp-card";

const HKT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isVercelPreviewDeployment(): boolean {
  return (process.env.VERCEL_ENV || "").toLowerCase() === "preview";
}

/** Preview shares production Supabase — only 9999* test mobiles may be written. */
export function assertAdminParentPaidGrantAllowedOnDeployment(mobile: string): void {
  if (isVercelPreviewDeployment() && !isExcludedTestMobileForKpi(mobile)) {
    throw new Error(
      "Preview 與正式資料庫共用，僅允許對 9999 開頭的測試手機執行付款狀態更新。"
    );
  }
}

export function isValidHktDateYmd(value: string): boolean {
  if (!HKT_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = Date.UTC(year, month - 1, day);
  const probe = new Date(utc);
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/** One calendar month after the given HKT calendar date (Postgres `interval '1 month'` style). */
export function addHktCalendarMonths(dateYmd: string, months: number): string {
  if (!isValidHktDateYmd(dateYmd)) {
    throw new Error("日期格式必須為 YYYY-MM");
  }
  const [year, month, day] = dateYmd.split("-").map(Number);
  const targetMonth0 = month - 1 + months;
  const targetYear = year + Math.floor(targetMonth0 / 12);
  const normalizedMonth0 = ((targetMonth0 % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth0 + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return `${targetYear}-${String(normalizedMonth0 + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export function defaultParentPaidGrantEndDateHkt(now = new Date()): string {
  const todayHkt = getHktCalendarDate(now);
  return addHktCalendarMonths(todayHkt, 1);
}

/** 23:59:59 Asia/Hong_Kong on the given HKT calendar day. */
export function paidUntilIsoFromHktEndDate(dateYmd: string): string {
  if (!isValidHktDateYmd(dateYmd)) {
    throw new Error("日期格式必須為 YYYY-MM-DD");
  }
  const [year, month, day] = dateYmd.split("-").map(Number);
  const utcMs = Date.UTC(year, month - 1, day, 15, 59, 59, 0);
  return new Date(utcMs).toISOString();
}

export function paidGrantEndMustBeAfterNow(paidUntilIso: string, now = new Date()): boolean {
  const endMs = Date.parse(paidUntilIso);
  if (!Number.isFinite(endMs)) return false;
  return endMs > now.getTime();
}

export function isShorteningParentPaidUntil(
  currentPaidUntil: string | null | undefined,
  newPaidUntilIso: string,
  now = new Date()
): boolean {
  if (!currentPaidUntil) return false;
  const currentMs = Date.parse(currentPaidUntil);
  const newMs = Date.parse(newPaidUntilIso);
  if (!Number.isFinite(currentMs) || !Number.isFinite(newMs)) return false;
  if (currentMs < now.getTime()) return false;
  return newMs < currentMs;
}

/** Fields written on complimentary admin grant (Finance lock: no paid_started_at). */
export function buildParentPaidGrantUpdate(paidUntilIso: string): {
  subscription_tier: "paid";
  paid_until: string;
} {
  return {
    subscription_tier: "paid",
    paid_until: paidUntilIso,
  };
}

export const SHORTEN_PAID_UNTIL_ERROR =
  "所選的付款結束日早於現有 paid_until，請先確認縮短期間後再提交。";

export function parseParentPaidGrantEndDateInput(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!isValidHktDateYmd(text)) {
    throw new Error("付款結束日格式必須為 YYYY-MM-DD（香港時間）");
  }
  return text;
}
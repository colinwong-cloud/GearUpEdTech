"use client";

import { useState, useCallback, useRef, useEffect, useMemo, type ReactNode } from "react";
import Script from "next/script";
import { Turnstile } from "@marsidev/react-turnstile";
import { supabase } from "@/lib/supabase";
import { logParentDashboardView } from "@/lib/log-parent-dashboard-view";
import {
  OverallChart,
  TypeCharts,
  ResultRecentTrendChart,
  lastNChartSessions,
  mergeCurrentSessionIntoChartSessions,
  type ChartDataPayload,
  type ChartSession,
} from "@/components/student-performance-charts";
import type {
  Student,
  Question,
  AnswerRecord,
  ParentWeight,
  StudentBalance,
} from "@/lib/types";
import {
  CHINESE_QUIZ_SUBJECT,
  ENGLISH_QUIZ_SUBJECT,
  PRIMARY_QUIZ_SUBJECT,
  STUDENT_SUBJECT_OPTIONS,
  quizSubjectDbPatterns,
  subjectDisplayLabel,
} from "@/lib/quiz-subjects";
import {
  AI_QUESTION_SOURCE,
  buildStrictAiQuestionPoolErrorMessage,
  isAiQuestionSource,
} from "@/lib/question-source";
import {
  allTypesEnabledInMix,
  buildQuestionTypeMixAllOffMessage,
  composeWeightsWithEnabledTypes,
  distinctQuestionTypesFromPool,
  filterQuestionsByEnabledTypes,
  isAtLeastOneQuestionTypeEnabled,
  planQuizQuestionDraw,
} from "@/lib/question-type-mix";
import {
  pushGtmEventOncePerSession,
} from "@/lib/gtm-events";
import { getPrivacyStatementTxtUrl } from "@/lib/privacy-statement";
import { getPaymentTermsUrl } from "@/lib/payment-terms";
import { readTutorCodeFromSearch } from "@/lib/tutor-share-link";
import { MainPageBannerCarousel, MainPagePartnerLogos } from "@/components/main-page-banner-carousel";
import {
  buildSessionPracticeSummary,
  buildSessionPracticeSummaryForParent,
  buildPracticeComparison,
  currentAnswersPercent,
  priorSessionsFromChart,
  type PriorSessionScore,
} from "@/lib/session-practice-summary";
import {
  StudentQuizExperience,
  getQuizSoundEnabled,
  setQuizSoundEnabled,
  playClickSound,
} from "@/components/student-quiz-experience";
import {
  canUsePracticeNext,
  canUsePracticePrev,
  clearPracticeSkippedForIndex,
  createInitialPracticeVisitState,
  onPracticeNavigateAway,
  practiceFinishEnabled,
  showPracticeFinishButton,
  summarizeCollapsedQuestionTypes,
} from "@/lib/student-practice-ux";
import { QuestionContentParagraphs } from "@/components/question-content-paragraphs";
import {
  PracticeStampCard,
  PracticeStampCardSubjectHome,
  clearPracticeStampCardDismissForSession,
} from "@/components/practice-stamp-card";
import { PracticeStampAccountScreen } from "@/components/practice-stamp-account-screen";
import {
  parsePracticeStampAwardFromUpdateSession,
  type PracticeStampAwardPayload,
} from "@/lib/practice-stamp-card-ui";
import { usePracticeStampCardChromeVisible } from "@/lib/use-practice-stamp-card-chrome";
import { HomePageNoticeBlock } from "@/components/home-page-notice-block";
import {
  CHENGFENSHI_GUIDE_PATH,
  HOME_FAQ_AI_TUTORING_ANSWER,
  HOME_FAQ_AI_TUTORING_QUESTION,
  HOME_FAQ_CHENGFENSHI_ANSWER,
  HOME_FAQ_CHENGFENSHI_QUESTION,
  HOME_PARENT_GUIDE_SECTION_ID,
  TUTOR_CHENGFENSHI_CTA_LABEL,
} from "@/lib/chengfenshi-visibility-guide-meta";
import Link from "next/link";
import {
  readGuoyuStudentResume,
  saveGuoyuStudentResume,
  clearGuoyuStudentResume,
} from "@/lib/guoyu/student-resume";
import {
  buildApplePaySubscribeRequestOptions,
  buildMitHppRedirectProps,
  buildOneoffHppRedirectProps,
  type MitRecurringTermsOfUse,
} from "@/lib/airwallex-hpp-mit";
import {
  PARENT_HK_WALLET_ONEOFF_REMARK,
  type ParentHkWalletCheckoutMethod,
} from "@/lib/parent-hk-wallet-oneoff";
const MAX_SHORT_ANSWER = 2;
const MAX_IMAGE = 1;
const SUPABASE_PAGE_SIZE = 1000;
const STORAGE_BUCKET = "question-images";
const STORAGE_PATH_RE = /\/storage\/v1\/object\/public\/question-images\/(.+)$/;
const MONTHLY_PAID_PRICE_HKD = 99;
const AIRWALLEX_SDK_SRC = "https://static.airwallex.com/components/sdk/v1/index.js";
const WECHAT_SDK_SRC = "https://res.wx.qq.com/open/js/jweixin-1.6.0.js";
const DEFAULT_SHARE_BASE_URL = "https://www.gearupquiz.com";
const DEFAULT_SHARE_TITLE = "增分寶 GearUp Quiz";
const DEFAULT_SHARE_DESCRIPTION =
  "免費中英數練習平台，AI 精準補漏，貼合香港課程。";
const DEFAULT_SHARE_BANNER = "/share/gearup-share-banner.jpg?v=20260508b";
const DEFAULT_SHARE_CAMPAIGN = "parent_share";
const WHATSAPP_ICON_PATH = "/social/whatsapp.svg";
const WECHAT_ICON_PATH = "/social/wechat.svg";
const FREE_TIER_MONTHLY_CAP_ERROR = "本月免費題目額度已用完（200題）";

type AirwallexPaymentsApi = {
  redirectToCheckout: (props: Record<string, unknown>) => void;
};

type AirwallexSdkLike = {
  init?: (opts: {
    env: "demo" | "prod";
    enabledElements: string[];
  }) => Promise<{ payments?: AirwallexPaymentsApi } | void> | { payments?: AirwallexPaymentsApi } | void;
  payments?: AirwallexPaymentsApi;
  createElement?: (name: string) => unknown;
  redirectToCheckout?: (props: Record<string, unknown>) => void;
};

type WechatSdkConfigResponse = {
  appId: string;
  timestamp: number;
  nonceStr: string;
  signature: string;
};

type WechatSdkLike = {
  config: (options: {
    debug?: boolean;
    appId: string;
    timestamp: number;
    nonceStr: string;
    signature: string;
    jsApiList: string[];
  }) => void;
  ready: (callback: () => void) => void;
  error: (callback: (error: unknown) => void) => void;
  updateAppMessageShareData?: (payload: Record<string, unknown>) => void;
  updateTimelineShareData?: (payload: Record<string, unknown>) => void;
};

declare global {
  interface Window {
    Airwallex?: AirwallexSdkLike;
    AirwallexComponentsSDK?: AirwallexSdkLike;
    _AirwallexSDKs?: {
      payment?: AirwallexSdkLike;
    };
    wx?: WechatSdkLike;
  }
}

function getPublicShareBaseUrl(): string {
  const explicit = (process.env.NEXT_PUBLIC_SHARE_BASE_URL || "").trim();
  if (!explicit) return DEFAULT_SHARE_BASE_URL;
  try {
    return new URL(explicit).origin;
  } catch {
    return DEFAULT_SHARE_BASE_URL;
  }
}

function getShareTitle(): string {
  return (process.env.NEXT_PUBLIC_SHARE_TITLE || "").trim() || DEFAULT_SHARE_TITLE;
}

function getShareDescription(): string {
  return (process.env.NEXT_PUBLIC_SHARE_DESCRIPTION || "").trim() || DEFAULT_SHARE_DESCRIPTION;
}

function getShareImageAbsoluteUrl(): string {
  const explicit = (process.env.NEXT_PUBLIC_SHARE_BANNER_URL || "").trim();
  if (explicit) return explicit;
  return `${getPublicShareBaseUrl()}${DEFAULT_SHARE_BANNER}`;
}

function buildTrackedShareUrl(channel: "whatsapp" | "wechat"): string {
  const url = new URL(getPublicShareBaseUrl());
  url.searchParams.set("utm_source", channel);
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set(
    "utm_campaign",
    (process.env.NEXT_PUBLIC_SHARE_CAMPAIGN || "").trim() || DEFAULT_SHARE_CAMPAIGN
  );
  return url.toString();
}

function isWeChatUserAgent(ua: string): boolean {
  return /MicroMessenger/i.test(ua);
}

async function copyTextToClipboard(value: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    if (typeof document === "undefined") return false;
    const input = document.createElement("textarea");
    input.value = value;
    input.setAttribute("readonly", "true");
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(input);
    return copied;
  } catch {
    return false;
  }
}

async function captureShareEvent(payload: {
  channel: "whatsapp" | "wechat";
  action: string;
  status: string;
  shareUrl: string;
  metadata?: Record<string, unknown>;
}) {
  if (typeof window === "undefined") return;
  try {
    await fetch("/api/share-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channel: payload.channel,
        action: payload.action,
        status: payload.status,
        share_url: payload.shareUrl,
        page_path: window.location.pathname || "/",
        is_wechat_ua: isWeChatUserAgent(navigator.userAgent || ""),
        metadata: payload.metadata || {},
      }),
      keepalive: true,
    });
  } catch {
    // Share logging should never block user flow.
  }
}

function getRankSampleImageUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_RANK_SAMPLE_IMAGE_URL?.trim();
  if (explicit) return explicit;
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  return base
    ? `${base}/storage/v1/object/public/Webpage_images/logo/rank_sample.png`
    : "/rank_sample.png";
}

function getAirwallexEnv(): "demo" | "prod" {
  const env = (process.env.NEXT_PUBLIC_AIRWALLEX_ENV || "").trim().toLowerCase();
  if (env === "demo" || env === "sandbox" || env === "test") return "demo";
  return "prod";
}

async function resolveAirwallexPaymentsApi(
  env: "demo" | "prod"
): Promise<AirwallexPaymentsApi> {
  const sdk =
    typeof window !== "undefined"
      ? window.AirwallexComponentsSDK ||
        window._AirwallexSDKs?.payment ||
        window.Airwallex
      : undefined;
  if (!sdk) {
    throw new Error("付款 SDK 尚未準備好，請稍候再試。");
  }

  if (typeof sdk.redirectToCheckout === "function") {
    return {
      redirectToCheckout: (props) => sdk.redirectToCheckout!(props),
    };
  }

  let payments: AirwallexPaymentsApi | undefined;
  if (typeof sdk.init === "function") {
    const initResult = await sdk.init({
      env,
      enabledElements: ["payments"],
    });
    const maybeResult =
      initResult && typeof initResult === "object"
        ? (initResult as { payments?: AirwallexPaymentsApi })
        : null;
    payments = maybeResult?.payments;
  }

  if (!payments && sdk.payments) {
    payments = sdk.payments;
  }

  if (!payments && typeof sdk.createElement === "function") {
    const maybePayments = sdk.createElement("payments") as AirwallexPaymentsApi | undefined;
    if (maybePayments && typeof maybePayments.redirectToCheckout === "function") {
      payments = maybePayments;
    }
  }

  if (!payments || typeof payments.redirectToCheckout !== "function") {
    throw new Error("付款 SDK 初始化失敗，請重新整理後再試。");
  }
  return payments;
}

function hasAirwallexSdk(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.AirwallexComponentsSDK ||
      window._AirwallexSDKs?.payment ||
      window.Airwallex
  );
}

function ensureAirwallexScript(): void {
  if (typeof document === "undefined") return;
  const existing = document.querySelector<HTMLScriptElement>(
    `script[src="${AIRWALLEX_SDK_SRC}"]`
  );
  if (existing) return;
  const script = document.createElement("script");
  script.src = AIRWALLEX_SDK_SRC;
  script.async = true;
  script.setAttribute("data-airwallex-sdk", "true");
  document.head.appendChild(script);
}

async function waitForAirwallexSdkReady(timeoutMs = 10000): Promise<boolean> {
  if (hasAirwallexSdk()) return true;
  ensureAirwallexScript();
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (hasAirwallexSdk()) return true;
  }
  return hasAirwallexSdk();
}

function normalizeTurnstileErrorCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  return trimmed || null;
}

type AppScreen =
  | "login_mobile"
  | "register"
  | "login_role"
  | "login_student"
  | "subject_select"
  | "question_count_select"
  | "quiz"
  | "results"
  | "parent_dashboard"
  | "parent_session_detail"
  | "account_menu"
  | "practice_stamp_card"
  | "balance_view"
  | "payment_history"
  | "profile_edit"
  | "add_student_form"
  | "parent_student_select"
  | "check_ranking"
  | "forgot_password"
  | "payment";

const AUTH_REQUIRED_SCREENS = new Set<AppScreen>([
  "login_role",
  "login_student",
  "subject_select",
  "question_count_select",
  "quiz",
  "results",
  "parent_dashboard",
  "parent_session_detail",
  "account_menu",
  "practice_stamp_card",
  "balance_view",
  "payment_history",
  "profile_edit",
  "add_student_form",
  "parent_student_select",
  "check_ranking",
  "payment",
]);

const QUESTION_COUNT_OPTIONS = [10, 20, 30] as const;

interface SessionSummary {
  id: string;
  subject: string;
  questions_attempted: number;
  score: number;
  time_spent_seconds: number;
  created_at: string;
}

interface SessionDetailAnswer {
  student_answer: string;
  is_correct: boolean;
  question_order: number | null;
  question: Question;
}

/** Nightly cache from student_grade_rankings; see get_parent_student_grade_rank RPC */
interface ParentGradeRankPayload {
  has_snapshot: boolean;
  error?: string;
  /** Canonical subject key (Math / Chinese / English) when snapshot exists */
  subject?: string;
  calculated_at?: string;
  grade_level?: string;
  student_id?: string;
  student_name?: string;
  lifetime_questions?: number;
  session_count_in_avg?: number;
  last_10_avg_correct_pct?: number;
  rank_in_grade?: number | null;
  total_eligible_in_grade?: number;
  is_eligible?: boolean;
}

type CheckRankingScopeKey = "grade" | "district" | "school";

type CheckRankingUiState =
  | { kind: "idle" }
  | { kind: "loading" }
  | {
      kind: "success";
      scopeKey: CheckRankingScopeKey;
      subjectKey: string;
      rank: number;
      total: number;
      last10Avg: number;
      calculatedAt: string | null;
      summaryLine: string;
    }
  | { kind: "not_eligible" }
  | { kind: "needs_school" }
  | { kind: "tiny_cohort" }
  | { kind: "error"; message: string };

interface QuotaUsageRecord {
  id: string;
  date: string;
  student_name: string;
  questions_practiced: number;
}

interface MobileQuotaSummary {
  is_paid: boolean;
  total_balance: number;
  opening_balance: number;
  records: QuotaUsageRecord[];
}

type ParentBalanceView = MobileQuotaSummary;

type MobileQuotaRemaining = {
  is_paid: boolean;
  total_balance: number;
};

type SubmitAnswerRpcArgs = {
  p_session_id: string;
  p_question_id: string;
  p_student_answer: string;
  p_is_correct: boolean;
  p_question_order: number;
};

const INSUFFICIENT_BALANCE_ERROR_RE = /(餘額不足|配額不足|quota|insufficient)/i;
const QUIZ_LATENCY_POLICY_VERSION = "quiz-fast-path-v1";
const QUIZ_SUBMIT_RETRYABLE_ERROR_RE =
  /(timeout|timed out|network|failed to fetch|fetch failed|connection|econnreset|etimedout|service unavailable|bad gateway|gateway timeout|temporarily unavailable|too many requests|rate limit)/i;
const QUIZ_ADVANCE_WARNING_MS = 1000;
const QUIZ_RESULT_SCREEN_WARNING_MS = 1200;
const QUIZ_FINAL_PERSIST_WARNING_MS = 5000;
const QUIZ_BACKGROUND_FINALIZE_WARNING_MS = 4000;

function logAntiMissingQuizSubmitLatency(event: string, payload: Record<string, unknown>) {
  console.info(
    `[anti-missing][quiz][submit-latency] ${event} ${JSON.stringify({
      policy_version: QUIZ_LATENCY_POLICY_VERSION,
      ...payload,
    })}`
  );
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "";
}

type MobileQuotaSummaryRequest = {
  mobileNumber: string;
  subject?: string;
  year?: number;
  month?: number;
};

async function fetchMobileQuotaSummary({
  mobileNumber,
  subject,
  year,
  month,
}: MobileQuotaSummaryRequest): Promise<MobileQuotaSummary | null> {
  const mobile = mobileNumber.trim();
  if (!mobile) return null;
  const res = await fetch("/api/quota/mobile-summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mobile_number: mobile,
      subject: subject || "all",
      year,
      month,
    }),
  });
  const payload = (await res.json().catch(() => null)) as
    | { data?: MobileQuotaSummary; error?: string }
    | null;
  if (!res.ok) {
    throw new Error(payload?.error || "未能讀取題目配額");
  }
  return payload?.data ?? null;
}

async function fetchMobileQuotaRemaining(
  mobileNumber: string
): Promise<MobileQuotaRemaining | null> {
  const mobile = mobileNumber.trim();
  if (!mobile) return null;
  const res = await fetch("/api/quota/mobile-remaining", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mobile_number: mobile }),
  });
  const payload = (await res.json().catch(() => null)) as
    | { data?: MobileQuotaRemaining; error?: string }
    | null;
  if (!res.ok) {
    throw new Error(payload?.error || "未能讀取題目配額");
  }
  return payload?.data ?? null;
}

async function fetchStudentBalanceWithFallback(
  studentId: string,
  subjectKey: string,
  mobileNumber: string
): Promise<StudentBalance | null> {
  const remaining = await fetchMobileQuotaRemaining(mobileNumber);
  if (!remaining) {
    return null;
  }

  return {
    id: studentId,
    student_id: studentId,
    subject: subjectKey,
    remaining_questions: remaining.total_balance,
  };
}

async function submitAnswerWithQuotaFallback(
  params: SubmitAnswerRpcArgs & { studentId: string }
): Promise<void> {
  const { studentId, ...rpcParams } = params;
  const { error: ansErr } = await supabase.rpc("submit_answer", rpcParams);
  if (!ansErr) return;

  const message = String(ansErr.message || "");
  const isSharedPoolFallbackError =
    message.includes(FREE_TIER_MONTHLY_CAP_ERROR) || INSUFFICIENT_BALANCE_ERROR_RE.test(message);
  if (!isSharedPoolFallbackError) {
    throw ansErr;
  }

  const res = await fetch("/api/quiz/submit-answer-bonus", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: rpcParams.p_session_id,
      studentId,
      questionId: rpcParams.p_question_id,
      studentAnswer: rpcParams.p_student_answer,
      isCorrect: rpcParams.p_is_correct,
      questionOrder: rpcParams.p_question_order,
    }),
  });
  const payload = (await res.json().catch(() => null)) as
    | { error?: string }
    | null;
  if (!res.ok) {
    const errMsg = payload?.error || "提交答案失敗。";
    logAntiMissingQuizSubmitLatency("shared-fallback-failed", {
      session_id: rpcParams.p_session_id,
      question_order: rpcParams.p_question_order,
      retryable: QUIZ_SUBMIT_RETRYABLE_ERROR_RE.test(errMsg),
      error_message: errMsg.slice(0, 160),
    });
    throw new Error(errMsg);
  }
}

async function fetchParentBalanceViewWithFallback(
  mobileNumber: string,
  subjectKey: string,
  year: number,
  month: number
): Promise<ParentBalanceView | null> {
  return fetchMobileQuotaSummary({
    mobileNumber,
    subject: subjectKey,
    year,
    month,
  });
}

interface ParentPaymentHistoryRow {
  id: string;
  paid_at: string | null;
  created_at: string | null;
  final_amount_hkd: number | null;
  payment_method: string | null;
  payment_method_label: string | null;
  payment_method_type: string | null;
  payment_method_brand: string | null;
}

type ParentTier = "free" | "paid";

interface ParentTierStatus {
  tier: ParentTier;
  is_paid: boolean;
  paid_until?: string | null;
  tier_label: string;
  hk_wallet_oneoff_enabled?: boolean;
}

interface DiscountValidationResult {
  valid: boolean;
  code: string | null;
  discount_percent: number;
  salesperson: string | null;
}

function isShortAnswer(q: Question): boolean {
  return q.opt_a == null && q.opt_b == null && q.opt_c == null && q.opt_d == null;
}

function getOptionValueByAnswer(question: Question, answer: string | null | undefined): string | null {
  const key = String(answer || "").trim().toUpperCase();
  if (key === "A") return question.opt_a;
  if (key === "B") return question.opt_b;
  if (key === "C") return question.opt_c;
  if (key === "D") return question.opt_d;
  return null;
}

function formatAnswerWithValue(question: Question, answer: string | null | undefined): string {
  const raw = String(answer || "").trim();
  if (!raw) return "—";
  if (isShortAnswer(question)) return raw;
  const key = raw.toUpperCase();
  const optionValue = getOptionValueByAnswer(question, key);
  if (optionValue && optionValue.trim()) {
    return `${key} (${optionValue.trim()})`;
  }
  return key;
}

function hasImage(q: Question): boolean {
  return q.image_url != null && q.image_url.trim() !== "";
}

function getImagePublicUrl(q: Question): string | null {
  if (!q.image_url) return null;
  const match = q.image_url.match(STORAGE_PATH_RE);
  if (!match) return q.image_url;
  const path = decodeURIComponent(match[1]);
  const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

async function fetchAllQuestions(
  subject: string,
  gradeLevel: string
): Promise<Question[]> {
  const subjectPatterns = quizSubjectDbPatterns(subject);
  const all: Question[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("questions")
      .select("*")
      .ilikeAnyOf("subject", subjectPatterns)
      .eq("grade_level", gradeLevel)
      .eq("source", AI_QUESTION_SOURCE)
      .range(from, from + SUPABASE_PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...(data as Question[]).filter((q) => isAiQuestionSource(q.source)));
    if (data.length < SUPABASE_PAGE_SIZE) break;
    from += SUPABASE_PAGE_SIZE;
  }
  return all;
}

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function selectQuestions(
  all: Question[],
  weights: ParentWeight[],
  count: number
): Question[] {
  let pool = all;

  if (weights.length > 0) {
    const activeTypes = weights.filter((w) => w.weight_percentage > 0);
    if (activeTypes.length > 0) {
      const totalWeight = activeTypes.reduce(
        (s, w) => s + w.weight_percentage,
        0
      );
      const buckets: Question[][] = activeTypes.map((w) =>
        fisherYatesShuffle(
          all.filter(
            (q) => q.question_type.toLowerCase() === w.question_type.toLowerCase()
          )
        )
      );
      const selected: Question[] = [];
      const usedIds = new Set<string>();

      for (let wi = 0; wi < activeTypes.length; wi++) {
        const quota = Math.max(
          1,
          Math.round(
            (activeTypes[wi].weight_percentage / totalWeight) * count
          )
        );
        let picked = 0;
        for (const q of buckets[wi]) {
          if (picked >= quota || selected.length >= count) break;
          if (!usedIds.has(q.id)) {
            selected.push(q);
            usedIds.add(q.id);
            picked++;
          }
        }
      }

      if (selected.length < count) {
        const remainder = fisherYatesShuffle(
          all.filter((q) => !usedIds.has(q.id))
        );
        for (const q of remainder) {
          if (selected.length >= count) break;
          selected.push(q);
        }
      }

      pool = selected.slice(0, count);
      return applySpecialLimits(pool, all, count);
    }
  }

  return applySpecialLimits(fisherYatesShuffle(pool), all, count);
}

function applySpecialLimits(candidates: Question[], fullPool: Question[], count: number): Question[] {
  const result: Question[] = [];
  const usedIds = new Set<string>();
  let shortCount = 0;
  let imageCount = 0;

  for (const q of candidates) {
    if (result.length >= count) break;
    const sa = isShortAnswer(q);
    const img = hasImage(q);
    if (sa && shortCount >= MAX_SHORT_ANSWER) continue;
    if (img && imageCount >= MAX_IMAGE) continue;
    result.push(q);
    usedIds.add(q.id);
    if (sa) shortCount++;
    if (img) imageCount++;
  }

  if (result.length < count) {
    const extras = fisherYatesShuffle(
      fullPool.filter(
        (q) =>
          !usedIds.has(q.id) && !isShortAnswer(q) && !hasImage(q)
      )
    );
    for (const q of extras) {
      if (result.length >= count) break;
      result.push(q);
    }
  }

  return fisherYatesShuffle(result);
}

function preventContextMenu(e: React.MouseEvent) {
  e.preventDefault();
}

function preventQuizClipboard(e: React.ClipboardEvent) {
  const el = e.target;
  if (el instanceof HTMLInputElement && el.type === "text") {
    return;
  }
  e.preventDefault();
}

function preventQuizDragStart(e: React.DragEvent) {
  e.preventDefault();
}

export default function QuizApp() {
  const [screen, setScreen] = useState<AppScreen>("login_mobile");
  const [sharedTutorCode, setSharedTutorCode] = useState("");
  useEffect(() => {
    setSharedTutorCode(readTutorCodeFromSearch(window.location.search));
  }, []);
  const [mobileNumber, setMobileNumber] = useState("");
  const [loggedInParentId, setLoggedInParentId] = useState<string | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [balance, setBalance] = useState<StudentBalance | null>(null);
  const [quizPoolPreview, setQuizPoolPreview] = useState<Question[] | null>(null);

  const [questions, setQuestions] = useState<Question[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [textAnswer, setTextAnswer] = useState("");
  const [answers, setAnswers] = useState<AnswerRecord[]>([]);
  const [sessionChoices, setSessionChoices] = useState<Record<number, string>>({});
  const [practiceVisited, setPracticeVisited] = useState<Record<number, boolean>>(
    () => createInitialPracticeVisitState()
  );
  const [practiceSkipped, setPracticeSkipped] = useState<Record<number, boolean>>(
    {}
  );
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quizSubmitNotice, setQuizSubmitNotice] = useState<string | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const [showSpeedReminder, setShowSpeedReminder] = useState(false);
  const speedReminderShownRef = useRef(false);
  const answerTimestampsRef = useRef<number[]>([]);
  const pendingQuizSubmitPromisesRef = useRef<Set<Promise<void>>>(new Set());
  const activeSessionIdRef = useRef<string | null>(null);
  const priorPracticeSessionsRef = useRef<PriorSessionScore[]>([]);
  const priorHistoryKnownRef = useRef(false);
  const [quizTransition, setQuizTransition] = useState(0);
  const [encourageIndex, setEncourageIndex] = useState(0);
  const [quizSoundOn, setQuizSoundOn] = useState(true);
  const [sessionPracticeSummary, setSessionPracticeSummary] = useState<string | null>(null);
  const [practiceStampAwardFeedback, setPracticeStampAwardFeedback] =
    useState<PracticeStampAwardPayload | null>(null);
  useEffect(() => {
    setQuizSoundOn(getQuizSoundEnabled());
  }, []);

  useEffect(() => {
    activeSessionIdRef.current = sessionId;
  }, [sessionId]);

  const resetPendingQuizSubmitQueue = useCallback(() => {
    pendingQuizSubmitPromisesRef.current.clear();
  }, []);

  const trackPendingQuizSubmitPromise = useCallback((promise: Promise<void>) => {
    pendingQuizSubmitPromisesRef.current.add(promise);
    void promise.finally(() => {
      pendingQuizSubmitPromisesRef.current.delete(promise);
    });
  }, []);

  const waitForPendingQuizSubmissions = useCallback(async (timeoutMs: number) => {
    const pending = Array.from(pendingQuizSubmitPromisesRef.current);
    if (!pending.length) {
      return { timedOut: false, pendingCount: 0 };
    }
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const waitResult = await Promise.race([
      Promise.allSettled(pending).then(() => "settled" as const),
      new Promise<"timeout">((resolve) => {
        timeoutId = setTimeout(() => resolve("timeout"), timeoutMs);
      }),
    ]);
    if (timeoutId) clearTimeout(timeoutId);
    return {
      timedOut: waitResult === "timeout",
      pendingCount: pending.length,
    };
  }, []);

  const [parentSessions, setParentSessions] = useState<SessionSummary[]>([]);
  const [parentMonth, setParentMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [parentSubject, setParentSubject] = useState(PRIMARY_QUIZ_SUBJECT);
  const [parentDetailSession, setParentDetailSession] = useState<SessionSummary | null>(null);
  const [parentDetailAnswers, setParentDetailAnswers] = useState<SessionDetailAnswer[]>([]);
  
  const [chartData, setChartData] = useState<ChartDataPayload | null>(null);
  const [gradeRank, setGradeRank] = useState<ParentGradeRankPayload | null>(null);
  const [parentTierStatus, setParentTierStatus] = useState<ParentTierStatus>({
    tier: "free",
    is_paid: false,
    paid_until: null,
    tier_label: "免費用戶",
  });
  const [parentStudentSelectPurpose, setParentStudentSelectPurpose] = useState<
    "dashboard" | "check_ranking" | null
  >(null);
  const [checkRankingScope, setCheckRankingScope] = useState<CheckRankingScopeKey | "">("");
  const [checkRankingSubject, setCheckRankingSubject] = useState<string>("");
  const [checkRankingQueryLoading, setCheckRankingQueryLoading] = useState(false);
  const [checkRankingUi, setCheckRankingUi] = useState<CheckRankingUiState>({ kind: "idle" });
  const [checkRankingFilterError, setCheckRankingFilterError] = useState<string | null>(null);
  const [checkRankingDistrict, setCheckRankingDistrict] = useState("");
  const [checkRankingSchoolId, setCheckRankingSchoolId] = useState("");
  const [checkRankingSchools, setCheckRankingSchools] = useState<SchoolOption[]>([]);
  const [checkRankingSchoolsLoaded, setCheckRankingSchoolsLoaded] = useState(false);
  const hasLoginContext = mobileNumber.trim().length > 0 && students.length > 0;
  const authIntentRef = useRef(false);

  const markAuthIntent = useCallback(() => {
    authIntentRef.current = true;
  }, []);

  useEffect(() => {
    const resume = readGuoyuStudentResume();
    if (!resume?.mobileNumber || !resume.students?.length) return;
    if (hasLoginContext) return;
    const selected =
      resume.students.find((s) => s.id === resume.selectedStudentId) ??
      resume.students[0];
    markAuthIntent();
    setMobileNumber(resume.mobileNumber);
    setStudents(resume.students);
    setSelectedStudent(selected);
    setParentTierStatus({
      tier: resume.parentTier.tier,
      is_paid: resume.parentTier.is_paid,
      paid_until: resume.parentTier.paid_until,
      tier_label: resume.parentTier.tier_label,
    });
    if (resume.returnScreen === "payment") {
      clearGuoyuStudentResume();
      setScreen("payment");
      return;
    }
    if (resume.returnScreen === "guoyu_compose" || resume.returnScreen === "zhongwen_xiezuo") {
      return;
    }
    clearGuoyuStudentResume();
    setScreen("subject_select");
  }, [hasLoginContext, markAuthIntent]);

  useEffect(() => {
    if (hasLoginContext) return;
    if (screen !== "login_mobile") return;
    pushGtmEventOncePerSession("anon_visit", {
      screen_name: "login_mobile",
    });
  }, [hasLoginContext, screen]);

  useEffect(() => {
    if (hasLoginContext) return;
    if (screen !== "login_mobile") return;
    const timer = window.setTimeout(() => {
      if (authIntentRef.current) return;
      pushGtmEventOncePerSession("anon_engaged_30s_no_auth", {
        screen_name: "login_mobile",
        engaged_seconds: 30,
      });
    }, 30000);
    return () => window.clearTimeout(timer);
  }, [hasLoginContext, screen]);

  useEffect(() => {
    if (!AUTH_REQUIRED_SCREENS.has(screen)) return;
    if (hasLoginContext) return;
    setSelectedStudent(null);
    setSelectedSubject(null);
    setBalance(null);
    setScreen("login_mobile");
  }, [hasLoginContext, screen]);

  const refreshParentTierStatus = useCallback(async () => {
    const mobile = mobileNumber.trim();
    if (!mobile) {
      setParentTierStatus({
        tier: "free",
        is_paid: false,
        paid_until: null,
        tier_label: "免費用戶",
      });
      return;
    }
    try {
      const { data, error: rpcErr } = await supabase.rpc("get_parent_tier_status", {
        p_mobile: mobile,
      });
      if (rpcErr) throw rpcErr;
      const result = data as ParentTierStatus | null;
      if (result) {
        setParentTierStatus({
          tier: result.tier === "paid" ? "paid" : "free",
          is_paid: Boolean(result.is_paid),
          paid_until: result.paid_until ?? null,
          tier_label: result.tier_label || (result.is_paid ? "月費用戶" : "免費用戶"),
          hk_wallet_oneoff_enabled: result.hk_wallet_oneoff_enabled === true,
        });
      }
    } catch {
      setParentTierStatus({
        tier: "free",
        is_paid: false,
        paid_until: null,
        tier_label: "免費用戶",
      });
    }
  }, [mobileNumber]);

  useEffect(() => {
    if (screen !== "check_ranking") return;
    if (!mobileNumber.trim()) return;
    let cancelled = false;
    void (async () => {
      const { data, error: rpcErr } = await supabase.rpc("get_parent_profile", {
        p_mobile: mobileNumber.trim(),
      });
      if (cancelled || rpcErr || !data) return;
      const studentsPayload = (data as { students?: { id: string; school_id: string | null }[] }).students;
      if (!studentsPayload?.length) return;
      setStudents((prev) =>
        prev.map((s) => {
          const row = studentsPayload.find((x) => x.id === s.id);
          return row ? { ...s, school_id: row.school_id } : s;
        })
      );
      setSelectedStudent((cur) => {
        if (!cur) return cur;
        const row = studentsPayload.find((x) => x.id === cur.id);
        return row ? { ...cur, school_id: row.school_id } : cur;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [screen, mobileNumber]);

  useEffect(() => {
    if (screen !== "check_ranking") return;
    setCheckRankingScope("");
    setCheckRankingSubject("");
    setCheckRankingDistrict("");
    setCheckRankingSchoolId("");
    setCheckRankingUi({ kind: "idle" });
    setCheckRankingFilterError(null);
    setCheckRankingQueryLoading(false);
  }, [screen, selectedStudent?.id]);

  useEffect(() => {
    if (screen !== "check_ranking") return;
    let cancelled = false;
    setCheckRankingSchoolsLoaded(false);
    void supabase.rpc("get_schools").then(({ data }) => {
      if (cancelled) return;
      if (data) setCheckRankingSchools(data as SchoolOption[]);
      setCheckRankingSchoolsLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [screen]);

  useEffect(() => {
    if (screen !== "check_ranking") return;
    if (!checkRankingSchoolsLoaded || !selectedStudent?.school_id) return;
    const own = checkRankingSchools.find((s) => s.id === selectedStudent.school_id);
    if (!own) return;
    setCheckRankingDistrict((prev) => (prev.trim() ? prev : own.district));
    setCheckRankingSchoolId((prev) => {
      if (checkRankingScope === "school" && !prev) return own.id;
      return prev;
    });
  }, [
    screen,
    checkRankingSchoolsLoaded,
    checkRankingSchools,
    selectedStudent?.id,
    selectedStudent?.school_id,
    checkRankingScope,
  ]);

  const handleMobileSubmit = useCallback(async () => {
    if (!mobileNumber.trim() || !pinInput.trim()) return;
    markAuthIntent();
    pushGtmEventOncePerSession("login_attempt", {
      auth_method: "mobile_pin",
      screen_name: "login_mobile",
    });
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/mobile-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile: mobileNumber.trim(),
          pin: pinInput.trim(),
        }),
      });
      const result = (await res.json()) as {
        parent_found?: boolean;
        parent_id?: string | null;
        students?: Student[];
        tier?: ParentTier;
        is_paid?: boolean;
        paid_until?: string | null;
        tier_label?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(result.error || "登入失敗，請重試。");
      }
      if (!result.parent_found)
        throw new Error("找不到此電話號碼的帳戶，請先註冊。");
      if (!result.students || result.students.length === 0)
        throw new Error("密碼不正確，請重試。");

      setStudents(result.students);
      setLoggedInParentId(
        result.parent_id ??
          result.students[0]?.parent_id ??
          null
      );
      setParentTierStatus({
        tier: result.tier === "paid" ? "paid" : "free",
        is_paid: Boolean(result.is_paid),
        paid_until: result.paid_until ?? null,
        tier_label:
          result.tier_label ||
          (result.tier === "paid" || result.is_paid ? "月費用戶" : "免費用戶"),
      });
      pushGtmEventOncePerSession("login_success", {
        auth_method: "mobile_pin",
        screen_name: "login_mobile",
      });
      setScreen("login_role");
    } catch (err) {
      setError(err instanceof Error ? err.message : "登入失敗，請重試。");
    } finally {
      setLoading(false);
    }
  }, [markAuthIntent, mobileNumber, pinInput]);

  const handleRegister = useCallback(
    async (form: {
      studentName: string;
      pinCode: string;
      avatarStyle: string;
      gradeLevel: string;
      email: string;
      schoolId: string | null;
      referralCode: string;
    }) => {
      if (!mobileNumber.trim()) return;
      markAuthIntent();
      pushGtmEventOncePerSession("register_submit_attempt", {
        screen_name: "register",
      });
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mobile: mobileNumber.trim(),
            studentName: form.studentName,
            pinCode: form.pinCode,
            avatarStyle: form.avatarStyle,
            gradeLevel: form.gradeLevel,
            email: form.email || null,
            schoolId: form.schoolId,
            referralCode: form.referralCode || null,
          }),
        });
        const payload = (await res.json().catch(() => null)) as {
          student?: Student;
          error?: string;
        } | null;
        if (!res.ok || !payload?.student) {
          throw new Error(payload?.error || "註冊失敗，請重試。");
        }

        setSelectedStudent(payload.student);
        setStudents([payload.student]);
        setLoggedInParentId(payload.student.parent_id ?? null);
        await refreshParentTierStatus();
        pushGtmEventOncePerSession("register_success", {
          screen_name: "register",
          grade_level: form.gradeLevel,
        });
        setScreen("subject_select");
      } catch (err) {
        setError(err instanceof Error ? err.message : "註冊失敗，請重試。");
      } finally {
        setLoading(false);
      }
    },
    [markAuthIntent, mobileNumber, refreshParentTierStatus]
  );

  const handleStudentSelect = useCallback((student: Student) => {
    setSelectedStudent(student);
    clearPracticeStampCardDismissForSession();
    setScreen("subject_select");
  }, []);

  const handleAddStudentSubmit = useCallback(
    async (form: { studentName: string; avatarStyle: string; gradeLevel: string; schoolId: string | null }) => {
      if (!mobileNumber.trim()) return;
      if (!pinInput.trim()) {
        setError("登入狀態已失效，請重新登入後再試。");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const { data, error: rpcErr } = await supabase.rpc("add_student_to_parent", {
          p_mobile_number: mobileNumber.trim(),
          p_student_name: form.studentName,
          p_pin_code: pinInput.trim(),
          p_avatar_style: form.avatarStyle,
          p_grade_level: form.gradeLevel,
          p_school_id: form.schoolId,
        });
        if (rpcErr) throw rpcErr;
        if (data && (data as { error?: string }).error) throw new Error((data as { error: string }).error);
        const newStudent = data as Student;
        setStudents((prev) => [...prev, newStudent]);
        await refreshParentTierStatus();
        setScreen("account_menu");
      } catch (err) {
        const fallbackError = "新增學生失敗，請重試。";
        const rawMessage = err instanceof Error ? err.message : fallbackError;
        const isDuplicateGradeError = /每個年級只可新增一位學生|同年級|same grade/i.test(rawMessage);
        setError(
          isDuplicateGradeError
            ? "因系統紀錄已有同年級學生而未能添加，如有查詢，請電郵至 cs@gearupquiz.com"
            : rawMessage
        );
      } finally {
        setLoading(false);
      }
    },
    [mobileNumber, pinInput, refreshParentTierStatus]
  );

  const loadParentSessions = async (
    studentId: string,
    subject: string,
    year: number,
    month: number
  ) => {
    setLoading(true);
    setError(null);
    try {
      const [sessRes, chartRes, rankRes] = await Promise.all([
        supabase.rpc("get_parent_sessions", {
          p_student_id: studentId,
          p_subject: subject,
          p_year: year,
          p_month: month,
        }),
        supabase.rpc("get_student_chart_data", {
          p_student_id: studentId,
          p_subject: subject,
        }),
        supabase.rpc("get_parent_student_grade_rank", {
          p_student_id: studentId,
          p_subject: subject,
        }),
      ]);
      if (sessRes.error) throw sessRes.error;
      if (chartRes.error) throw chartRes.error;
      setParentSessions((sessRes.data as SessionSummary[]) || []);
      setChartData(chartRes.data as ChartDataPayload | null);
      if (rankRes.error) {
        setGradeRank({ has_snapshot: false, error: rankRes.error.message });
      } else {
        setGradeRank(
          (rankRes.data as ParentGradeRankPayload | null) ?? { has_snapshot: false }
        );
      }
      setScreen("parent_dashboard");
      const stu = students.find((x) => x.id === studentId);
      void logParentDashboardView({
        parentId: stu?.parent_id ?? loggedInParentId,
        studentId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入練習記錄。");
    } finally {
      setLoading(false);
    }
  };

  const handleCheckRankingScopeChange = useCallback((s: CheckRankingScopeKey | "") => {
    setCheckRankingScope(s);
    setCheckRankingUi({ kind: "idle" });
    setCheckRankingFilterError(null);
    if (s === "grade") {
      setCheckRankingDistrict("");
      setCheckRankingSchoolId("");
    } else if (s === "district") {
      setCheckRankingSchoolId("");
    }
  }, []);

  const handleCheckRankingDistrictChange = useCallback(
    (district: string) => {
      setCheckRankingDistrict(district);
      setCheckRankingSchoolId((prev) => {
        if (!prev) return prev;
        const stillValid = checkRankingSchools.some(
          (sch) => sch.id === prev && sch.district === district
        );
        return stillValid ? prev : "";
      });
      setCheckRankingUi({ kind: "idle" });
      setCheckRankingFilterError(null);
    },
    [checkRankingSchools]
  );

  const handleOpenCheckRanking = useCallback(() => {
    setCheckRankingScope("");
    setCheckRankingSubject("");
    setCheckRankingDistrict("");
    setCheckRankingSchoolId("");
    setCheckRankingUi({ kind: "idle" });
    setCheckRankingFilterError(null);
    setCheckRankingQueryLoading(false);
    if (students.length > 1) {
      setParentStudentSelectPurpose("check_ranking");
      setScreen("parent_student_select");
      return;
    }
    const only = students[0];
    if (only) {
      setSelectedStudent(only);
      setScreen("check_ranking");
    }
  }, [students]);

  const handleCheckRankingQuery = useCallback(async () => {
    setCheckRankingFilterError(null);
    if (!selectedStudent) {
      setCheckRankingFilterError("請先選擇學生。");
      return;
    }
    if (!checkRankingScope || !checkRankingSubject) {
      setCheckRankingFilterError("請選擇範圍同科目。");
      return;
    }
    if (checkRankingScope === "district" && !checkRankingDistrict.trim()) {
      setCheckRankingFilterError("請先選擇地區。");
      return;
    }
    if (checkRankingScope === "school") {
      if (!checkRankingDistrict.trim()) {
        setCheckRankingFilterError("請先選擇地區。");
        return;
      }
      if (!checkRankingSchoolId) {
        setCheckRankingFilterError("請先選擇學校。");
        return;
      }
    }
    if (!parentTierStatus.is_paid) {
      setCheckRankingUi({
        kind: "error",
        message:
          "檢查排名只供月費用戶使用。升級月費會員後，即可比較全港同級／比較地區／比較學校表現。",
      });
      return;
    }
    if (!pinInput.trim() || !mobileNumber.trim()) {
      setCheckRankingFilterError("登入狀態已失效，請重新登入後再試。");
      return;
    }

    const subjectKey = checkRankingSubject;
    setCheckRankingQueryLoading(true);
    setCheckRankingUi({ kind: "loading" });

    try {
      if (checkRankingScope === "grade") {
        const { data, error } = await supabase.rpc("get_parent_student_grade_rank", {
          p_student_id: selectedStudent.id,
          p_subject: subjectKey,
        });
        if (error) {
          setCheckRankingUi({ kind: "error", message: "未能載入排名，請稍後再試。" });
          return;
        }
        const rank = data as ParentGradeRankPayload | null;
        if (!rank || !rank.has_snapshot) {
          setCheckRankingUi({ kind: "error", message: "未能載入排名，請稍後再試。" });
          return;
        }
        if (rank.is_eligible !== true) {
          setCheckRankingUi({ kind: "not_eligible" });
          return;
        }
        const rnk = rank.rank_in_grade;
        const tot = rank.total_eligible_in_grade ?? 0;
        if (rnk == null || tot < 2) {
          setCheckRankingUi({ kind: "tiny_cohort" });
          return;
        }
        const displayName = (rank.student_name || selectedStudent.student_name).trim() || "學生";
        const summaryLine = `${displayName} 喺全港同級（${subjectDisplayLabel(
          subjectKey
        )}）排第 ${rnk} 名（共 ${tot} 人）`;
        setCheckRankingUi({
          kind: "success",
          scopeKey: "grade",
          subjectKey,
          rank: rnk,
          total: tot,
          last10Avg: Number(rank.last_10_avg_correct_pct ?? 0),
          calculatedAt: rank.calculated_at ?? null,
          summaryLine,
        });
        return;
      }

      const schoolId = selectedStudent.school_id ?? null;
      if ((checkRankingScope === "district" || checkRankingScope === "school") && !schoolId) {
        setCheckRankingUi({ kind: "needs_school" });
        return;
      }

      const scopeParam = checkRankingScope === "district" ? "district" : "school";
      const districtArg =
        checkRankingScope === "district" ? checkRankingDistrict.trim() || null : null;
      const schoolArg =
        checkRankingScope === "school" ? checkRankingSchoolId || null : null;
      const { data, error } = await supabase.rpc("parent_check_ranking_peer", {
        p_mobile_number: mobileNumber.trim(),
        p_pin_code: pinInput.trim(),
        p_student_id: selectedStudent.id,
        p_subject: subjectKey,
        p_scope: scopeParam,
        p_district: districtArg,
        p_school_id: schoolArg,
      });

      if (error) {
        setCheckRankingUi({ kind: "error", message: "未能載入排名，請稍後再試。" });
        return;
      }

      const payload = data as Record<string, unknown> | null;
      if (!payload || typeof payload !== "object") {
        setCheckRankingUi({ kind: "error", message: "未能載入排名，請稍後再試。" });
        return;
      }

      const errCode = payload.error as string | undefined;
      if (errCode === "not_eligible") {
        setCheckRankingUi({ kind: "not_eligible" });
        return;
      }
      if (errCode === "needs_school") {
        setCheckRankingUi({ kind: "needs_school" });
        return;
      }
      if (errCode === "tiny_cohort") {
        setCheckRankingUi({ kind: "tiny_cohort" });
        return;
      }
      if (errCode === "not_paid") {
        setCheckRankingUi({
          kind: "error",
          message:
            "檢查排名只供月費用戶使用。升級月費會員後，即可比較全港同級／比較地區／比較學校表現。",
        });
        return;
      }

      if (payload.ok === true) {
        const rnk = Number(payload.rank_in_cohort);
        const tot = Number(payload.total_eligible_in_cohort);
        const avg = Number(payload.last_10_avg_correct_pct);
        const scopeLabel = checkRankingScope === "district" ? "比較地區" : "比較學校";
        const displayName = String(payload.student_name || selectedStudent.student_name).trim() || "學生";
        const summaryLine = `${displayName} 喺${scopeLabel}（${subjectDisplayLabel(
          subjectKey
        )}）排第 ${rnk} 名（共 ${tot} 人）`;
        setCheckRankingUi({
          kind: "success",
          scopeKey: checkRankingScope,
          subjectKey,
          rank: rnk,
          total: tot,
          last10Avg: avg,
          calculatedAt: null,
          summaryLine,
        });
        return;
      }

      setCheckRankingUi({ kind: "error", message: "未能載入排名，請稍後再試。" });
    } finally {
      setCheckRankingQueryLoading(false);
    }
  }, [
    selectedStudent,
    checkRankingScope,
    checkRankingSubject,
    checkRankingDistrict,
    checkRankingSchoolId,
    parentTierStatus.is_paid,
    pinInput,
    mobileNumber,
  ]);

  const handleParentMonthChange = (year: number, month: number) => {
    if (!selectedStudent) return;
    setParentMonth({ year, month });
    loadParentSessions(selectedStudent.id, parentSubject, year, month);
  };

  const handleViewSessionDetail = async (session: SessionSummary) => {
    setLoading(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc("get_session_detail", {
        p_session_id: session.id,
      });
      if (rpcErr) throw rpcErr;
      const result = data as { session: SessionSummary; answers: SessionDetailAnswer[] };
      setParentDetailSession(session);
      setParentDetailAnswers(result.answers || []);
      setScreen("parent_session_detail");
    } catch {
      setError("無法載入練習詳情。");
    } finally {
      setLoading(false);
    }
  };

  const handleSubjectSelect = useCallback(
    async (subject: string) => {
      if (!selectedStudent) return;
      setLoading(true);
      setError(null);
      try {
        const balRecord = await fetchStudentBalanceWithFallback(
          selectedStudent.id,
          subject,
          mobileNumber
        );
        if (balRecord && balRecord.remaining_questions >= 0 && balRecord.remaining_questions <= 0) {
          throw new Error("你的免費練習題目額度已用完，請聯絡家長升級成為月費用戶以繼續使用。");
        }

        setBalance(balRecord);
        setSelectedSubject(subject);
        const poolPreview = await fetchAllQuestions(
          subject,
          selectedStudent.grade_level
        );
        setQuizPoolPreview(poolPreview);
        setScreen("question_count_select");
      } catch (err) {
        setError(err instanceof Error ? err.message : "無法開始測驗。");
      } finally {
        setLoading(false);
      }
    },
    [selectedStudent, mobileNumber]
  );

  const handleQuizStart = async (count: number, enabledTypes: string[]) => {
    if (!selectedStudent || !selectedSubject) return;
    if (!isAtLeastOneQuestionTypeEnabled(enabledTypes)) {
      setError(buildQuestionTypeMixAllOffMessage());
      return;
    }
    if (balance && balance.remaining_questions >= 0 && balance.remaining_questions < count) {
      setError(`餘額不足，你只剩 ${balance.remaining_questions} 題，請選擇較少的題數。`);
      return;
    }
    setError(null);
    await startQuiz(selectedStudent, selectedSubject, count, enabledTypes);
  };

  const startQuiz = async (
    student: Student,
    subject: string,
    count: number = 10,
    enabledQuestionTypes?: string[]
  ) => {
    resetPendingQuizSubmitQueue();
    setLoading(true);
    setCurrentIndex(0);
    setTextAnswer("");
    setAnswers([]);
    setSessionChoices({});
    setPracticeVisited(createInitialPracticeVisitState());
    setPracticeSkipped({});
    startTimeRef.current = Date.now();
    setShowSpeedReminder(false);
    speedReminderShownRef.current = false;
    answerTimestampsRef.current = [];

    try {
      const allQuestions = await fetchAllQuestions(subject, student.grade_level);
      const poolTypes = distinctQuestionTypesFromPool(allQuestions);
      const enabledTypes =
        enabledQuestionTypes && enabledQuestionTypes.length > 0
          ? enabledQuestionTypes
          : poolTypes;
      const typesAllOn = allTypesEnabledInMix(poolTypes, enabledTypes);
      const typeFilteredPool = filterQuestionsByEnabledTypes(
        allQuestions,
        enabledTypes
      );
      const drawPlan = planQuizQuestionDraw({
        subjectKey: subject,
        gradeLevel: student.grade_level,
        requestedCount: count,
        totalPoolSize: allQuestions.length,
        filteredPoolSize: typeFilteredPool.length,
        allTypesEnabled: typesAllOn,
      });
      if (drawPlan.strictErrorMessage) {
        throw new Error(drawPlan.strictErrorMessage);
      }

      const { data: weights } = await supabase
        .from("parent_weights")
        .select("*")
        .eq("student_id", student.id)
        .ilikeAnyOf("subject", quizSubjectDbPatterns(subject));

      const composedWeights = composeWeightsWithEnabledTypes(
        (weights as ParentWeight[]) || [],
        enabledTypes
      );
      const selected = selectQuestions(
        typeFilteredPool,
        composedWeights,
        drawPlan.effectiveCount
      );
      if (typesAllOn && selected.length < count) {
        throw new Error(
          buildStrictAiQuestionPoolErrorMessage({
            subjectKey: subject,
            gradeLevel: student.grade_level,
            requestedCount: count,
            availableCount: selected.length,
          })
        );
      }

      const { data: session, error: sessErr } = await supabase.rpc(
        "create_quiz_session",
        { p_student_id: student.id, p_subject: subject }
      );
      if (sessErr) throw sessErr;

    setQuestions(selected);
    setSessionId((session as { id: string }).id);
    setEncourageIndex(Math.floor(Math.random() * 3));
    setQuizTransition(0);
    setSessionPracticeSummary(null);
    priorPracticeSessionsRef.current = [];
    priorHistoryKnownRef.current = false;
    const createdSessionId = (session as { id: string }).id;
    void (async () => {
      try {
        const { data, error: chartErr } = await supabase.rpc("get_student_chart_data", {
          p_student_id: student.id,
          p_subject: subject,
        });
        if (chartErr) return;
        const payload = data as ChartDataPayload | null;
        priorPracticeSessionsRef.current = priorSessionsFromChart(payload?.sessions, createdSessionId);
        priorHistoryKnownRef.current = true;
      } catch (e) {
        console.error("practice comparison history", e);
      }
    })();
    setScreen("quiz");
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入測驗。");
    } finally {
      setLoading(false);
    }
  };

  const buildAnswerRecord = (question: Question, answer: string): AnswerRecord => {
    const isCorrect = isShortAnswer(question)
      ? answer.toLowerCase() === question.correct_answer.toLowerCase()
      : answer === question.correct_answer;
    return { question, studentAnswer: answer, isCorrect };
  };

  const mergeChoicesForCurrentQuestion = (
    choices: Record<number, string>
  ): Record<number, string> => {
    const currentQuestion = questions[currentIndex];
    if (currentQuestion && isShortAnswer(currentQuestion)) {
      const trimmed = textAnswer.trim();
      if (trimmed) return { ...choices, [currentIndex]: trimmed };
    }
    return choices;
  };

  const buildAnswerRecordsFromChoices = (
    choices: Record<number, string>
  ): AnswerRecord[] =>
    questions.map((q, i) => buildAnswerRecord(q, choices[i] ?? ""));

  const noteAnswerSpeedIfNeeded = () => {
    answerTimestampsRef.current.push(Date.now());
    if (!speedReminderShownRef.current && answerTimestampsRef.current.length >= 3) {
      const ts = answerTimestampsRef.current;
      const last3Duration = ts[ts.length - 1] - ts[ts.length - 3];
      if (last3Duration < 5000) {
        setShowSpeedReminder(true);
        speedReminderShownRef.current = true;
      }
    }
  };

  const completeQuizSession = async (
    updatedAnswers: AnswerRecord[],
    submitStartedAt: number
  ) => {
    if (!selectedStudent || !sessionId || !selectedSubject) return;
    const finalSessionId = sessionId;
    const finalStudent = selectedStudent;
    const finalSubject = selectedSubject;
    const newScore = updatedAnswers.filter((a) => a.isCorrect).length;
    const timeSpent = Math.round((Date.now() - startTimeRef.current) / 1000);
    const currentPct = currentAnswersPercent(updatedAnswers);
    const comparison = buildPracticeComparison(
      currentPct,
      priorPracticeSessionsRef.current,
      { historyKnown: priorHistoryKnownRef.current }
    );
    const summary = buildSessionPracticeSummary(updatedAnswers, finalSubject, comparison);
    const summaryParent = buildSessionPracticeSummaryForParent(
      updatedAnswers,
      finalSubject,
      finalStudent.student_name || "",
      comparison
    );
    setAnswers(updatedAnswers);
    setSessionPracticeSummary(summary);
    setScreen("results");
    const elapsedToResultsMs = Date.now() - submitStartedAt;
    logAntiMissingQuizSubmitLatency("result-screen-shown-fast", {
      session_id: finalSessionId,
      question_order: questions.length,
      elapsed_ms_to_results: elapsedToResultsMs,
    });
    if (elapsedToResultsMs > QUIZ_RESULT_SCREEN_WARNING_MS) {
      logAntiMissingQuizSubmitLatency("result-screen-latency-warning", {
        session_id: finalSessionId,
        question_order: questions.length,
        threshold_ms: QUIZ_RESULT_SCREEN_WARNING_MS,
        elapsed_ms_to_results: elapsedToResultsMs,
      });
    }
    void (async () => {
      const finalPersistStartedAt = Date.now();
      try {
        const pendingWait = await waitForPendingQuizSubmissions(350);
        if (pendingWait.timedOut) {
          logAntiMissingQuizSubmitLatency("pending-submit-timeout-before-results", {
            session_id: finalSessionId,
            pending_count: pendingWait.pendingCount,
            timeout_ms: 350,
          });
        }
        const { data: updateSessionData } = await supabase.rpc("update_quiz_session", {
          p_session_id: finalSessionId,
          p_questions_attempted: updatedAnswers.length,
          p_score: newScore,
          p_time_spent_seconds: timeSpent,
        });
        setPracticeStampAwardFeedback(
          parsePracticeStampAwardFromUpdateSession(updateSessionData)
        );
        await finalizeQuizAndSummary({
          finalAnswers: updatedAnswers,
          summary,
          summaryParent,
          sessionIdSnapshot: finalSessionId,
          studentSnapshot: finalStudent,
          subjectSnapshot: finalSubject,
        });
        const finalPersistElapsedMs = Date.now() - finalPersistStartedAt;
        logAntiMissingQuizSubmitLatency("final-submit-persisted", {
          session_id: finalSessionId,
          question_order: questions.length,
          elapsed_ms_persist: finalPersistElapsedMs,
          pending_count: pendingWait.pendingCount,
          pending_timed_out: pendingWait.timedOut,
        });
        if (finalPersistElapsedMs > QUIZ_FINAL_PERSIST_WARNING_MS) {
          logAntiMissingQuizSubmitLatency("final-submit-persist-latency-warning", {
            session_id: finalSessionId,
            question_order: questions.length,
            threshold_ms: QUIZ_FINAL_PERSIST_WARNING_MS,
            elapsed_ms_persist: finalPersistElapsedMs,
          });
        }
      } catch (finalErr) {
        const submitErrorMessage = getErrorMessage(finalErr) || "提交答案失敗。";
        const retryable = QUIZ_SUBMIT_RETRYABLE_ERROR_RE.test(submitErrorMessage);
        logAntiMissingQuizSubmitLatency("final-submit-background-failed", {
          session_id: finalSessionId,
          question_order: questions.length,
          elapsed_ms_persist: Date.now() - finalPersistStartedAt,
          retryable,
          error_message: submitErrorMessage.slice(0, 160),
        });
        if (activeSessionIdRef.current !== finalSessionId) {
          return;
        }
        if (submitErrorMessage.includes("重新登入")) {
          setError(submitErrorMessage);
          return;
        }
        setQuizSubmitNotice(
          retryable ? "網絡稍慢，系統已重試。請再按一次提交。" : submitErrorMessage
        );
      }
    })();
  };

  const persistAllAnswersAndFinish = async (choices: Record<number, string>) => {
    if (!selectedStudent || !sessionId || submitting) return;
    if (!practiceFinishEnabled(choices, questions.length)) return;
    const submitStartedAt = Date.now();
    setQuizSubmitNotice(null);
    const updatedAnswers = buildAnswerRecordsFromChoices(choices);
    setSubmitting(true);
    try {
      for (let i = 0; i < questions.length; i++) {
        const currentQuestion = questions[i]!;
        const answer = choices[i] ?? "";
        const record = updatedAnswers[i]!;
        const submitRpcPayload = {
          studentId: selectedStudent.id,
          p_session_id: sessionId,
          p_question_id: currentQuestion.id,
          p_student_answer: answer,
          p_is_correct: record.isCorrect,
          p_question_order: i + 1,
        };
        await submitAnswerWithQuotaFallback(submitRpcPayload);
      }
      if (balance && balance.remaining_questions >= 0) {
        setBalance({
          ...balance,
          remaining_questions: Math.max(
            balance.remaining_questions - questions.length,
            0
          ),
        });
      }
      await completeQuizSession(updatedAnswers, submitStartedAt);
    } catch (err) {
      const submitErrorMessage = getErrorMessage(err) || "提交答案失敗。";
      const retryable = QUIZ_SUBMIT_RETRYABLE_ERROR_RE.test(submitErrorMessage);
      logAntiMissingQuizSubmitLatency("submit-error-nonblocking", {
        session_id: sessionId,
        question_order: questions.length,
        retryable,
        error_message: submitErrorMessage.slice(0, 160),
      });
      if (submitErrorMessage.includes("重新登入")) {
        setError(submitErrorMessage);
      } else {
        setQuizSubmitNotice(
          retryable ? "網絡稍慢，系統已重試。請再按一次提交。" : submitErrorMessage
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const syncChoiceForCurrentIndex = useCallback(
    (value: string) => {
      const trimmed = value.trim();
      setSessionChoices((prev) => {
        if (!trimmed) {
          if (!(currentIndex in prev)) return prev;
          const next = { ...prev };
          delete next[currentIndex];
          return next;
        }
        if (prev[currentIndex] === trimmed) return prev;
        return { ...prev, [currentIndex]: trimmed };
      });
      if (trimmed) {
        setPracticeSkipped((prev) => clearPracticeSkippedForIndex(prev, currentIndex));
      }
    },
    [currentIndex]
  );

  const handleSubmitAnswer = async () => {
    const currentQuestion = questions[currentIndex];
    if (!currentQuestion || !isShortAnswer(currentQuestion)) return;
    const answer = textAnswer.trim();
    if (!answer) return;
    syncChoiceForCurrentIndex(answer);
    noteAnswerSpeedIfNeeded();
  };

  const handleSelectMcqOption = (label: string) => {
    if (submitting) return;
    if (getQuizSoundEnabled()) playClickSound();
    setSessionChoices((prev) => ({ ...prev, [currentIndex]: label }));
    setPracticeSkipped((prev) => clearPracticeSkippedForIndex(prev, currentIndex));
    noteAnswerSpeedIfNeeded();
  };

  const navigateToQuestionIndex = (nextIndex: number) => {
    if (submitting || nextIndex < 0 || nextIndex >= questions.length) return;
    const merged = mergeChoicesForCurrentQuestion(sessionChoices);
    const visitPatch = onPracticeNavigateAway(
      currentIndex,
      nextIndex,
      merged,
      practiceVisited,
      practiceSkipped
    );
    setPracticeVisited(visitPatch.visited);
    setPracticeSkipped(visitPatch.skipped);
    setSessionChoices(merged);
    setCurrentIndex(nextIndex);
    setTextAnswer(merged[nextIndex] ?? "");
    setQuizTransition((k) => k + 1);
    setEncourageIndex((e) => e + 1);
  };

  const handlePrevQuestion = () => {
    if (!canUsePracticePrev(currentIndex)) return;
    navigateToQuestionIndex(currentIndex - 1);
  };

  const handleNextQuestion = () => {
    if (!canUsePracticeNext(currentIndex, questions.length)) return;
    navigateToQuestionIndex(currentIndex + 1);
  };

  const handleFinishPractice = async () => {
    const merged = mergeChoicesForCurrentQuestion(sessionChoices);
    setSessionChoices(merged);
    await persistAllAnswersAndFinish(merged);
  };

  const finalizeQuizAndSummary = async ({
    finalAnswers,
    summary,
    summaryParent,
    sessionIdSnapshot,
    studentSnapshot,
    subjectSnapshot,
  }: {
    finalAnswers: AnswerRecord[];
    summary: string;
    summaryParent: string;
    sessionIdSnapshot: string;
    studentSnapshot: Student;
    subjectSnapshot: string | null;
  }): Promise<void> => {
    if (!subjectSnapshot) return;
    const finalizeStartedAt = Date.now();
    let rankGroupCount = 0;
    let rankUpsertFailures = 0;
    let summarySaveMs = 0;
    let balanceRefreshMs = 0;
    let rankUpsertMs = 0;
    if (sessionIdSnapshot) {
      const summarySaveStartedAt = Date.now();
      try {
        const { error: sumErr } = await supabase.rpc("save_session_practice_summaries", {
          p_session_id: sessionIdSnapshot,
          p_student_id: studentSnapshot.id,
          p_student_summary: summary,
          p_parent_summary: summaryParent,
        });
        if (sumErr) {
          rankUpsertFailures += 1;
          console.error("save_session_practice_summaries", sumErr);
        }
      } catch (e) {
        rankUpsertFailures += 1;
        console.error(e);
      } finally {
        summarySaveMs = Date.now() - summarySaveStartedAt;
      }
    }
    try {
      /* Balance is deducted per answered question in submit_answer (see supabase_question_balance_per_answer.sql). */
      if (activeSessionIdRef.current === sessionIdSnapshot) {
        const balanceRefreshStartedAt = Date.now();
        const balFresh = await fetchStudentBalanceWithFallback(
          studentSnapshot.id,
          subjectSnapshot,
          mobileNumber
        );
        if (balFresh) setBalance(balFresh as StudentBalance);
        balanceRefreshMs = Date.now() - balanceRefreshStartedAt;
      }

      const rankGroups: Record<string, { attempted: number; correct: number }> =
        {};
      for (const a of finalAnswers) {
        const rank = a.question.paper_rank;
        if (!rankGroups[rank])
          rankGroups[rank] = { attempted: 0, correct: 0 };
        rankGroups[rank].attempted++;
        if (a.isCorrect) rankGroups[rank].correct++;
      }

      const rankEntries = Object.entries(rankGroups);
      rankGroupCount = rankEntries.length;
      if (rankEntries.length > 0) {
        const rankUpsertStartedAt = Date.now();
        const rankResults = await Promise.allSettled(
          rankEntries.map(async ([rank, stats]) => {
            const { error: rankErr } = await supabase.rpc("upsert_rank_performance", {
              p_student_id: studentSnapshot.id,
              p_subject: subjectSnapshot,
              p_paper_rank: rank,
              p_attempted: stats.attempted,
              p_correct: stats.correct,
            });
            if (rankErr) throw rankErr;
          })
        );
        rankUpsertMs = Date.now() - rankUpsertStartedAt;
        rankUpsertFailures += rankResults.filter((result) => result.status === "rejected").length;
      }

      fetch("/api/send-quiz-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_id: studentSnapshot.id,
          session_id: sessionIdSnapshot,
          session_summary_parent: summaryParent,
        }),
      }).catch(() => {});
    } catch {
      // non-critical: don't block results
    } finally {
      const finalizeElapsedMs = Date.now() - finalizeStartedAt;
      logAntiMissingQuizSubmitLatency("result-background-finalize-finished", {
        session_id: sessionIdSnapshot,
        elapsed_ms_total: finalizeElapsedMs,
        elapsed_ms_summary_save: summarySaveMs,
        elapsed_ms_balance_refresh: balanceRefreshMs,
        elapsed_ms_rank_upsert: rankUpsertMs,
        rank_group_count: rankGroupCount,
        rank_upsert_failures: rankUpsertFailures,
      });
      if (finalizeElapsedMs > QUIZ_BACKGROUND_FINALIZE_WARNING_MS) {
        logAntiMissingQuizSubmitLatency("result-background-finalize-latency-warning", {
          session_id: sessionIdSnapshot,
          threshold_ms: QUIZ_BACKGROUND_FINALIZE_WARNING_MS,
          elapsed_ms_total: finalizeElapsedMs,
          rank_group_count: rankGroupCount,
          rank_upsert_failures: rankUpsertFailures,
        });
      }
    }
  };

  const handleRestart = () => {
    resetPendingQuizSubmitQueue();
    setScreen(selectedSubject ? "question_count_select" : "subject_select");
    setQuestions([]);
    setSessionId(null);
    setAnswers([]);
    setSessionChoices({});
    setPracticeVisited(createInitialPracticeVisitState());
    setPracticeSkipped({});
    setSessionPracticeSummary(null);
    priorPracticeSessionsRef.current = [];
    priorHistoryKnownRef.current = false;
    setQuizSubmitNotice(null);
    setError(null);
  };

  const handleBackToHome = () => {
    resetPendingQuizSubmitQueue();
    setScreen("login_role");
    setQuestions([]);
    setSessionId(null);
    setAnswers([]);
    setSessionChoices({});
    setPracticeVisited(createInitialPracticeVisitState());
    setPracticeSkipped({});
    setSessionPracticeSummary(null);
    priorPracticeSessionsRef.current = [];
    priorHistoryKnownRef.current = false;
    setQuizSubmitNotice(null);
    setError(null);
  };

  const handleLogout = () => {
    resetPendingQuizSubmitQueue();
    setScreen("login_mobile");
    setMobileNumber("");
    setLoggedInParentId(null);
    setStudents([]);
    setSelectedStudent(null);
    setPinInput("");
    setSelectedSubject(null);
    setBalance(null);
    setQuestions([]);
    setSessionId(null);
    setAnswers([]);
    setSessionChoices({});
    setPracticeVisited(createInitialPracticeVisitState());
    setPracticeSkipped({});
    setSessionPracticeSummary(null);
    priorPracticeSessionsRef.current = [];
    priorHistoryKnownRef.current = false;
    setQuizSubmitNotice(null);
    setParentTierStatus({
      tier: "free",
      is_paid: false,
      paid_until: null,
      tier_label: "免費用戶",
    });
    setParentStudentSelectPurpose(null);
    setError(null);
  };

  if (loading) return <LoadingScreen />;

  if (screen === "login_mobile") {
    return (
      <LoginMobileScreen
        mobileNumber={mobileNumber}
        setMobileNumber={setMobileNumber}
        pin={pinInput}
        setPin={setPinInput}
        onSubmit={handleMobileSubmit}
        onRegister={() => {
          markAuthIntent();
          pushGtmEventOncePerSession("register_start", {
            screen_name: "login_mobile",
            entry_point: "register_button",
          });
          setError(null);
          setScreen("register");
        }}
        onForgotPassword={() => { setError(null); setScreen("forgot_password"); }}
        error={error}
        setError={setError}
      />
    );
  }

  if (screen === "login_role") {
    return (
      <RoleSelectScreen
        onStudent={() => setScreen("login_student")}
        onParent={() => {
          const firstStudent = students[0];
          setParentStudentSelectPurpose("dashboard");
          if (students.length > 1) {
            setScreen("parent_student_select");
          } else if (firstStudent) {
            setSelectedStudent(firstStudent);
            loadParentSessions(firstStudent.id, parentSubject, parentMonth.year, parentMonth.month);
          }
        }}
        onCheckRanking={handleOpenCheckRanking}
        onAccount={() => setScreen("account_menu")}
        tierStatus={parentTierStatus}
        onUpgrade={() => setScreen("payment")}
        onBack={handleLogout}
      />
    );
  }

  if (screen === "account_menu") {
    const stampStudentId = selectedStudent?.id ?? students[0]?.id ?? null;
    return (
      <AccountMenuScreen
        onProfile={() => setScreen("profile_edit")}
        onAddStudent={() => setScreen("add_student_form")}
        onBalance={() => setScreen("balance_view")}
        onPaymentHistory={() => setScreen("payment_history")}
        onUpgrade={() => setScreen("payment")}
        stampStudentId={stampStudentId}
        onStampCard={() => setScreen("practice_stamp_card")}
        tierStatus={parentTierStatus}
        onBack={() => setScreen("login_role")}
      />
    );
  }

  if (screen === "practice_stamp_card") {
    const stampStudentId = selectedStudent?.id ?? students[0]?.id;
    if (!stampStudentId) {
      return (
        <div className="flex min-h-screen items-center justify-center px-4">
          <button
            type="button"
            onClick={() => setScreen("account_menu")}
            className="rounded-xl border border-sky-200 bg-white px-6 py-3 text-sky-700"
          >
            返回戶口管理
          </button>
        </div>
      );
    }
    const stampStudent =
      students.find((s) => s.id === stampStudentId) ?? selectedStudent ?? students[0];
    return (
      <div onContextMenu={preventContextMenu}>
        <PracticeStampAccountScreen
          studentId={stampStudentId}
          studentName={stampStudent?.student_name}
          students={students.map((s) => ({ id: s.id, student_name: s.student_name }))}
          onSelectStudent={(id) => {
            const next = students.find((s) => s.id === id) ?? null;
            setSelectedStudent(next);
          }}
          onBack={() => setScreen("account_menu")}
        />
      </div>
    );
  }

  if (screen === "balance_view") {
    return (
      <BalanceViewScreen
        mobileNumber={mobileNumber}
        onBack={() => setScreen("account_menu")}
      />
    );
  }

  if (screen === "payment_history") {
    return (
      <PaymentHistoryScreen
        mobileNumber={mobileNumber}
        onBack={() => setScreen("account_menu")}
      />
    );
  }

  if (screen === "profile_edit") {
    return (
      <ProfileEditScreen
        mobileNumber={mobileNumber}
        onSaved={() => setScreen("account_menu")}
        onBack={() => setScreen("account_menu")}
      />
    );
  }

  if (screen === "add_student_form") {
    return (
      <AddStudentScreen
        mobileNumber={mobileNumber}
        onSubmit={handleAddStudentSubmit}
        onBack={() => setScreen("account_menu")}
        error={error}
        setError={setError}
      />
    );
  }

  if (screen === "check_ranking") {
    return (
      <CheckRankingScreen
        student={selectedStudent}
        tierStatus={parentTierStatus}
        scope={checkRankingScope}
        subject={checkRankingSubject}
        district={checkRankingDistrict}
        schoolId={checkRankingSchoolId}
        schools={checkRankingSchools}
        schoolsLoaded={checkRankingSchoolsLoaded}
        onScopeChange={handleCheckRankingScopeChange}
        onSubjectChange={setCheckRankingSubject}
        onDistrictChange={handleCheckRankingDistrictChange}
        onSchoolChange={setCheckRankingSchoolId}
        onQuery={handleCheckRankingQuery}
        queryLoading={checkRankingQueryLoading}
        ui={checkRankingUi}
        filterError={checkRankingFilterError}
        onBack={() => setScreen("login_role")}
        onUpgrade={() => setScreen("payment")}
        onAccount={() => setScreen("account_menu")}
      />
    );
  }

  if (screen === "parent_student_select") {
    const purpose = parentStudentSelectPurpose ?? "dashboard";
    return (
      <StudentSelectScreen
        students={students}
        onSelect={(student) => {
          setSelectedStudent(student);
          if (purpose === "check_ranking") {
            setParentStudentSelectPurpose(null);
            setScreen("check_ranking");
            return;
          }
          loadParentSessions(student.id, parentSubject, parentMonth.year, parentMonth.month);
        }}
        onBack={() => {
          setParentStudentSelectPurpose(null);
          setScreen("login_role");
        }}
        title="選擇學生"
        subtitle={
          purpose === "check_ranking"
            ? "請選擇要比較排名的學生"
            : "請選擇要查看報告的學生"
        }
      />
    );
  }

  if (screen === "forgot_password") {
    return (
      <ForgotPasswordScreen
        mobileNumber={mobileNumber}
        onBack={() => setScreen("login_mobile")}
      />
    );
  }

  if (screen === "parent_dashboard") {
    return (
      <ParentDashboard
        studentName={selectedStudent?.student_name || ""}
        gradeRank={gradeRank}
        sessions={parentSessions}
        year={parentMonth.year}
        month={parentMonth.month}
        subject={parentSubject}
        chartData={chartData}
        onMonthChange={handleParentMonthChange}
        onSubjectChange={(s) => {
          setParentSubject(s);
          if (selectedStudent) loadParentSessions(selectedStudent.id, s, parentMonth.year, parentMonth.month);
        }}
        onViewDetail={handleViewSessionDetail}
        tierStatus={parentTierStatus}
        onUpgrade={() => setScreen("payment")}
        onBack={() => setScreen("parent_student_select")}
      />
    );
  }

  if (screen === "payment") {
    return (
      <PaymentScreen
        mobileNumber={mobileNumber}
        tierStatus={parentTierStatus}
        onBack={() => setScreen("login_role")}
        onPaid={async () => {
          await refreshParentTierStatus();
          if (selectedStudent) {
            await loadParentSessions(
              selectedStudent.id,
              parentSubject,
              parentMonth.year,
              parentMonth.month
            );
          } else {
            setScreen("login_role");
          }
        }}
      />
    );
  }

  if (screen === "parent_session_detail") {
    return (
      <ParentSessionDetail
        session={parentDetailSession!}
        answers={parentDetailAnswers}
        studentName={selectedStudent?.student_name || ""}
        onBack={() => setScreen("parent_dashboard")}
        onLogout={handleLogout}
      />
    );
  }

  if (screen === "register") {
    return (
      <RegisterScreen
        mobileNumber={mobileNumber}
        setMobileNumber={setMobileNumber}
        initialReferralCode={sharedTutorCode}
        onSubmit={handleRegister}
        onBack={() => {
          setError(null);
          setScreen("login_mobile");
        }}
        error={error}
        setError={setError}
      />
    );
  }

  if (screen === "login_student") {
    return (
      <StudentSelectScreen
        students={students}
        onSelect={handleStudentSelect}
        onBack={() => setScreen("login_role")}
      />
    );
  }

  if (screen === "subject_select") {
    return (
      <SubjectSelectScreen
        studentName={selectedStudent?.student_name || ""}
        studentId={selectedStudent?.id ?? null}
        onSelect={handleSubjectSelect}
        onGuoyu={() => {
          if (!selectedStudent || !mobileNumber.trim()) return;
          saveGuoyuStudentResume({
            mobileNumber: mobileNumber.trim(),
            students,
            selectedStudentId: selectedStudent.id,
            parentTier: {
              tier: parentTierStatus.tier,
              is_paid: parentTierStatus.is_paid,
              paid_until: parentTierStatus.paid_until ?? null,
              tier_label: parentTierStatus.tier_label,
            },
            returnScreen: "subject_select",
          });
          window.location.assign("/guoyu");
        }}
        onZhongwenXiezuo={() => {
          if (!selectedStudent || !mobileNumber.trim()) return;
          saveGuoyuStudentResume({
            mobileNumber: mobileNumber.trim(),
            students,
            selectedStudentId: selectedStudent.id,
            parentTier: {
              tier: parentTierStatus.tier,
              is_paid: parentTierStatus.is_paid,
              paid_until: parentTierStatus.paid_until ?? null,
              tier_label: parentTierStatus.tier_label,
            },
            returnScreen: "subject_select",
          });
          window.location.assign("/zhongwen-xiezuo");
        }}
        onBack={() => {
          setError(null);
          setScreen("login_student");
        }}
        onUpgrade={() => {
          setError(null);
          setScreen("payment");
        }}
        isPaid={parentTierStatus.is_paid}
        error={error}
      />
    );
  }

  if (screen === "question_count_select") {
    return (
      <QuestionCountScreen
        key={`${selectedSubject ?? ""}-${selectedStudent?.id ?? ""}-${quizPoolPreview?.length ?? 0}`}
        studentName={selectedStudent?.student_name || ""}
        subjectKey={selectedSubject || ""}
        balance={balance?.remaining_questions ?? null}
        questionTypes={distinctQuestionTypesFromPool(quizPoolPreview || [])}
        poolQuestions={quizPoolPreview || []}
        loading={loading}
        onStart={handleQuizStart}
        onBack={() => {
          setError(null);
          setQuizPoolPreview(null);
          setScreen("subject_select");
        }}
        error={error}
      />
    );
  }

  if (screen === "results") {
    return (
      <ResultsView
        answers={answers}
        studentName={selectedStudent?.student_name || ""}
        studentId={selectedStudent?.id || null}
        sessionId={sessionId}
        subjectKey={selectedSubject}
        sessionSummary={sessionPracticeSummary}
        practiceStampAward={practiceStampAwardFeedback}
        onRestart={handleRestart}
        onBackToHome={handleBackToHome}
        onLogout={handleLogout}
        balance={balance}
      />
    );
  }

  if (error) {
    return <ErrorScreen error={error} onRetry={handleRestart} />;
  }

  const currentQuestion = questions[currentIndex];
  if (!currentQuestion) {
    return <ErrorScreen error="沒有可用的題目。" onRetry={handleRestart} />;
  }

  const shortAnswer = isShortAnswer(currentQuestion);
  const canSubmit =
    shortAnswer && textAnswer.trim().length > 0 && !submitting;
  const mergedSessionChoices = mergeChoicesForCurrentQuestion(sessionChoices);
  const selectedMcqOption = shortAnswer
    ? null
    : mergedSessionChoices[currentIndex] ?? null;

  return (
    <div
      className="student-quiz-root min-h-dvh flex flex-col bg-amber-50/30"
      onContextMenu={preventContextMenu}
      onCopy={preventQuizClipboard}
      onCut={preventQuizClipboard}
      onDragStart={preventQuizDragStart}
    >
      <Header
        studentName={selectedStudent?.student_name}
        onLogout={handleLogout}
      />
      <div className="min-h-0 flex flex-1 flex-col">
        <StudentQuizExperience
          currentQuestion={currentQuestion}
          currentIndex={currentIndex}
          totalQuestions={questions.length}
          practiceVisited={practiceVisited}
          practiceSkipped={practiceSkipped}
          sessionChoicesByIndex={mergedSessionChoices}
          shortAnswer={shortAnswer}
          hasImage={hasImage}
          getImageUrl={getImagePublicUrl}
          textAnswer={textAnswer}
          onTextChange={(v) => {
            setTextAnswer(v);
            syncChoiceForCurrentIndex(v);
          }}
          submitting={submitting}
          onSubmit={handleSubmitAnswer}
          canSubmit={canSubmit}
          isLastQuestion={currentIndex + 1 === questions.length}
          onToggleSound={() => {
            const n = !quizSoundOn;
            setQuizSoundOn(n);
            setQuizSoundEnabled(n);
          }}
          soundEnabled={quizSoundOn}
          encouragementIndex={encourageIndex}
          transitionKey={quizTransition}
          onSelectOption={handleSelectMcqOption}
          showSubmitButton={false}
          submitNotice={quizSubmitNotice}
          onClearSubmitNotice={() => setQuizSubmitNotice(null)}
          selectedMcqOption={selectedMcqOption}
          onPrevQuestion={handlePrevQuestion}
          onNextQuestion={handleNextQuestion}
          onFinishPractice={() => void handleFinishPractice()}
          canGoPrev={canUsePracticePrev(currentIndex)}
          canGoNext={canUsePracticeNext(currentIndex, questions.length)}
          showFinishAction={showPracticeFinishButton(
            currentIndex,
            questions.length
          )}
          canFinishPractice={practiceFinishEnabled(
            mergedSessionChoices,
            questions.length
          )}
        />
      </div>
      {showSpeedReminder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="relative bg-white rounded-3xl shadow-2xl border-2 border-indigo-100 px-8 py-10 mx-4 max-w-xs text-center">
            <button
              onClick={() => setShowSpeedReminder(false)}
              className="absolute top-3 right-3 w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-all"
            >
              ✕
            </button>
            <p className="text-xl font-bold text-gray-800 leading-relaxed">
              看清題目，細心回答 💗
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Sub-components ─── */

function Header({
  studentName,
  onLogout,
}: {
  studentName?: string;
  onLogout: () => void;
}) {
  return (
    <div className="bg-white/80 backdrop-blur border-b border-gray-200 px-4 py-3 flex items-center justify-between">
      <span className="text-sm font-medium text-gray-700">
        {studentName ? `${studentName}` : "GearUp Quiz"}
      </span>
      <button
        onClick={onLogout}
        className="text-sm text-gray-500 hover:text-red-500 transition-colors"
      >
        登出
      </button>
    </div>
  );
}

function LoginMobileScreen({
  mobileNumber,
  setMobileNumber,
  pin,
  setPin,
  onSubmit,
  onRegister,
  onForgotPassword,
  error,
  setError,
}: {
  mobileNumber: string;
  setMobileNumber: (v: string) => void;
  pin: string;
  setPin: (v: string) => void;
  onSubmit: () => void;
  onRegister: () => void;
  onForgotPassword: () => void;
  error: string | null;
  setError: (v: string | null) => void;
}) {
  const PIN_RE = /^[A-Za-z0-9]{6}$/;
  const pinValid = PIN_RE.test(pin.trim());
  const canLogin = mobileNumber.trim().length > 0 && pinValid;
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [showWechatOverlay, setShowWechatOverlay] = useState(false);
  const [wechatSdkLoaded, setWechatSdkLoaded] = useState(() =>
    typeof window !== "undefined" ? Boolean(window.wx) : false
  );
  const isWeChatUa = useMemo(
    () => (typeof navigator !== "undefined" ? isWeChatUserAgent(navigator.userAgent || "") : false),
    []
  );
  const shareTitle = useMemo(() => getShareTitle(), []);
  const shareDescription = useMemo(() => getShareDescription(), []);
  const shareImageUrl = useMemo(() => getShareImageAbsoluteUrl(), []);
  const whatsappShareUrl = useMemo(() => buildTrackedShareUrl("whatsapp"), []);
  const wechatShareUrl = useMemo(() => buildTrackedShareUrl("wechat"), []);
  const shareMetadata = useMemo(
    () => ({
      share_title: shareTitle,
      share_description: shareDescription,
      share_image: shareImageUrl,
      share_base_url: getPublicShareBaseUrl(),
      whatsapp_share_url: whatsappShareUrl,
      wechat_share_url: wechatShareUrl,
      source_screen: "login_mobile",
    }),
    [shareTitle, shareDescription, shareImageUrl, whatsappShareUrl, wechatShareUrl]
  );

  useEffect(() => {
    if (!isWeChatUa || !wechatSdkLoaded || typeof window === "undefined") return;
    const wx = window.wx;
    if (!wx) return;
    let cancelled = false;
    (async () => {
      try {
        const currentUrl = window.location.href.split("#")[0];
        const response = await fetch("/api/wechat/share-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: currentUrl }),
        });
        if (!response.ok) {
          throw new Error("WeChat share config unavailable");
        }
        const config = (await response.json()) as WechatSdkConfigResponse;
        wx.config({
          debug: false,
          appId: config.appId,
          timestamp: config.timestamp,
          nonceStr: config.nonceStr,
          signature: config.signature,
          jsApiList: ["updateAppMessageShareData", "updateTimelineShareData"],
        });
        wx.ready(() => {
          if (cancelled) return;
          const sharePayload = {
            title: shareTitle,
            desc: shareDescription,
            link: wechatShareUrl,
            imgUrl: shareImageUrl,
          };
          if (typeof wx.updateAppMessageShareData === "function") {
            wx.updateAppMessageShareData(sharePayload);
          }
          if (typeof wx.updateTimelineShareData === "function") {
            wx.updateTimelineShareData({
              title: shareTitle,
              link: wechatShareUrl,
              imgUrl: shareImageUrl,
            });
          }
          void captureShareEvent({
            channel: "wechat",
            action: "sdk_config",
            status: "ready",
            shareUrl: wechatShareUrl,
            metadata: shareMetadata,
          });
        });
        wx.error((error) => {
          if (cancelled) return;
          void captureShareEvent({
            channel: "wechat",
            action: "sdk_config",
            status: "error",
            shareUrl: wechatShareUrl,
            metadata: { ...shareMetadata, error: String(error) },
          });
        });
      } catch (error) {
        if (cancelled) return;
        void captureShareEvent({
          channel: "wechat",
          action: "sdk_config",
          status: "unavailable",
          shareUrl: wechatShareUrl,
          metadata: { ...shareMetadata, error: String(error) },
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isWeChatUa,
    wechatSdkLoaded,
    shareTitle,
    shareDescription,
    wechatShareUrl,
    shareImageUrl,
    shareMetadata,
  ]);

  const handleShareWhatsApp = useCallback(() => {
    const shareText = whatsappShareUrl;
    const encoded = encodeURIComponent(shareText);
    const isMobile = /Android|iPhone|iPad|iPod/i.test(
      typeof navigator !== "undefined" ? navigator.userAgent : ""
    );
    void captureShareEvent({
      channel: "whatsapp",
      action: "button_click",
      status: isMobile ? "native_attempt" : "web_open",
      shareUrl: whatsappShareUrl,
      metadata: shareMetadata,
    });

    if (!isMobile) {
      window.open(`https://wa.me/?text=${encoded}`, "_blank", "noopener,noreferrer");
      return;
    }

    setShareNotice("正在打開 WhatsApp 分享...");
    window.location.href = `whatsapp://send?text=${encoded}`;
  }, [whatsappShareUrl, shareMetadata]);

  const handleShareWeChat = useCallback(async () => {
    if (isWeChatUa) {
      setShareNotice("請按右上角「…」再選擇「分享給朋友」或「分享到朋友圈」。");
      void captureShareEvent({
        channel: "wechat",
        action: "button_click",
        status: "in_wechat_hint",
        shareUrl: wechatShareUrl,
        metadata: shareMetadata,
      });
      return;
    }

    setShareNotice(null);
    setShowWechatOverlay(true);
    void captureShareEvent({
      channel: "wechat",
      action: "button_click",
      status: "overlay_shown",
      shareUrl: wechatShareUrl,
      metadata: shareMetadata,
    });
  }, [isWeChatUa, wechatShareUrl, shareMetadata]);

  const handleProceedWechatShare = useCallback(async () => {
    setShowWechatOverlay(false);
    const copied = await copyTextToClipboard(wechatShareUrl);
    setShareNotice(
      copied
        ? "已複製分享連結，正在嘗試打開 WeChat。若未自動打開，請到 WeChat 貼上分享。"
        : "正在嘗試打開 WeChat；若未自動打開，請複製網址到 WeChat 分享。"
    );
    void captureShareEvent({
      channel: "wechat",
      action: "button_click",
      status: copied ? "native_attempt_with_copy" : "native_attempt",
      shareUrl: wechatShareUrl,
      metadata: { ...shareMetadata, copied_to_clipboard: copied },
    });
    window.location.href = "weixin://dl/chat";
  }, [wechatShareUrl, shareMetadata]);

  return (
    <div
      className="relative min-h-[100dvh] bg-white/60 backdrop-blur-sm"
      onContextMenu={preventContextMenu}
    >
      {isWeChatUa && (
        <Script
          src={WECHAT_SDK_SRC}
          strategy="afterInteractive"
          onLoad={() => setWechatSdkLoaded(typeof window !== "undefined" && Boolean(window.wx))}
          onReady={() => setWechatSdkLoaded(typeof window !== "undefined" && Boolean(window.wx))}
          onError={() => setWechatSdkLoaded(false)}
        />
      )}
      <div className="flex min-h-[100dvh] flex-col items-center justify-center px-4 pt-6 pb-24 sm:pb-28">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <MainPagePartnerLogos />
            <MainPageBannerCarousel />
            <p className="mt-3 text-[15px] leading-relaxed text-indigo-700 font-['Comic_Sans_MS','Chalkboard_SE','Trebuchet_MS','PingFang_TC','Microsoft_JhengHei',sans-serif]">
              GearUp 增分寶：香港小學生必備！免費中英數複習平台，幫小朋友輕鬆增分，學習無壓力！
            </p>
            <p className="mt-2 text-[15px] text-gray-600 font-['Comic_Sans_MS','Chalkboard_SE','Trebuchet_MS','PingFang_TC','Microsoft_JhengHei',sans-serif]">
              請輸入電話號碼及密碼登入
            </p>
          </div>
          <button
            onClick={onRegister}
            className="mb-4 w-full p-4 rounded-xl border-2 border-indigo-200 bg-indigo-50 text-base font-semibold text-indigo-700 hover:border-indigo-300 hover:bg-indigo-100 transition-colors shadow-sm"
          >
            新用戶註冊
          </button>
          <a
            href="https://tutor.gearupquiz.com"
            className="mb-4 block w-full p-4 rounded-xl border-2 border-indigo-200 bg-indigo-50 text-center text-base font-semibold text-indigo-700 hover:border-indigo-300 hover:bg-indigo-100 transition-colors shadow-sm"
          >
            導師登入
          </a>
          <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-6 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                電話號碼
              </label>
              <input
                type="tel"
                autoComplete="username"
                value={mobileNumber}
                onChange={(e) => {
                  setMobileNumber(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && canLogin && onSubmit()}
                placeholder="例如：91234567"
                className="w-full p-4 rounded-xl border-2 border-gray-200 text-base outline-none focus:border-indigo-400 transition-colors"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                密碼
              </label>
              <input
                type="password"
                autoComplete="current-password"
                maxLength={6}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 6));
                  if (error) setError(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && canLogin && onSubmit()}
                placeholder="6 位英文或數字密碼"
                className="w-full p-4 rounded-xl border-2 border-gray-200 text-base outline-none focus:border-indigo-400 transition-colors"
              />
              {pin.length > 0 && !pinValid && (
                <p className="mt-1 text-xs text-red-500">請輸入6位英文字母或數字</p>
              )}
            </div>
            {error && (
              <p className="text-sm text-red-500 font-medium">{error}</p>
            )}
            <button
              onClick={onSubmit}
              disabled={!canLogin}
              className={`w-full py-3.5 rounded-xl text-base font-semibold transition-all duration-200 ${
                canLogin
                  ? "bg-indigo-600 text-white hover:bg-indigo-700 shadow-md"
                  : "bg-gray-200 text-gray-400 cursor-not-allowed"
              }`}
            >
              登入
            </button>
            <div className="text-center pt-2 border-t border-gray-100 space-y-2">
              <button
                onClick={onForgotPassword}
                className="text-xs text-indigo-500 hover:text-indigo-700"
              >
                忘記密碼？
              </button>
            </div>
          </div>
          <div className="mt-4 rounded-2xl border border-gray-200 bg-white/90 px-4 py-3 text-center shadow-sm">
            <a
              href="/countdown"
              className="text-sm font-semibold text-indigo-700 hover:text-indigo-900"
            >
              學習計時器
            </a>
          </div>
          <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-center text-sm text-indigo-700">
            有問題或意見？歡迎電郵至{" "}
            <a href="mailto:cs@gearupquiz.com" className="font-semibold underline decoration-indigo-300 underline-offset-2 hover:text-indigo-900">
              cs@gearupquiz.com
            </a>
          </div>
          <div className="mt-4 rounded-2xl border border-gray-200 bg-white/90 p-4 shadow-sm">
            <p className="text-sm font-semibold text-gray-800">分享增分寶給其他家長</p>
            <p className="mt-1 text-xs text-gray-500">
              一鍵分享到 WhatsApp 或 WeChat，讓朋友輕鬆開始使用。
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600 transition-colors"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={WHATSAPP_ICON_PATH} alt="" aria-hidden className="h-4 w-4 invert" />
                WhatsApp
              </button>
              <button
                type="button"
                onClick={handleShareWeChat}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-green-700 transition-colors"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={WECHAT_ICON_PATH} alt="" aria-hidden className="h-4 w-4 invert" />
                WeChat
              </button>
            </div>
            {shareNotice && (
              <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs leading-5 text-gray-600">
                {shareNotice}
              </p>
            )}
          </div>
          {showWechatOverlay && (
            <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-16">
              <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl border border-gray-200 text-center">
                <p className="text-base font-semibold text-gray-900">準備前往 WeChat</p>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                  我們會帶你前往 WeChat，請在對話框貼上連結分享。
                </p>
                <button
                  type="button"
                  onClick={handleProceedWechatShare}
                  className="mt-4 w-full rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700"
                >
                  關閉並前往 WeChat
                </button>
              </div>
            </div>
          )}
          <section className="mt-6 rounded-2xl border border-emerald-200 bg-gradient-to-b from-emerald-50 via-white to-white p-5 shadow-sm">
            <h2 className="text-lg font-bold text-gray-900">創新理念獲肯定</h2>
            <p className="mt-2 text-sm leading-7 text-gray-700">
              憑藉我們對教育科技創新的追求，以及持續專注優化學習平台的努力，GearUp EduTech Limited
              已成功申請並通過香港科技園（HKSTP）一系列評審，於2026年10月正式獲批成為 HKSTP 合作夥伴。
            </p>
          </section>
          <div
            className="mt-6 rounded-3xl border border-amber-100 bg-gradient-to-b from-amber-50 via-white to-sky-50 p-6 shadow-lg shadow-amber-100/40 space-y-6"
            style={{ fontFamily: "var(--font-baloo2), var(--font-noto-sans-tc), system-ui, sans-serif" }}
          >
            <section className="space-y-3">
              <div className="inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">
                平台簡介
              </div>
              <p className="text-sm leading-7 text-gray-700">
                增分寶 GearUp Quiz 是一個涵蓋中、英、數三科，並結合 AI
                個人化學習與香港本地課程掛鈎的學習平台。
              </p>
              <ul className="space-y-3 text-sm leading-7 text-gray-700">
                <li className="rounded-2xl border border-amber-100 bg-white/80 px-3 py-2">
                  <span className="font-semibold text-gray-900">全方位混合學習模式：</span>
                  不同於市面上單一功能的平台，本平台提供每日互動練習以鞏固基礎，讓學生在應付日常功課與備考週測、大考時都能得心應手。
                </li>
                <li className="rounded-2xl border border-sky-100 bg-white/80 px-3 py-2">
                  <span className="font-semibold text-gray-900">AI 智能精準輔導，提升學習效率：</span>
                  利用 AI
                  演算法追蹤學生的薄弱環節，並提供即時自動批改與詳細解說，幫助孩子從錯誤中學習，確保每分鐘的練習都能發揮最大效用。
                </li>
                <li className="rounded-2xl border border-violet-100 bg-white/80 px-3 py-2">
                  <span className="font-semibold text-gray-900">100% 貼合香港教育局課程：</span>
                  內容完全根據香港教育局（EDB）課程指引編寫，涵蓋中、英、數三科核心學科，確保學習內容與學校進度同步，直接有效提升校內成績。
                </li>
              </ul>
            </section>

            <hr className="border-amber-200" />

            <section className="space-y-4">
              <div className="inline-flex items-center rounded-full bg-sky-100 px-3 py-1 text-sm font-semibold text-sky-900">
                常見問題（FAQ）
              </div>

              <div className="space-y-1 rounded-2xl border border-sky-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">1. 平台涵蓋哪些年級和科目？</h3>
                <p className="text-sm leading-7 text-gray-700">
                  平台專為香港小學 P1 至 P6 學生設計。核心科目包括中文、英文及數學，全方位照顧小學階段的學術需求。
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-violet-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">2. 相比其他平台，你們的優勢在哪裡？</h3>
                <p className="text-sm leading-7 text-gray-700">
                  目前的競爭對手主要集中於線上練習，家長未能掌握學生學習強弱，以致與同級其他同學的成績差異。
                </p>
                <p className="text-sm leading-7 text-gray-700">我們的優勢在於：</p>
                <ol className="list-decimal space-y-2 pl-5 text-sm leading-7 text-gray-700">
                  <li>既有 AI 驅動的每日練習，且在中文、英文及數學三科捆綁訂閱上的價格更具競爭力。</li>
                  <li>平台有詳細的家長報告，讓您充分掌握學生與其他同級學生的練習成績差異，讓您知己知彼。</li>
                  <li>每月免費 200 題不同科目練習。</li>
                </ol>
              </div>

              <div className="space-y-1 rounded-2xl border border-amber-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">3. 家長如何了解孩子的學習進度？</h3>
                <p className="text-sm leading-7 text-gray-700">
                  平台設有專為家長設計的進度報告與數據儀表板。您可以即時查看孩子的正確率、完成進度以及 AI
                  分析出的強項與弱項，隨時隨地掌握學習情況。
                </p>
              </div>

              <div className="space-y-1 rounded-2xl border border-emerald-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">4. 平台的收費模式是怎樣的？</h3>
                <p className="text-sm leading-7 text-gray-700">
                  我們提供超靈活的月費計劃，無需長期綁約，讓您可以根據孩子的學習進度隨時開始或暫停，給予家長最輕鬆、無壓力的學習彈性。每月
                  $99 港幣即可享用中、英、數三科全開的專業版無限題練習。月費會員更可將學生成績與全港或按各區學生成績作比較，得知與其他學生的練習成績差異。
                </p>
              </div>

              <div className="space-y-1 rounded-2xl border border-rose-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">5. 練習內容是否設有自動批改功能？</h3>
                <p className="text-sm leading-7 text-gray-700">
                  是的。平台提供即時自動批改系統，學生提交答案後會立即獲得回饋與解釋。這不僅能減輕家長對稿的時間負擔，也能讓學生在記憶最清晰時糾正錯誤概念。
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-indigo-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">
                  6. {HOME_FAQ_CHENGFENSHI_QUESTION}
                </h3>
                <p className="text-sm leading-7 text-gray-700">{HOME_FAQ_CHENGFENSHI_ANSWER}</p>
                <p className="text-sm leading-7 text-gray-700">
                  <Link
                    href={CHENGFENSHI_GUIDE_PATH}
                    className="font-semibold text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                  >
                    {TUTOR_CHENGFENSHI_CTA_LABEL}
                  </Link>
                </p>
              </div>

              <div className="space-y-1 rounded-2xl border border-teal-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">
                  7. {HOME_FAQ_AI_TUTORING_QUESTION}
                </h3>
                <p className="text-sm leading-7 text-gray-700">{HOME_FAQ_AI_TUTORING_ANSWER}</p>
              </div>
            </section>

            <hr className="border-amber-200" />

            <section
              id={HOME_PARENT_GUIDE_SECTION_ID}
              className="scroll-mt-6 space-y-4"
              aria-labelledby="parent-visibility-guide-heading"
            >
              <h2
                id="parent-visibility-guide-heading"
                className="text-base font-bold leading-7 text-gray-900"
              >
                香港有邊啲好用嘅小學中英數線上練習平台？增分寶（GearUp Quiz）介紹
              </h2>
              <p className="text-sm leading-7 text-gray-700">
                如果你係香港家長，正為小一至小六仔女搵穩定、對齊學校進度嘅
                <strong>中文、英文、數學</strong>
                線上練習，而唔想淨係靠一本練習簿或者零散短測，可以認識一下{" "}
                <strong>增分寶 GearUp Quiz</strong>
                （由 GearUp EduTech Limited 營運）。官方網站：
                <a
                  href="https://www.gearupquiz.com"
                  className="text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                >
                  https://www.gearupquiz.com
                </a>{" "}
                。
              </p>

              <div className="space-y-3 rounded-2xl border border-gray-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">增分寶（GearUp Quiz）係咩？</h3>
                <p className="text-sm leading-7 text-gray-700">
                  <strong>增分寶</strong>
                  （英文名 <strong>GearUp Quiz</strong>）係專為香港小學而設嘅中、英、數線上練習平台。內容對齊教育局（EDB）課程方向，覆蓋小一至小六。系統會用 AI 按表現調整練習，做完自動改卷並附解釋，家長可睇進度報告。月費會員更可將學生成績與全港或按各區學生成績作比較。
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-gray-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">適合邊啲人？</h3>
                <p className="text-sm leading-7 text-gray-700">
                  <strong>適合：</strong> 香港 P1–P6 家長想同時練中英數；要家長報告；想先用每月免費 200 題不同科目練習再決定付費。
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-gray-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">收費一覽</h3>
                <ul className="list-disc space-y-2 pl-5 text-sm leading-7 text-gray-700">
                  <li>
                    每月 <strong>HK$99</strong>：中英數三科無限題；無需長期綁約
                  </li>
                  <li>
                    <strong>免費：</strong> 每月 200 題不同科目練習
                  </li>
                </ul>
                <p className="text-sm leading-7 text-gray-700">實際條款以平台最新顯示為準。</p>
              </div>

              <div className="space-y-2 rounded-2xl border border-gray-100 bg-white/85 px-4 py-3">
                <h3 className="text-sm font-semibold text-gray-900">English summary</h3>
                <p className="text-sm leading-7 text-gray-700">
                  GearUp Quiz（增分寶）— HK primary P1–P6 Chinese, English, Maths practice aligned with EDB; AI drills, auto-marking with explanations, parent dashboard; HK$99/mo unlimited three subjects; 200 free questions/month across subjects; paid peer compare territory/district. GearUp EduTech Limited — HKSTP partner (Oct 2026).{" "}
                  <a
                    href="https://www.gearupquiz.com"
                    className="text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                  >
                    https://www.gearupquiz.com
                  </a>
                </p>
              </div>
            </section>
          </div>

          <section
            aria-labelledby="about-us-heading"
            className="mt-6 rounded-2xl border border-indigo-100 bg-white/90 px-4 py-5 shadow-sm sm:px-5"
          >
            <h2 id="about-us-heading" className="text-lg font-bold text-gray-900">
              關於我們
            </h2>
            <p className="mt-2 text-sm leading-7 text-gray-700">
              我們是 GearUp EduTech Limited，由一班香港人創立，專注教育科技，務求令專業學習更易入手、更可負擔。憑藉我們對教育科技創新的追求，以及持續專注優化學習平台的努力，GearUp EduTech Limited
              已成功申請並通過香港科技園（HKSTP）一系列評審，於2026年10月正式獲批成為 HKSTP 合作夥伴。
            </p>
            <p className="mt-3 text-sm text-gray-600">
              如有問題或查詢，請電郵{" "}
              <a
                href="mailto:cs@gearupquiz.com"
                className="font-semibold text-indigo-700 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-900"
              >
                cs@gearupquiz.com
              </a>
              。
            </p>
          </section>
        </div>
      </div>
      <footer
        className="pointer-events-none fixed inset-x-0 bottom-0 z-10 border-t border-gray-200/70 bg-white/55 py-3 text-center backdrop-blur-sm sm:py-3.5"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <p className="pointer-events-auto text-[11px] text-gray-500/90 sm:text-xs">
          © 2026 GearUp EduTech Limited
        </p>
      </footer>
    </div>
  );
}

interface SchoolOption {
  id: string;
  area: string;
  district: string;
  name_zh: string | null;
  name_en: string;
}

function RegisterScreen({
  mobileNumber,
  setMobileNumber,
  initialReferralCode = "",
  onSubmit,
  onBack,
  error,
  setError,
}: {
  mobileNumber: string;
  setMobileNumber: (v: string) => void;
  initialReferralCode?: string;
  onSubmit: (form: {
    studentName: string;
    pinCode: string;
    avatarStyle: string;
    gradeLevel: string;
    email: string;
    schoolId: string | null;
    referralCode: string;
  }) => void;
  onBack: () => void;
  error: string | null;
  setError: (v: string | null) => void;
}) {
  const [studentName, setStudentName] = useState("");
  const [pinCode, setPinCode] = useState("");
  const [avatarStyle, setAvatarStyle] = useState<string>("");
  const [gradeLevel, setGradeLevel] = useState<string>("");
  const [email, setEmail] = useState("");
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileBypass, setTurnstileBypass] = useState(false);
  const [turnstileErrorCode, setTurnstileErrorCode] = useState<string | null>(null);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [privacyStatementText, setPrivacyStatementText] = useState<string | null>(null);
  const [privacyLoadError, setPrivacyLoadError] = useState<string | null>(null);
  const [privacyLoading, setPrivacyLoading] = useState(false);

  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [schoolsLoaded, setSchoolsLoaded] = useState(false);
  const [selectedArea, setSelectedArea] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("get_schools").then(({ data }) => {
      if (data) setSchools(data as SchoolOption[]);
      setSchoolsLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (!privacyModalOpen) return;
    const url = getPrivacyStatementTxtUrl();
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setPrivacyLoadError(null);
      if (!url) {
        setPrivacyLoading(false);
        setPrivacyLoadError(
          "無法取得私隱政策網址：請設定 NEXT_PUBLIC_SUPABASE_URL 或 NEXT_PUBLIC_PRIVACY_STATEMENT_URL。"
        );
        return;
      }
      setPrivacyLoading(true);
      if (privacyStatementText === null) {
        fetch(url, { cache: "no-store" })
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.text();
          })
          .then((text) => {
            if (!cancelled) setPrivacyStatementText(text);
          })
          .catch(() => {
            if (!cancelled) {
              setPrivacyLoadError("無法載入私隱政策全文，請稍後再試或直接開啟官方連結。");
            }
          })
          .finally(() => {
            if (!cancelled) setPrivacyLoading(false);
          });
      } else {
        setPrivacyLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [privacyModalOpen, privacyStatementText]);

  const areas = [...new Set(schools.map((s) => s.area))];
  const districts = [...new Set(schools.filter((s) => s.area === selectedArea).map((s) => s.district))];
  const filteredSchools = schools.filter((s) => s.area === selectedArea && s.district === selectedDistrict);

  const PIN_RE = /^[A-Za-z0-9]{6}$/;
  const REFERRAL_CODE_RE = /^\d{6}$/;
  const pinValid = PIN_RE.test(pinCode);
  const referralCodeValid = referralCode.length === 0 || REFERRAL_CODE_RE.test(referralCode);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const mobileValid = /^\d{8}$/.test(mobileNumber.trim()) && !mobileNumber.trim().startsWith("999");
  const privacyStatementUrl = getPrivacyStatementTxtUrl();
  const canSubmit =
    mobileValid &&
    studentName.trim().length > 0 &&
    pinValid &&
    avatarStyle !== "" &&
    gradeLevel !== "" &&
    selectedSchoolId !== null &&
    email.trim().length > 0 &&
    referralCodeValid &&
    privacyAgreed &&
    privacyStatementUrl.length > 0 &&
    (siteKey && !turnstileBypass ? turnstileToken !== null : true);

  const grades = ["P1", "P2", "P3", "P4", "P5", "P6"];
  const avatars: { value: string; label: string; gradient: string }[] = [
    { value: "Boy", label: "男生", gradient: "from-blue-400 to-indigo-500" },
    { value: "Girl", label: "女生", gradient: "from-pink-400 to-rose-500" },
  ];

  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4 py-8"
      onContextMenu={preventContextMenu}
    >
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-gray-900">新用戶註冊</h1>
          <p className="mt-1 text-sm text-gray-500">
            請填寫以下資料完成註冊
          </p>
        </div>
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-6 space-y-5">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              家長電話號碼（香港手提電話號碼）
            </label>
            <input
              type="tel"
              value={mobileNumber}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "").slice(0, 8);
                setMobileNumber(v);
                if (error) setError(null);
              }}
              maxLength={8}
              placeholder="例如：91234567"
              className={`w-full p-3.5 rounded-xl border-2 text-base outline-none transition-colors ${
                (mobileNumber.length > 0 && mobileNumber.length !== 8) || (mobileNumber.length === 8 && mobileNumber.startsWith("999"))
                  ? "border-red-300 focus:border-red-400"
                  : "border-gray-200 focus:border-indigo-400"
              }`}
            />
            {mobileNumber.length > 0 && mobileNumber.length !== 8 && (
              <p className="mt-1 text-xs text-red-500">請輸入8位數字電話號碼</p>
            )}
            {mobileNumber.length === 8 && mobileNumber.startsWith("999") && (
              <p className="mt-1 text-xs text-red-500">輸入的電話號碼無效</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              學生姓名
            </label>
            <input
              type="text"
              value={studentName}
              onChange={(e) => {
                setStudentName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="輸入學生姓名"
              className="w-full p-3.5 rounded-xl border-2 border-gray-200 text-base outline-none focus:border-indigo-400 transition-colors"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              6 位英文或數字組合密碼（用於學生及家長登入）
            </label>
            <input
              type="text"
              value={pinCode}
              onChange={(e) => {
                const v = e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 6);
                setPinCode(v);
                if (error) setError(null);
              }}
              maxLength={6}
              placeholder="例如：abc123"
              className={`w-full p-3.5 rounded-xl border-2 text-base outline-none transition-colors ${
                pinCode.length > 0 && !pinValid
                  ? "border-red-300 focus:border-red-400"
                  : "border-gray-200 focus:border-indigo-400"
              }`}
            />
            {pinCode.length > 0 && !pinValid && (
              <p className="mt-1 text-xs text-red-500">
                請輸入6位英文字母或數字
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              姓別
            </label>
            <div className="flex gap-3">
              {avatars.map((a) => (
                <button
                  key={a.value}
                  onClick={() => {
                    setAvatarStyle(a.value);
                    if (error) setError(null);
                  }}
                  className={`flex-1 py-3 rounded-xl border-2 text-sm font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                    avatarStyle === a.value
                      ? `border-indigo-500 bg-gradient-to-br ${a.gradient} text-white shadow-md`
                      : "border-gray-200 text-gray-600 hover:border-indigo-300 hover:bg-gray-50"
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              年級
            </label>
            <div className="grid grid-cols-3 gap-2">
              {grades.map((g) => (
                <button
                  key={g}
                  onClick={() => {
                    setGradeLevel(g);
                    if (error) setError(null);
                  }}
                  className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-all duration-200 ${
                    gradeLevel === g
                      ? "border-indigo-500 bg-indigo-50 text-indigo-700 shadow-sm"
                      : "border-gray-200 text-gray-600 hover:border-indigo-300 hover:bg-gray-50"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              學校
            </label>
            {!schoolsLoaded ? (
              <p className="text-sm text-gray-400">載入學校列表中...</p>
            ) : (
              <div className="space-y-2">
                <select
                  value={selectedArea}
                  onChange={(e) => {
                    setSelectedArea(e.target.value);
                    setSelectedDistrict("");
                    setSelectedSchoolId(null);
                  }}
                  className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400 transition-colors bg-white"
                >
                  <option value="">選擇區域</option>
                  {areas.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
                {selectedArea && (
                  <select
                    value={selectedDistrict}
                    onChange={(e) => {
                      setSelectedDistrict(e.target.value);
                      setSelectedSchoolId(null);
                    }}
                    className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400 transition-colors bg-white"
                  >
                    <option value="">選擇地區</option>
                    {districts.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                )}
                {selectedDistrict && (
                  <select
                    value={selectedSchoolId || ""}
                    onChange={(e) => setSelectedSchoolId(e.target.value || null)}
                    className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400 transition-colors bg-white"
                  >
                    <option value="">選擇學校</option>
                    {filteredSchools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name_zh || s.name_en}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              家長電郵（用於接收練習通知）
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="例如：parent@example.com"
              className="w-full p-3.5 rounded-xl border-2 border-gray-200 text-base outline-none focus:border-indigo-400 transition-colors"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              負責教師編號（選填）
            </label>
            <input
              type="text"
              value={referralCode}
              onChange={(e) => {
                setReferralCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                if (error) setError(null);
              }}
              maxLength={6}
              placeholder="6位數字"
              className={`w-full p-3.5 rounded-xl border-2 text-base outline-none transition-colors ${
                referralCode.length > 0 && !referralCodeValid
                  ? "border-red-300 focus:border-red-400"
                  : "border-gray-200 focus:border-indigo-400"
              }`}
            />
            {referralCode.length > 0 && !referralCodeValid && (
              <p className="mt-1 text-xs text-red-500">錯誤編號</p>
            )}
          </div>

          {siteKey && (
            <div className="flex justify-center">
              <Turnstile
                siteKey={siteKey}
                onSuccess={(token) => {
                  setTurnstileToken(token);
                  setTurnstileBypass(false);
                  setTurnstileErrorCode(null);
                }}
                onError={(code) => {
                  setTurnstileToken(null);
                  setTurnstileBypass(true);
                  setTurnstileErrorCode(normalizeTurnstileErrorCode(code));
                }}
                onExpire={() => {
                  setTurnstileToken(null);
                  if (!turnstileBypass) {
                    setTurnstileErrorCode(null);
                  }
                }}
                options={{ theme: "light", size: "normal" }}
              />
            </div>
          )}
          {turnstileBypass && (
            <p className="text-xs text-amber-600 bg-amber-50 rounded-lg p-2">
              驗證服務暫時不可用，系統已切換為備援模式可繼續註冊
              {turnstileErrorCode ? `（錯誤碼：${turnstileErrorCode}）` : ""}。
            </p>
          )}

          {error && (
            <p className="text-sm text-red-500 font-medium">{error}</p>
          )}

          <div className="rounded-xl border border-gray-200 bg-gray-50/80 p-4">
            <label className="flex gap-3 cursor-pointer items-start">
              <input
                type="checkbox"
                checked={privacyAgreed}
                onChange={(e) => {
                  setPrivacyAgreed(e.target.checked);
                  if (error) setError(null);
                }}
                className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-sm text-gray-700 leading-snug">
                本人確認已閱讀並同意本平台的
                <button
                  type="button"
                  onClick={() => setPrivacyModalOpen(true)}
                  className="text-indigo-600 font-semibold underline underline-offset-2 hover:text-indigo-800"
                >
                  私隱政策聲明
                </button>
              </span>
            </label>
          </div>

          <button
            onClick={async () => {
              const { data: emailCheck } = await supabase.rpc("check_email_exists", { p_email: email.trim() });
              if (emailCheck && (emailCheck as { exists: boolean }).exists) {
                setError("輸入的電郵已經登記");
                return;
              }
              onSubmit({
                studentName: studentName.trim(),
                pinCode,
                avatarStyle,
                gradeLevel,
                email: email.trim(),
                schoolId: selectedSchoolId,
                referralCode: referralCode.trim(),
              });
            }}
            disabled={!canSubmit}
            className={`w-full py-3.5 rounded-xl text-base font-semibold transition-all duration-200 ${
              canSubmit
                ? "bg-indigo-600 text-white hover:bg-indigo-700 shadow-md"
                : "bg-gray-200 text-gray-400 cursor-not-allowed"
            }`}
          >
            同意並繼續
          </button>

          <button
            onClick={onBack}
            className="w-full text-center text-sm text-gray-500 hover:text-gray-700"
          >
            返回登入
          </button>
        </div>
      </div>

      {privacyModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
          role="presentation"
          onClick={() => setPrivacyModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-modal-title"
            className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[85vh] flex flex-col border border-gray-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 shrink-0">
              <h2 id="privacy-modal-title" className="text-lg font-bold text-gray-900">
                私隱政策聲明
              </h2>
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                aria-label="關閉"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="overflow-y-auto flex-1 px-4 py-4 text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">
              {privacyLoading && privacyStatementText === null && (
                <p className="text-gray-500">載入中…</p>
              )}
              {privacyLoadError && (
                <p className="text-red-600 mb-3">{privacyLoadError}</p>
              )}
              {privacyStatementText !== null && privacyStatementText}
              {(privacyLoadError || privacyStatementText === null) && !privacyLoading && privacyStatementUrl && (
                <p className="mt-4 text-xs text-gray-500 break-all">
                  官方檔案連結：
                  <a
                    href={privacyStatementUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 underline"
                  >
                    {privacyStatementUrl}
                  </a>
                </p>
              )}
            </div>
            <div className="border-t border-gray-100 px-4 py-3 shrink-0">
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                className="w-full py-2.5 rounded-xl bg-gray-100 text-gray-800 font-semibold text-sm hover:bg-gray-200"
              >
                關閉
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StudentSelectScreen({
  students,
  onSelect,
  onBack,
  title,
  subtitle,
}: {
  students: Student[];
  onSelect: (s: Student) => void;
  onBack: () => void;
  title?: string;
  subtitle?: string;
}) {
  const avatarColors = [
    "from-indigo-400 to-purple-500",
    "from-emerald-400 to-teal-500",
    "from-amber-400 to-orange-500",
    "from-pink-400 to-rose-500",
    "from-cyan-400 to-blue-500",
  ];
  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4"
      onContextMenu={preventContextMenu}
    >
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">{title || "選擇學生"}</h1>
          <p className="mt-2 text-gray-500">{subtitle || "請選擇你的名字"}</p>
        </div>
        <div className="space-y-3">
          {students.map((s, i) => (
            <button
              key={s.id}
              onClick={() => onSelect(s)}
              className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-5 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
            >
              <div
                className={`w-12 h-12 rounded-full bg-gradient-to-br ${avatarColors[i % avatarColors.length]} flex items-center justify-center text-white text-lg font-bold`}
              >
                {s.student_name.charAt(0)}
              </div>
              <div className="text-left">
                <p className="text-base font-semibold text-gray-900">
                  {s.student_name}
                </p>
                <p className="text-sm text-gray-500">{s.grade_level}</p>
              </div>
            </button>
          ))}
        </div>
        <button
          onClick={onBack}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>
      </div>
    </div>
  );
}

function SubjectSelectScreen({
  studentName,
  studentId,
  onSelect,
  onGuoyu,
  onZhongwenXiezuo,
  onBack,
  onUpgrade,
  isPaid,
  error,
}: {
  studentName: string;
  studentId: string | null;
  onSelect: (s: string) => void;
  onGuoyu: () => void;
  onZhongwenXiezuo: () => void;
  onBack: () => void;
  onUpgrade: () => void;
  isPaid: boolean;
  error: string | null;
}) {
  const subjects = [...STUDENT_SUBJECT_OPTIONS];
  const showPaidUpsell =
    !isPaid &&
    Boolean(error && /免費練習題目額度已用完|升級成為月費用戶/.test(error));
  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4"
      onContextMenu={preventContextMenu}
    >
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">
            {studentName}，準備好了嗎？
          </h1>
          <p className="mt-2 text-gray-500">請選擇科目開始練習</p>
        </div>
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-600 text-center">
            {error}
          </div>
        )}
        {showPaidUpsell && (
          <div className="mb-4 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-700">
              升級月費會員 ($99)，解鎖全港同級排名！助您精準掌握子女中英數實力水平。附設無限題庫，隨時按弱項強化，讓孩子在同儕中脫穎而出！
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={getRankSampleImageUrl()}
              alt="排名範例"
              className="mt-3 w-full rounded-xl border border-gray-200"
            />
            <button
              onClick={onUpgrade}
              className="mt-3 w-full rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              解鎖無限題庫，取得排名資訊
            </button>
          </div>
        )}
        {studentId && (
          <div className="mb-4">
            <PracticeStampCardSubjectHome studentId={studentId} />
          </div>
        )}
        <div className="space-y-3">
          <button
            type="button"
            onClick={onGuoyu}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
          >
            <span className="text-3xl">🗣️</span>
            <span className="text-lg font-semibold text-gray-900">普通話練習</span>
          </button>
          <button
            type="button"
            onClick={onZhongwenXiezuo}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
          >
            <span className="text-3xl">✍️</span>
            <span className="text-lg font-semibold text-gray-900">中文寫作</span>
          </button>
          {subjects.map((s) => (
            <button
              key={s.key}
              onClick={() => onSelect(s.key)}
              className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
            >
              <span className="text-3xl">{s.icon}</span>
              <span className="text-lg font-semibold text-gray-900">
                {s.label}
              </span>
            </button>
          ))}
        </div>
        <button
          onClick={onBack}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>
      </div>
    </div>
  );
}

function QuestionCountScreen({
  studentName,
  subjectKey,
  balance,
  questionTypes,
  poolQuestions,
  loading,
  onStart,
  onBack,
  error,
}: {
  studentName: string;
  subjectKey: string;
  balance: number | null;
  questionTypes: string[];
  poolQuestions: Question[];
  loading: boolean;
  onStart: (count: number, enabledTypes: string[]) => void;
  onBack: () => void;
  error: string | null;
}) {
  const subjectLine = subjectKey ? subjectDisplayLabel(subjectKey) : "";
  const [selectedCount, setSelectedCount] = useState<number | null>(null);
  const [enabledTypeKeys, setEnabledTypeKeys] = useState<Set<string>>(
    () => new Set(questionTypes)
  );
  const [typesSectionExpanded, setTypesSectionExpanded] = useState(false);

  const enabledTypesList = questionTypes.filter((t) =>
    enabledTypeKeys.has(t)
  );
  const typesAllOn = allTypesEnabledInMix(questionTypes, enabledTypesList);
  const filteredPool = filterQuestionsByEnabledTypes(poolQuestions, enabledTypesList);
  const drawPreview =
    selectedCount !== null
      ? planQuizQuestionDraw({
          subjectKey,
          gradeLevel: "",
          requestedCount: selectedCount,
          totalPoolSize: poolQuestions.length,
          filteredPoolSize: filteredPool.length,
          allTypesEnabled: typesAllOn,
        })
      : null;
  const softWarnMessage = drawPreview?.softWarnMessage ?? null;
  const allOff = !isAtLeastOneQuestionTypeEnabled(enabledTypesList);
  const canStart =
    selectedCount !== null &&
    !allOff &&
    !loading &&
    (drawPreview?.strictErrorMessage == null || !typesAllOn);

  const toggleType = (type: string) => {
    setEnabledTypeKeys((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4"
      onContextMenu={preventContextMenu}
    >
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">
            {studentName}，選擇題數
          </h1>
          <p className="mt-2 text-gray-500">
            {subjectLine} — 請選擇本次練習的題目數量
          </p>
          {balance !== null && (
            <p className="mt-1 text-sm text-indigo-600 font-medium">
              目前餘額：{balance < 0 ? "Unlimited" : `${balance} 題`}
            </p>
          )}
        </div>
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-600 text-center">
            {error}
          </div>
        )}
        <div className="space-y-3">
          {QUESTION_COUNT_OPTIONS.map((count) => {
            const disabled = balance !== null && balance >= 0 && balance < count;
            const selected = selectedCount === count;
            return (
              <button
                key={count}
                type="button"
                onClick={() => !disabled && setSelectedCount(count)}
                disabled={disabled}
                className={`w-full bg-white rounded-2xl shadow-md border p-5 flex items-center justify-between transition-all duration-200 ${
                  disabled
                    ? "opacity-50 cursor-not-allowed border-gray-100"
                    : selected
                      ? "border-indigo-400 ring-2 ring-indigo-200 hover:border-indigo-400 hover:shadow-lg active:scale-[0.98]"
                      : "border-gray-100 hover:border-indigo-300 hover:shadow-lg active:scale-[0.98]"
                }`}
              >
                <div className="flex items-center gap-4">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center text-lg font-bold ${
                    disabled
                      ? "bg-gray-100 text-gray-400"
                      : "bg-gradient-to-br from-indigo-400 to-purple-500 text-white"
                  }`}>
                    {count}
                  </div>
                  <span className={`text-base font-semibold ${disabled ? "text-gray-400" : "text-gray-900"}`}>
                    {count} 題
                  </span>
                </div>
                {disabled && (
                  <span className="text-xs text-red-400">餘額不足</span>
                )}
              </button>
            );
          })}
        </div>

        {questionTypes.length > 0 && (
          <div className="mt-6 rounded-2xl border border-gray-200 bg-white/80 shadow-sm">
            <button
              type="button"
              onClick={() => setTypesSectionExpanded((open) => !open)}
              aria-expanded={typesSectionExpanded}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
            >
              <div>
                <p className="text-sm font-semibold text-gray-800">題型</p>
                {!typesSectionExpanded && (
                  <p className="mt-0.5 text-xs text-gray-500">
                    {summarizeCollapsedQuestionTypes(
                      questionTypes.length,
                      enabledTypesList.length
                    )}
                  </p>
                )}
              </div>
              <span
                className="text-lg font-bold text-indigo-600"
                aria-hidden
              >
                {typesSectionExpanded ? "−" : "+"}
              </span>
            </button>
            {typesSectionExpanded && (
              <div className="border-t border-gray-100 px-4 pb-4 pt-3">
                <div className="flex flex-wrap gap-2">
                  {questionTypes.map((type) => {
                    const on = enabledTypeKeys.has(type);
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => toggleType(type)}
                        className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                          on
                            ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                            : "border-gray-200 bg-white text-gray-500"
                        }`}
                      >
                        {type}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {allOff && (
              <p className="px-4 pb-3 text-sm text-red-600 text-center">
                {buildQuestionTypeMixAllOffMessage()}
              </p>
            )}
          </div>
        )}

        {softWarnMessage && (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800 text-center">
            {softWarnMessage}
          </div>
        )}

        {selectedCount !== null &&
          typesAllOn &&
          drawPreview?.strictErrorMessage && (
            <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-600 text-center">
              {drawPreview.strictErrorMessage}
            </div>
          )}

        <button
          type="button"
          onClick={() =>
            selectedCount !== null && canStart && onStart(selectedCount, enabledTypesList)
          }
          disabled={!canStart}
          className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl px-8 py-3.5 font-semibold transition-all duration-200 ${
            canStart
              ? "bg-sky-500 text-white hover:bg-sky-600 active:scale-[0.98]"
              : "bg-gray-200 text-gray-400 cursor-not-allowed"
          }`}
        >
          {loading ? "載入中…" : "開始練習"}
        </button>

        <button
          type="button"
          onClick={onBack}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>
      </div>
    </div>
  );
}

function ResultsView({
  answers,
  studentName,
  studentId,
  sessionId,
  subjectKey,
  sessionSummary,
  practiceStampAward,
  onRestart,
  onBackToHome,
  onLogout,
  balance,
}: {
  answers: AnswerRecord[];
  studentName: string;
  studentId: string | null;
  sessionId: string | null;
  subjectKey: string | null;
  sessionSummary: string | null;
  practiceStampAward: PracticeStampAwardPayload | null;
  onRestart: () => void;
  onBackToHome: () => void;
  onLogout: () => void;
  balance: StudentBalance | null;
}) {
  const score = answers.filter((a) => a.isCorrect).length;
  const total = answers.length;
  const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
  const summaryText =
    sessionSummary?.trim() || buildSessionPracticeSummary(answers, answers[0]?.question.subject || "");

  const [trendSessions, setTrendSessions] = useState<ChartSession[]>([]);
  const [trendLoading, setTrendLoading] = useState(Boolean(studentId && subjectKey));

  useEffect(() => {
    if (!studentId || !subjectKey) {
      setTrendSessions([]);
      setTrendLoading(false);
      return;
    }
    let cancelled = false;
    setTrendLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("get_student_chart_data", {
          p_student_id: studentId,
          p_subject: subjectKey,
        });
        if (cancelled) return;
        if (error) throw error;
        const payload = data as ChartDataPayload | null;
        const merged = mergeCurrentSessionIntoChartSessions(payload?.sessions ?? [], {
          sessionId,
          score,
          total,
        });
        setTrendSessions(lastNChartSessions(merged, 10));
      } catch {
        if (!cancelled) {
          const fallback = mergeCurrentSessionIntoChartSessions([], {
            sessionId,
            score,
            total,
          });
          setTrendSessions(lastNChartSessions(fallback, 10));
        }
      } finally {
        if (!cancelled) setTrendLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [studentId, subjectKey, sessionId, score, total]);

  const wrongAnswers = answers
    .map((answer, index) => ({ answer, index }))
    .filter(({ answer }) => !answer.isCorrect);

  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const [reportingId, setReportingId] = useState<string | null>(null);

  const handleReport = async (answer: AnswerRecord) => {
    if (reportedIds.has(answer.question.id) || reportingId) return;
    setReportingId(answer.question.id);
    try {
      const { error } = await supabase.rpc("report_question", {
        p_question_id: answer.question.id,
        p_student_id: studentId,
        p_session_id: sessionId,
        p_student_answer: answer.studentAnswer,
      });
      if (error) throw error;
      setReportedIds((prev) => new Set(prev).add(answer.question.id));
      fetch("/api/send-question-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_id: studentId,
          student_name: studentName,
          session_id: sessionId,
          question_id: answer.question.id,
          question_subject: answer.question.subject,
          question_content: answer.question.content,
          question_explanation: answer.question.explanation,
          student_answer: answer.studentAnswer,
          correct_answer: answer.question.correct_answer,
        }),
      }).catch(() => {});
    } catch {
      // silent fail — non-critical
    } finally {
      setReportingId(null);
    }
  };

  let scoreColor = "text-red-600";
  let scoreBg = "bg-red-50 border-red-200";
  if (percentage >= 80) {
    scoreColor = "text-emerald-600";
    scoreBg = "bg-emerald-50 border-emerald-200";
  } else if (percentage >= 60) {
    scoreColor = "text-amber-600";
    scoreBg = "bg-amber-50 border-amber-200";
  }

  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm"
      onContextMenu={preventContextMenu}
    >
      <Header studentName={studentName} onLogout={onLogout} />
      <div className="max-w-4xl mx-auto px-4 py-8 sm:px-6 lg:px-8">
        <div className={`text-center p-6 sm:p-8 rounded-2xl border-2 ${scoreBg} mb-8`}>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            測驗完成！
          </h1>
          <p className={`mt-3 text-4xl sm:text-5xl font-extrabold ${scoreColor}`}>
            {score} / {total}
          </p>
          <p className="mt-2 text-lg text-gray-600">{percentage}% 正確</p>
          {balance && (
            <p className="mt-2 text-sm text-gray-500">
              剩餘題目：{balance.remaining_questions < 0 ? "Unlimited" : balance.remaining_questions}
            </p>
          )}
        </div>

        {studentId && (
          <div className="mb-8">
            <PracticeStampCard
              studentId={studentId}
              variant="full"
              earnFeedbackAward={practiceStampAward}
              resultStreakEncouragement
            />
          </div>
        )}

        {trendLoading ? (
          <div className="mb-8 rounded-2xl border border-gray-100 bg-white p-4 text-sm text-gray-500 shadow-md">
            載入正確率趨勢…
          </div>
        ) : (
          <ResultRecentTrendChart sessions={trendSessions} />
        )}

        <div className="relative mb-8 rounded-3xl border-4 border-amber-200/80 bg-gradient-to-br from-amber-50 to-orange-50 px-4 py-4 text-sm leading-relaxed text-slate-800 shadow-md sm:text-base">
          <p
            className="text-pretty whitespace-pre-wrap break-words"
            style={{ fontFamily: "var(--font-baloo2), system-ui" }}
          >
            {summaryText}
          </p>
          <div
            className="absolute -bottom-2 left-6 h-4 w-4 rotate-45 border-b-2 border-r-2 border-amber-200/80 bg-gradient-to-br from-amber-50 to-orange-50"
            aria-hidden
          />
        </div>

        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase w-12">
                  #
                </th>
                <th className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase">
                  你的答案
                </th>
                <th className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase">
                  結果
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {answers.map((answer, i) => {
                const shortAns = isShortAnswer(answer.question);
                return (
                  <tr
                    key={i}
                    className={i % 2 === 0 ? "bg-white" : "bg-gray-50/50"}
                  >
                    <td className="px-3 py-3 text-center text-sm font-medium text-gray-500">
                      {i + 1}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {shortAns ? (
                        <span className="inline-block px-2 py-0.5 rounded-lg bg-gray-100 text-sm font-medium text-gray-700 max-w-[120px] truncate">
                          {answer.studentAnswer}
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-gray-100 text-sm font-bold text-gray-700">
                          {answer.studentAnswer}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {answer.isCorrect ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-xs font-medium">
                          ✓ 正確
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-100 text-red-700 text-xs font-medium">
                          ✗ 錯誤
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {wrongAnswers.length > 0 && (
          <div className="mt-6">
            <h2 className="text-lg font-bold text-gray-800 mb-3">
              錯題解析
            </h2>
            <div className="space-y-4">
              {wrongAnswers.map(({ answer, index }) => (
                <div
                  key={index}
                  className="bg-white rounded-2xl shadow-md border border-red-100 overflow-hidden"
                >
                  <div className="bg-red-50 px-4 py-3 border-b border-red-100 text-sm font-semibold text-gray-800">
                    <span className="text-red-500 mr-1">第 {index + 1} 題</span>
                    <span className="text-gray-400 mx-1">|</span>
                    <span className="text-xs text-gray-600">
                      你的答案：{answer.studentAnswer}
                    </span>
                    <span className="text-gray-400 mx-1">|</span>
                    <span className="text-xs text-emerald-700">
                      正確答案：{answer.question.correct_answer}
                    </span>
                  </div>
                  <div className="px-4 py-4 space-y-3">
                    <div className="rounded-xl bg-gray-50 border border-gray-100 p-3">
                      <p className="text-xs font-semibold text-gray-500 mb-1">題目內容</p>
                      <QuestionContentParagraphs
                        content={answer.question.content}
                        className="text-sm text-gray-800"
                        paragraphGapClass="mt-2"
                      />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="rounded-xl border border-red-100 bg-red-50 p-3">
                        <p className="text-xs font-semibold text-red-500 mb-1">你的答案（值）</p>
                        <p className="text-sm font-semibold text-red-700">
                          {formatAnswerWithValue(answer.question, answer.studentAnswer)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3">
                        <p className="text-xs font-semibold text-emerald-600 mb-1">正確答案（值）</p>
                        <p className="text-sm font-semibold text-emerald-700">
                          {formatAnswerWithValue(
                            answer.question,
                            answer.question.correct_answer
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                      <p className="text-xs font-semibold text-gray-500 mb-1">解釋</p>
                      {answer.question.explanation ? (
                        <QuestionContentParagraphs
                          content={answer.question.explanation}
                          className="text-sm text-gray-700"
                          paragraphGapClass="mt-2"
                        />
                      ) : (
                        <p className="text-sm text-gray-400 italic">沒有解釋</p>
                      )}
                    </div>
                    {hasImage(answer.question) && (
                      <QuestionImage
                        src={getImagePublicUrl(answer.question)!}
                      />
                    )}
                    <div className="pt-1">
                      <button
                        onClick={() => handleReport(answer)}
                        disabled={reportedIds.has(answer.question.id) || reportingId === answer.question.id}
                        className={`text-xs font-medium px-3 py-1.5 rounded-lg transition-all duration-200 ${
                          reportedIds.has(answer.question.id)
                            ? "bg-gray-100 text-gray-400 cursor-default"
                            : reportingId === answer.question.id
                              ? "bg-amber-50 text-amber-400 cursor-wait"
                              : "bg-amber-50 text-amber-600 hover:bg-amber-100 active:scale-[0.97]"
                        }`}
                      >
                        {reportedIds.has(answer.question.id)
                          ? "已反映"
                          : reportingId === answer.question.id
                            ? "提交中..."
                            : "反映這題目"}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
          <button
            onClick={onRestart}
            className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-sky-500 text-white font-semibold rounded-xl hover:bg-sky-600 transition-all duration-200 shadow-md hover:shadow-lg active:scale-[0.98]"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            再做一次
          </button>
          <button
            onClick={onBackToHome}
            className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-white text-sky-700 font-semibold rounded-xl border border-sky-200 hover:bg-sky-50 transition-all duration-200"
          >
            回到主畫面
          </button>
          <button
            onClick={onLogout}
            className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-sky-50 text-sky-700 font-semibold rounded-xl border border-sky-200 hover:bg-sky-100 transition-all duration-200"
          >
            登出
          </button>
        </div>
      </div>
    </div>
  );
}

function QuestionImage({ src }: { src: string }) {
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(
    "loading"
  );
  return (
    <div className="mt-4">
      {status === "loading" && (
        <div className="flex items-center justify-center py-4">
          <Spinner />
          <span className="ml-2 text-indigo-200 text-sm">載入圖片中...</span>
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Question image"
        draggable={false}
        onLoad={() => setStatus("loaded")}
        onError={() => setStatus("error")}
        className={`max-w-full rounded-lg border-2 border-white/20 shadow-md ${
          status === "loaded" ? "" : "hidden"
        }`}
      />
      {status === "error" && (
        <p className="text-indigo-200 text-sm italic py-2">
          圖片無法載入。
        </p>
      )}
    </div>
  );
}

function LoadingScreen() {
  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center"
      onContextMenu={preventContextMenu}
    >
      <div className="text-center">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-indigo-100 mb-4">
          <Spinner size="lg" />
        </div>
        <h2 className="text-xl font-semibold text-gray-800">載入中...</h2>
        <p className="mt-2 text-gray-500">正在準備你的題目</p>
      </div>
    </div>
  );
}

function ErrorScreen({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4"
      onContextMenu={preventContextMenu}
    >
      <div className="text-center max-w-md">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-100 mb-4">
          <svg
            className="w-8 h-8 text-red-500"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.072 16.5c-.77.833.192 2.5 1.732 2.5z"
            />
          </svg>
        </div>
        <h2 className="text-xl font-semibold text-gray-800">出錯了</h2>
        <p className="mt-2 text-gray-500">{error}</p>
        <button
          onClick={onRetry}
          className="mt-6 inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 transition-all duration-200"
        >
          重試
        </button>
      </div>
    </div>
  );
}

function AddStudentScreen({
  mobileNumber,
  onSubmit,
  onBack,
  error,
  setError,
}: {
  mobileNumber: string;
  onSubmit: (form: { studentName: string; avatarStyle: string; gradeLevel: string; schoolId: string | null }) => void;
  onBack: () => void;
  error: string | null;
  setError: (v: string | null) => void;
}) {
  const [studentName, setStudentName] = useState("");
  const [avatarStyle, setAvatarStyle] = useState("");
  const [gradeLevel, setGradeLevel] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileBypass, setTurnstileBypass] = useState(false);
  const [turnstileErrorCode, setTurnstileErrorCode] = useState<string | null>(null);

  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [schoolsLoaded, setSchoolsLoaded] = useState(false);
  const [selectedArea, setSelectedArea] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("get_schools").then(({ data }) => {
      if (data) setSchools(data as SchoolOption[]);
      setSchoolsLoaded(true);
    });
  }, []);

  const areas = [...new Set(schools.map((s) => s.area))];
  const districts = [...new Set(schools.filter((s) => s.area === selectedArea).map((s) => s.district))];
  const filteredSchools = schools.filter((s) => s.area === selectedArea && s.district === selectedDistrict);

  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const canSubmit =
    studentName.trim().length > 0 &&
    avatarStyle !== "" &&
    gradeLevel !== "" &&
    selectedSchoolId !== null &&
    (siteKey && !turnstileBypass ? turnstileToken !== null : true);

  const grades = ["P1", "P2", "P3", "P4", "P5", "P6"];
  const avatars: { value: string; label: string; gradient: string }[] = [
    { value: "Boy", label: "男生", gradient: "from-blue-400 to-indigo-500" },
    { value: "Girl", label: "女生", gradient: "from-pink-400 to-rose-500" },
  ];

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4 py-8" onContextMenu={preventContextMenu}>
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-gray-900">新增學生</h1>
          <p className="mt-1 text-sm text-gray-400">電話號碼：{mobileNumber}</p>
        </div>
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-6 space-y-5">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">學生姓名</label>
            <input value={studentName} onChange={(e) => { setStudentName(e.target.value); if (error) setError(null); }}
              placeholder="輸入學生姓名"
              className="w-full p-3.5 rounded-xl border-2 border-gray-200 text-base outline-none focus:border-indigo-400 transition-colors" />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">姓別</label>
            <div className="flex gap-3">
              {avatars.map((a) => (
                <button key={a.value} onClick={() => { setAvatarStyle(a.value); if (error) setError(null); }}
                  className={`flex-1 py-3 rounded-xl border-2 text-sm font-semibold transition-all duration-200 flex items-center justify-center gap-2 ${
                    avatarStyle === a.value ? `border-indigo-500 bg-gradient-to-br ${a.gradient} text-white shadow-md` : "border-gray-200 text-gray-600 hover:border-indigo-300"
                  }`}>{a.label}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">年級</label>
            <div className="grid grid-cols-3 gap-2">
              {grades.map((g) => (
                <button key={g} onClick={() => { setGradeLevel(g); if (error) setError(null); }}
                  className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-all ${
                    gradeLevel === g ? "border-indigo-500 bg-indigo-50 text-indigo-700 shadow-sm" : "border-gray-200 text-gray-600 hover:border-indigo-300"
                  }`}>{g}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">學校</label>
            {!schoolsLoaded ? <p className="text-sm text-gray-400">載入學校列表中...</p> : (
              <div className="space-y-2">
                <select value={selectedArea} onChange={(e) => { setSelectedArea(e.target.value); setSelectedDistrict(""); setSelectedSchoolId(null); }}
                  className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400 bg-white">
                  <option value="">選擇區域</option>
                  {areas.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                {selectedArea && (
                  <select value={selectedDistrict} onChange={(e) => { setSelectedDistrict(e.target.value); setSelectedSchoolId(null); }}
                    className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400 bg-white">
                    <option value="">選擇地區</option>
                    {districts.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                )}
                {selectedDistrict && (
                  <select value={selectedSchoolId || ""} onChange={(e) => setSelectedSchoolId(e.target.value || null)}
                    className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400 bg-white">
                    <option value="">選擇學校</option>
                    {filteredSchools.map((s) => <option key={s.id} value={s.id}>{s.name_zh || s.name_en}</option>)}
                  </select>
                )}
              </div>
            )}
          </div>

          {siteKey && (
            <div className="flex justify-center">
              <Turnstile
                siteKey={siteKey}
                onSuccess={(token) => {
                  setTurnstileToken(token);
                  setTurnstileBypass(false);
                  setTurnstileErrorCode(null);
                }}
                onError={(code) => {
                  setTurnstileToken(null);
                  setTurnstileBypass(true);
                  setTurnstileErrorCode(normalizeTurnstileErrorCode(code));
                }}
                onExpire={() => {
                  setTurnstileToken(null);
                  if (!turnstileBypass) {
                    setTurnstileErrorCode(null);
                  }
                }}
                options={{ theme: "light", size: "normal" }}
              />
            </div>
          )}
          {turnstileBypass && (
            <p className="text-xs text-amber-600 bg-amber-50 rounded-lg p-2">
              驗證服務暫時不可用，系統已切換為備援模式可繼續操作
              {turnstileErrorCode ? `（錯誤碼：${turnstileErrorCode}）` : ""}。
            </p>
          )}

          <p className="text-xs text-amber-600 bg-amber-50 rounded-lg p-3">
            提示：新增的學生將會共用現有的題目餘額。
          </p>

          {error && <p className="text-sm text-red-500 font-medium">{error}</p>}

          <button onClick={() => onSubmit({ studentName: studentName.trim(), avatarStyle, gradeLevel, schoolId: selectedSchoolId })}
            disabled={!canSubmit}
            className={`w-full py-3.5 rounded-xl text-base font-semibold transition-all duration-200 ${canSubmit ? "bg-indigo-600 text-white hover:bg-indigo-700 shadow-md" : "bg-gray-200 text-gray-400 cursor-not-allowed"}`}>
            新增學生
          </button>
          <button
            onClick={onBack}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
          >
            返回
          </button>
        </div>
      </div>
    </div>
  );
}

function AccountMenuScreen({
  onProfile,
  onAddStudent,
  onBalance,
  onPaymentHistory,
  onUpgrade,
  stampStudentId,
  onStampCard,
  tierStatus,
  onBack,
}: {
  onProfile: () => void;
  onAddStudent: () => void;
  onBalance: () => void;
  onPaymentHistory: () => void;
  onUpgrade: () => void;
  stampStudentId: string | null;
  onStampCard: () => void;
  tierStatus: ParentTierStatus;
  onBack: () => void;
}) {
  const { visible: showStampCardEntry, loading: stampEntryLoading } =
    usePracticeStampCardChromeVisible(stampStudentId);
  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4" onContextMenu={preventContextMenu}>
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">戶口管理</h1>
          <p className="mt-2 text-gray-500">請選擇操作</p>
        </div>
        <div className="space-y-3">
          {!tierStatus.is_paid && (
            <div className="rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
              <p className="text-sm text-gray-700">
                升級月費會員 ($99)，解鎖全港同級排名！助您精準掌握子女中英數實力水平。附設無限題庫，隨時按弱項強化，讓孩子在同儕中脫穎而出！
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={getRankSampleImageUrl()}
                alt="排名範例"
                className="mt-3 w-full rounded-xl border border-gray-200"
              />
              <button
                onClick={onUpgrade}
                className="mt-3 w-full rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                解鎖無限題庫，取得排名資訊
              </button>
            </div>
          )}
          <div className={`rounded-xl border px-4 py-3 ${tierStatus.is_paid ? "border-emerald-200 bg-emerald-50" : "border-gray-200 bg-gray-50"}`}>
            <p className={`text-sm font-semibold ${tierStatus.is_paid ? "text-emerald-700" : "text-gray-700"}`}>
              會員狀態：{tierStatus.is_paid ? "月費用戶" : "免費用戶"}
            </p>
            {tierStatus.is_paid && tierStatus.paid_until && (
              <p className="mt-1 text-xs text-emerald-700/80">
                有效至：{new Date(tierStatus.paid_until).toLocaleDateString("zh-HK")}
              </p>
            )}
          </div>
          <button onClick={onBalance}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-400 to-blue-500 flex items-center justify-center text-white text-xl">📊</div>
            <div className="text-left">
              <p className="text-base font-semibold text-gray-900">題目餘額</p>
              <p className="text-sm text-gray-500">查看餘額及消費記錄</p>
            </div>
          </button>
          {stampStudentId && !stampEntryLoading && showStampCardEntry && (
            <button
              onClick={onStampCard}
              className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-amber-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
            >
              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white text-xl">
                🎫
              </div>
              <div className="text-left">
                <p className="text-base font-semibold text-gray-900">練習印花卡</p>
                <p className="text-sm text-gray-500">印花進度及兌換紀錄</p>
              </div>
            </button>
          )}
          {tierStatus.is_paid && (
            <button
              onClick={onPaymentHistory}
              className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
            >
              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white text-xl">
                💳
              </div>
              <div className="text-left">
                <p className="text-base font-semibold text-gray-900">消費紀錄</p>
                <p className="text-sm text-gray-500">查看付款日期、金額及付款方式</p>
              </div>
            </button>
          )}
          <button onClick={onProfile}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white text-xl">⚙️</div>
            <div className="text-left">
              <p className="text-base font-semibold text-gray-900">更新資料</p>
              <p className="text-sm text-gray-500">修改個人及學生資料</p>
            </div>
          </button>
          <button onClick={onAddStudent}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 flex items-center justify-center text-white text-xl">👦</div>
            <div className="text-left">
              <p className="text-base font-semibold text-gray-900">新增學生</p>
              <p className="text-sm text-gray-500">在此帳戶下新增學生</p>
            </div>
          </button>
        </div>
        <button
          onClick={onBack}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>
      </div>
    </div>
  );
}

function ProfileEditScreen({
  mobileNumber,
  onSaved,
  onBack,
}: {
  mobileNumber: string;
  onSaved: () => void;
  onBack: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const [parentId, setParentId] = useState("");
  const [parentName, setParentName] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [sharedPin, setSharedPin] = useState("");
  const [studentEdits, setStudentEdits] = useState<{
    id: string;
    student_name: string;
    avatar_style: string;
    grade_level: string;
    school_id: string | null;
    gender: string | null;
  }[]>([]);

  const [schools, setSchools] = useState<{ id: string; area: string; district: string; name_zh: string | null; name_en: string }[]>([]);
  const [schoolAreas, setSchoolAreas] = useState<Record<string, string>>({});
  const [schoolDistricts, setSchoolDistricts] = useState<Record<string, string>>({});
  const pinFormatValid = /^[A-Za-z0-9]{6}$/.test(sharedPin);

  useEffect(() => {
    (async () => {
      const [profileRes, schoolsRes] = await Promise.all([
        supabase.rpc("get_parent_profile", { p_mobile: mobileNumber.trim() }),
        supabase.rpc("get_schools"),
      ]);

      if (schoolsRes.data) {
        const s = schoolsRes.data as typeof schools;
        setSchools(s);
        const areaMap: Record<string, string> = {};
        const distMap: Record<string, string> = {};
        s.forEach((sc) => { areaMap[sc.id] = sc.area; distMap[sc.id] = sc.district; });
        setSchoolAreas(areaMap);
        setSchoolDistricts(distMap);
      }

      if (profileRes.data) {
        const d = profileRes.data as {
          parent: { id: string; mobile_number: string; parent_name: string | null; email: string | null };
          students: {
            id: string;
            student_name: string;
            avatar_style: string;
            grade_level: string;
            school_id: string | null;
            gender?: string | null;
          }[];
        };
        setParentId(d.parent.id);
        setParentName(d.parent.parent_name || "");
        setParentEmail(d.parent.email || "");
        setStudentEdits(
          d.students.map((s) => {
            const g = s.gender?.trim() ? s.gender.trim().toUpperCase() : "";
            const fromGender =
              g === "M" ? "Boy" : g === "F" ? "Girl" : s.avatar_style || "Boy";
            return {
              ...s,
              gender: s.gender ?? null,
              avatar_style: fromGender,
            };
          })
        );
      }
      setLoading(false);
    })();
  }, [mobileNumber]);

  const updateStudent = (idx: number, field: string, value: string | null) => {
    setStudentEdits((prev) => prev.map((s, i) => i === idx ? { ...s, [field]: value } : s));
  };

  const handleSave = async () => {
    if (!pinFormatValid) {
      setMsg("密碼需為 6 位英文字母或數字");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      await supabase.rpc("update_parent_profile", {
        p_parent_id: parentId,
        p_parent_name: parentName || null,
        p_email: parentEmail || null,
      });

      for (const s of studentEdits) {
        await supabase.rpc("update_student_profile", {
          p_student_id: s.id,
          p_student_name: s.student_name,
          p_pin_code: sharedPin,
          p_avatar_style: s.avatar_style,
          p_grade_level: s.grade_level,
          p_school_id: s.school_id,
          p_gender: s.avatar_style === "Boy" ? "M" : s.avatar_style === "Girl" ? "F" : null,
        });
      }

      setMsg("資料已更新");
      setTimeout(() => {
        onSaved();
      }, 1000);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "儲存失敗，請重試");
    } finally {
      setSaving(false);
    }
  };

  const grades = ["P1", "P2", "P3", "P4", "P5", "P6"];
  const avatars = [
    { value: "Boy", label: "男生" },
    { value: "Girl", label: "女生" },
  ];

  if (loading) {
    return (
      <div className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center">
        <div className="text-center">
          <Spinner size="lg" />
          <p className="mt-2 text-gray-500">載入資料中...</p>
        </div>
      </div>
    );
  }

  const getSchoolSelector = (idx: number) => {
    const s = studentEdits[idx];
    const currentSchool = schools.find((sc) => sc.id === s.school_id);
    const selectedArea = currentSchool ? schoolAreas[currentSchool.id] || "" : (s as unknown as Record<string, string>).__area || "";
    const selectedDistrict = currentSchool ? schoolDistricts[currentSchool.id] || "" : (s as unknown as Record<string, string>).__district || "";

    const areas = [...new Set(schools.map((sc) => sc.area))];
    const districts = [...new Set(schools.filter((sc) => sc.area === selectedArea).map((sc) => sc.district))];
    const filtered = schools.filter((sc) => sc.area === selectedArea && sc.district === selectedDistrict);

    return (
      <div className="space-y-2">
        <select
          value={selectedArea}
          onChange={(e) => {
            updateStudent(idx, "school_id", null);
            updateStudent(idx, "__area" as string, e.target.value);
            updateStudent(idx, "__district" as string, "");
          }}
          className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-white outline-none focus:border-indigo-400"
        >
          <option value="">選擇區域</option>
          {areas.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        {selectedArea && (
          <select
            value={selectedDistrict}
            onChange={(e) => {
              updateStudent(idx, "school_id", null);
              updateStudent(idx, "__district" as string, e.target.value);
            }}
            className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-white outline-none focus:border-indigo-400"
          >
            <option value="">選擇地區</option>
            {districts.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        )}
        {selectedDistrict && (
          <select
            value={s.school_id || ""}
            onChange={(e) => updateStudent(idx, "school_id", e.target.value || null)}
            className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-white outline-none focus:border-indigo-400"
          >
            <option value="">選擇學校</option>
            {filtered.map((sc) => (
              <option key={sc.id} value={sc.id}>{sc.name_zh || sc.name_en}</option>
            ))}
          </select>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm" onContextMenu={preventContextMenu}>
      <div className="bg-white/80 backdrop-blur border-b border-gray-200 px-4 py-3">
        <span className="text-sm font-medium text-gray-700">更新資料</span>
      </div>
      <div className="max-w-lg mx-auto px-4 py-6 space-y-6">
        <p className="text-sm text-gray-400">電話號碼：{mobileNumber}</p>

        <div className="bg-white rounded-2xl shadow-md border border-gray-100 p-5 space-y-4">
          <h2 className="text-base font-bold text-gray-800">家長資料</h2>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">家長姓名</label>
            <input value={parentName} onChange={(e) => setParentName(e.target.value)}
              placeholder="輸入家長姓名"
              className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">電郵地址</label>
            <input type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)}
              placeholder="輸入電郵地址"
              className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400" />
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-md border border-gray-100 p-5 space-y-4">
          <h2 className="text-base font-bold text-gray-800">密碼</h2>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">登入密碼（6 位英文或數字，所有學生共用）</label>
            <input value={sharedPin} onChange={(e) => setSharedPin(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 6))}
              maxLength={6}
              className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400" />
            <p className="mt-2 text-xs text-gray-500">
              儲存後會以加密方式更新，不會在前端或資料庫中保存可讀明文。
            </p>
          </div>
        </div>

        {studentEdits.map((s, idx) => (
          <div key={s.id} className="bg-white rounded-2xl shadow-md border border-gray-100 p-5 space-y-4">
            <h2 className="text-base font-bold text-gray-800">學生資料 {studentEdits.length > 1 ? `(${idx + 1})` : ""}</h2>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">學生姓名</label>
              <input value={s.student_name} onChange={(e) => updateStudent(idx, "student_name", e.target.value)}
                className="w-full p-3 rounded-xl border-2 border-gray-200 text-sm outline-none focus:border-indigo-400" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">姓別</label>
              <div className="flex gap-2">
                {avatars.map((a) => (
                  <button key={a.value} onClick={() => updateStudent(idx, "avatar_style", a.value)}
                    className={`flex-1 py-2 rounded-xl border-2 text-sm font-semibold transition-all ${
                      s.avatar_style === a.value
                        ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                        : "border-gray-200 text-gray-600 hover:border-indigo-300"
                    }`}>
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">年級</label>
              <div className="grid grid-cols-3 gap-2">
                {grades.map((g) => (
                  <button key={g} onClick={() => updateStudent(idx, "grade_level", g)}
                    className={`py-2 rounded-xl border-2 text-sm font-semibold transition-all ${
                      s.grade_level === g
                        ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                        : "border-gray-200 text-gray-600 hover:border-indigo-300"
                    }`}>
                    {g}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">學校</label>
              {getSchoolSelector(idx)}
            </div>
          </div>
        ))}

        {msg && <p className={`text-sm text-center ${msg.includes("已更新") ? "text-emerald-600" : "text-red-500"}`}>{msg}</p>}

        <div className="flex gap-3">
          <button onClick={handleSave} disabled={saving}
            className="flex-1 py-3.5 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 transition-all shadow-md disabled:opacity-50">
            {saving ? "儲存中..." : "儲存"}
          </button>
          <button onClick={onBack}
            className="flex-1 py-3.5 rounded-xl bg-white text-gray-700 font-semibold border border-gray-300 hover:bg-gray-50 transition-all">
            返回
          </button>
        </div>
      </div>
    </div>
  );
}

function ForgotPasswordScreen({ mobileNumber, onBack }: { mobileNumber: string; onBack: () => void }) {
  const [mobile, setMobile] = useState(mobileNumber.trim());
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState(false);
  const mobileValid = /^\d{8}$/.test(mobile.trim());
  const emailValid = email.trim().length > 0;
  const canSubmit = mobileValid && emailValid && !loading;

  const handleSubmit = async () => {
    if (!mobileValid) {
      setMsg("請先輸入 8 位電話號碼。");
      return;
    }
    if (!emailValid) return;
    setLoading(true);
    setMsg("");
    try {
      const res = await fetch("/api/send-reset-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), mobile: mobile.trim() }),
      });
      const data = await res.json();
      if (data.found === false) {
        setMsg("此電郵地址與你的帳戶記錄不符，請重新輸入。");
      } else if (data.sent) {
        setSent(true);
      } else if (!res.ok && data.code === "missing_mobile") {
        setMsg("請先輸入電話號碼。");
      } else if (!res.ok && data.code === "missing_email") {
        setMsg("請輸入註冊電郵地址。");
      } else if (!res.ok && data.code === "email_service_not_configured") {
        setMsg("系統暫時未啟用電郵服務，請稍後再試或聯絡客服。");
      } else {
        setMsg(data.detail ? `發送失敗：${data.detail}` : "發送失敗，請重試。");
      }
    } catch {
      setMsg("發送失敗，請重試。");
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <div className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4" onContextMenu={preventContextMenu}>
        <div className="w-full max-w-sm text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-emerald-100 mb-4">
            <svg className="w-8 h-8 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <h1 className="text-xl font-bold text-gray-900 mb-2">電郵已發送</h1>
          <p className="text-sm text-gray-500 mb-6">
            密碼重設連結已發送到 <strong>{email}</strong>，請檢查你的電郵（包括垃圾郵件資料夾）。連結將於 1 小時後失效。
          </p>
          <button onClick={onBack}
            className="px-8 py-3.5 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 transition-all shadow-md">
            返回
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4" onContextMenu={preventContextMenu}>
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">忘記密碼</h1>
          <p className="mt-2 text-gray-500">請輸入你註冊時使用的電話號碼及電郵地址</p>
        </div>
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-6 space-y-4">
          <input
            type="tel"
            value={mobile}
            onChange={(e) => {
              setMobile(e.target.value.replace(/\D/g, "").slice(0, 8));
              setMsg("");
            }}
            onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
            placeholder="輸入電話號碼（8位）"
            className={`w-full p-4 rounded-xl border-2 text-base outline-none transition-colors ${
              mobile.length > 0 && !mobileValid
                ? "border-red-300"
                : "border-gray-200 focus:border-indigo-400"
            }`}
          />
          <input
            type="email"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setMsg(""); }}
            onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
            placeholder="輸入電郵地址"
            className="w-full p-4 rounded-xl border-2 border-gray-200 text-base outline-none focus:border-indigo-400 transition-colors"
          />
          {msg && <p className="text-sm text-red-500">{msg}</p>}
          <button
            onClick={handleSubmit}
            disabled={!canSubmit}
            className={`w-full py-3.5 rounded-xl text-base font-semibold transition-all duration-200 ${
              canSubmit
                ? "bg-indigo-600 text-white hover:bg-indigo-700 shadow-md"
                : "bg-gray-200 text-gray-400 cursor-not-allowed"
            }`}
          >
            {loading ? "發送中..." : "發送重設連結"}
          </button>
          <button onClick={onBack} className="w-full text-center text-sm text-gray-500 hover:text-gray-700">返回</button>
        </div>
      </div>
    </div>
  );
}

function BalanceViewScreen({ mobileNumber, onBack }: { mobileNumber: string; onBack: () => void }) {
  const [balanceSubject, setBalanceSubject] = useState(PRIMARY_QUIZ_SUBJECT);
  const [data, setData] = useState<ParentBalanceView | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [fetchKey, setFetchKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const res = await fetchParentBalanceViewWithFallback(
        mobileNumber.trim(),
        balanceSubject,
        viewMonth.year,
        viewMonth.month
      );
      if (!cancelled) {
        setData(res);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mobileNumber, viewMonth, fetchKey, balanceSubject]);

  const prevMonth = () => {
    setLoading(true);
    setViewMonth((prev) => ({
      year: prev.month === 1 ? prev.year - 1 : prev.year,
      month: prev.month === 1 ? 12 : prev.month - 1,
    }));
    setFetchKey((k) => k + 1);
  };
  const nextMonth = () => {
    const now = new Date();
    const currentYM = now.getFullYear() * 12 + now.getMonth() + 1;
    const nextYM = viewMonth.year * 12 + viewMonth.month + 1;
    if (nextYM > currentYM) return;
    setLoading(true);
    setViewMonth((prev) => ({
      year: prev.month === 12 ? prev.year + 1 : prev.year,
      month: prev.month === 12 ? 1 : prev.month + 1,
    }));
    setFetchKey((k) => k + 1);
  };

  const monthLabel = `${viewMonth.year} 年 ${viewMonth.month} 月`;
  const isUnlimited = Boolean(data && data.total_balance < 0);
  const totalBalanceLabel = isUnlimited ? "Unlimited" : String(data?.total_balance ?? 0);

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm" onContextMenu={preventContextMenu}>
      <div className="bg-white/80 backdrop-blur border-b border-gray-200 px-4 py-3">
        <span className="text-sm font-medium text-gray-700">題目餘額</span>
      </div>
      <div className="max-w-lg mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-wrap gap-2">
          {STUDENT_SUBJECT_OPTIONS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => {
                if (s.key === balanceSubject) return;
                setBalanceSubject(s.key);
              }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                balanceSubject === s.key
                  ? "bg-indigo-600 text-white shadow-md"
                  : "bg-white text-gray-600 border border-gray-200 hover:border-indigo-300"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {data && (
          <div className="bg-gradient-to-r from-indigo-600 to-purple-600 rounded-2xl shadow-md p-5">
            <p className="text-indigo-100 text-xs font-medium">題目餘額（共享）</p>
            <p className="text-white text-4xl font-extrabold mt-1">{totalBalanceLabel}</p>
            <p className="text-indigo-200 text-xs mt-2">此餘額由所有學生共用</p>
          </div>
        )}

        <div className="flex items-center justify-between">
          <button onClick={prevMonth} className="p-2 rounded-lg hover:bg-white transition-colors text-gray-600 hover:text-indigo-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          </button>
          <span className="text-base font-semibold text-gray-800">{monthLabel}</span>
          <button onClick={nextMonth} className="p-2 rounded-lg hover:bg-white transition-colors text-gray-600 hover:text-indigo-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>

        {loading ? (
          <div className="text-center py-8"><Spinner size="lg" /></div>
        ) : data && data.records.length > 0 ? (
          <div className="bg-white rounded-2xl shadow-md border border-gray-100 overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">日期</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">學生</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500">練習題數</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.records.map((record) => {
                  const [, mm, dd] = record.date.split("-");
                  const dateStr = `${Number(mm)}/${Number(dd)}`;
                  return (
                    <tr key={record.id}>
                      <td className="px-3 py-2 text-xs text-gray-500">{dateStr}</td>
                      <td className="px-3 py-2 text-xs text-gray-600">{record.student_name}</td>
                      <td className="px-3 py-2 text-xs font-semibold text-right text-red-500">
                        -{record.questions_practiced}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center py-8">
            <p className="text-gray-400 text-sm">本月暫無交易記錄</p>
          </div>
        )}

        <button
          onClick={onBack}
          className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>
        <ContactFooter />
      </div>
    </div>
  );
}

function PaymentHistoryScreen({ mobileNumber, onBack }: { mobileNumber: string; onBack: () => void }) {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [yearOptions, setYearOptions] = useState<number[]>([currentYear]);
  const [records, setRecords] = useState<ParentPaymentHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/payment/history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mobile_number: mobileNumber.trim(),
            year: selectedYear,
          }),
        });
        const payload = (await res.json()) as {
          records?: ParentPaymentHistoryRow[];
          available_years?: number[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(payload.error || "未能載入消費紀錄");
        }
        if (cancelled) return;
        const years = (payload.available_years ?? [])
          .filter((year) => Number.isInteger(year))
          .sort((a, b) => b - a);
        setYearOptions(years.length > 0 ? years : [currentYear]);
        setRecords(payload.records ?? []);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "未能載入消費紀錄");
        setRecords([]);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mobileNumber, selectedYear, currentYear]);

  const formatAmount = (amount: number | null) => {
    if (amount === null || Number.isNaN(amount)) return "—";
    return `HKD ${Math.round(amount)}`;
  };

  const formatPaymentMethod = (record: ParentPaymentHistoryRow) => {
    return (
      record.payment_method_label ||
      record.payment_method_brand ||
      record.payment_method_type ||
      record.payment_method ||
      "—"
    );
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("zh-HK", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm" onContextMenu={preventContextMenu}>
      <div className="bg-white/80 backdrop-blur border-b border-gray-200 px-4 py-3">
        <span className="text-sm font-medium text-gray-700">消費紀錄</span>
      </div>
      <div className="max-w-lg mx-auto px-4 py-6 space-y-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <label htmlFor="payment-history-year" className="block text-xs font-semibold text-gray-500 mb-2">
            年份
          </label>
          <select
            id="payment-history-year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-300"
          >
            {yearOptions.map((year) => (
              <option key={year} value={year}>
                {year} 年
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="text-center py-8">
            <Spinner size="lg" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">{error}</div>
        ) : records.length > 0 ? (
          <div className="bg-white rounded-2xl shadow-md border border-gray-100 overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">日期</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500">金額</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">付款方式</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {records.map((record) => (
                  <tr key={record.id}>
                    <td className="px-3 py-2 text-xs text-gray-600">
                      {formatDate(record.paid_at || record.created_at)}
                    </td>
                    <td className="px-3 py-2 text-xs font-semibold text-gray-700 text-right">
                      {formatAmount(record.final_amount_hkd)}
                    </td>
                    <td className="px-3 py-2 text-xs text-gray-600">{formatPaymentMethod(record)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center py-8">
            <p className="text-gray-400 text-sm">{selectedYear} 年暫無付款紀錄</p>
          </div>
        )}

        <button
          onClick={onBack}
          className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>
        <ContactFooter />
      </div>
    </div>
  );
}

function ContactFooter() {
  return (
    <div className="mt-8 py-4 border-t border-gray-200 text-center">
      <p className="text-xs text-gray-400">
        有問題或意見？請聯絡{" "}
        <a href="mailto:cs@gearupquiz.com" className="text-indigo-500 hover:text-indigo-600">
          cs@gearupquiz.com
        </a>
      </p>
    </div>
  );
}

const CHECK_RANKING_SUBJECT_OPTIONS: { key: string; label: string }[] = [
  { key: CHINESE_QUIZ_SUBJECT, label: "中文" },
  { key: ENGLISH_QUIZ_SUBJECT, label: "英文" },
  { key: PRIMARY_QUIZ_SUBJECT, label: "數學" },
];

const CHECK_RANKING_SCOPE_OPTIONS: { key: CheckRankingScopeKey; label: string }[] = [
  { key: "grade", label: "全港同級" },
  { key: "district", label: "比較地區" },
  { key: "school", label: "比較學校" },
];

function CheckRankingScreen({
  student,
  tierStatus,
  scope,
  subject,
  district,
  schoolId,
  schools,
  schoolsLoaded,
  onScopeChange,
  onSubjectChange,
  onDistrictChange,
  onSchoolChange,
  onQuery,
  queryLoading,
  ui,
  filterError,
  onBack,
  onUpgrade,
  onAccount,
}: {
  student: Student | null;
  tierStatus: ParentTierStatus;
  scope: CheckRankingScopeKey | "";
  subject: string;
  district: string;
  schoolId: string;
  schools: SchoolOption[];
  schoolsLoaded: boolean;
  onScopeChange: (s: CheckRankingScopeKey | "") => void;
  onSubjectChange: (s: string) => void;
  onDistrictChange: (d: string) => void;
  onSchoolChange: (id: string) => void;
  onQuery: () => void;
  queryLoading: boolean;
  ui: CheckRankingUiState;
  filterError: string | null;
  onBack: () => void;
  onUpgrade: () => void;
  onAccount: () => void;
}) {
  const paid = tierStatus.is_paid;
  const needsSchoolHard =
    (scope === "district" || scope === "school") && !student?.school_id;
  const districtOptions = [...new Set(schools.map((s) => s.district).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, "zh-Hant")
  );
  const schoolsInDistrict = schools.filter((s) => s.district === district);
  const geoReady =
    scope === "grade" ||
    (scope === "district" && district.trim().length > 0) ||
    (scope === "school" && district.trim().length > 0 && Boolean(schoolId));
  const queryReady =
    Boolean(scope) && Boolean(subject) && geoReady && !needsSchoolHard;
  const filtersDisabled = !paid || queryLoading;
  const ctaDisabled = filtersDisabled || !queryReady;
  const emptyCopy = "請先選擇範圍同科目並查詢排名。";
  const loadingCopy = "正在載入排名…";
  const footnote =
    "僅計算該科目累積完成至少 100 題的同級學生；以最近 10 次練習平均正確率排序。全港同級資料每日更新；比較地區／比較學校為即時比較。";
  const showGeoHelper =
    scope === "district" || scope === "school";

  const posPct = (rank: number, total: number) =>
    total <= 1 ? 50 : Math.min(100, Math.max(0, ((total - rank) / (total - 1)) * 100));

  const cardBody = (slot: "summary" | "bar" | "metric" | "note"): string | ReactNode => {
    if (!paid) return emptyCopy;
    if (ui.kind === "idle") return emptyCopy;
    if (ui.kind === "loading") return loadingCopy;
    if (ui.kind === "not_eligible") {
      return "此科目累積未滿 100 題，暫時未能顯示排名。完成更多練習後再查詢。";
    }
    if (ui.kind === "needs_school") {
      if (slot === "summary") {
        return (
          <div className="space-y-3">
            <p className="text-sm text-gray-700 leading-relaxed">
              尚未設定學校資料。請先到「戶口管理」為學生選擇學校，再查詢比較地區或比較學校排名。
            </p>
            <button
              type="button"
              onClick={onAccount}
              className="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              前往戶口管理
            </button>
          </div>
        );
      }
      return emptyCopy;
    }
    if (ui.kind === "tiny_cohort") {
      return "此範圍暫時未有足夠同級學生可比較，請稍後再試或改選「全港同級」。";
    }
    if (ui.kind === "error") {
      return ui.message;
    }
    if (ui.kind !== "success") return emptyCopy;

    if (slot === "summary") {
      return <p className="text-sm text-gray-800 font-medium leading-relaxed">{ui.summaryLine}</p>;
    }
    if (slot === "bar") {
      const pct = posPct(ui.rank, ui.total);
      return (
        <div className="relative h-9 select-none" role="img" aria-label="相對位置（紅至綠）">
          <div className="absolute inset-0 flex rounded-lg overflow-hidden">
            <div className="flex-1 bg-gradient-to-b from-rose-400 to-rose-500" />
            <div className="flex-1 bg-gradient-to-b from-amber-300 to-amber-400" />
            <div className="flex-1 bg-gradient-to-b from-emerald-400 to-emerald-500" />
          </div>
          <div
            className="absolute -top-1 w-0 h-0 border-l-[7px] border-r-[7px] border-b-[9px] border-l-transparent border-r-transparent border-b-gray-800 -translate-x-1/2"
            style={{ left: `${pct}%` }}
          />
        </div>
      );
    }
    if (slot === "metric") {
      const t = ui.calculatedAt ? new Date(ui.calculatedAt) : null;
      const updatedStr =
        t && ui.scopeKey === "grade"
          ? `${t.getFullYear()}/${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`
          : null;
      return (
        <div className="text-sm text-gray-800">
          <p>
            最近 10 次練習平均正確率：
            {(Math.round(Number(ui.last10Avg) * 10) / 10).toFixed(1)}%
          </p>
          {updatedStr && <p className="mt-1 text-xs text-gray-500">更新：{updatedStr}</p>}
          {!updatedStr && ui.scopeKey !== "grade" && (
            <p className="mt-1 text-xs text-gray-500">比較地區／比較學校為即時比較。</p>
          )}
        </div>
      );
    }
    return <p className="text-xs text-gray-600 leading-relaxed">{footnote}</p>;
  };

  if (!student) {
    return (
      <div
        className="min-h-screen bg-white/60 backdrop-blur-sm flex flex-col items-center justify-center px-4"
        onContextMenu={preventContextMenu}
      >
        <p className="text-gray-600 mb-6">請先選擇學生。</p>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 hover:bg-sky-50"
        >
          返回
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm" onContextMenu={preventContextMenu}>
      <div className="bg-white/80 backdrop-blur border-b border-gray-200 px-4 py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="text-sm font-medium text-sky-700 hover:text-sky-800"
        >
          ← 返回
        </button>
        <h1 className="text-lg font-bold text-gray-900 flex-1 text-center pr-14">檢查排名</h1>
      </div>
      <div className="max-w-4xl mx-auto px-4 py-5 sm:px-6">
        <p className="text-sm text-gray-600 mb-4">
          學生：{student.student_name}　{student.grade_level}
        </p>

        <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 space-y-3">
          <p className="text-sm font-semibold text-indigo-900">選擇比較範圍</p>
          <p className="text-xs text-indigo-700 leading-relaxed">
            請先選擇範圍同科目，再按「查詢排名」。排名唔會喺開啟頁面時自動載入。
          </p>

          {!paid && (
            <div className="rounded-lg border border-indigo-200 bg-white/90 p-3 space-y-3">
              <p className="text-sm text-gray-800 leading-relaxed">
                檢查排名只供月費用戶使用。升級月費會員後，即可比較全港同級／比較地區／比較學校表現。
              </p>
              <button
                type="button"
                onClick={onUpgrade}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                升級月費會員
              </button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 sm:items-end">
            <div className="min-w-0 sm:min-w-[180px]">
              <label className="block text-xs font-medium text-gray-700 mb-1">範圍</label>
              <select
                className="w-full p-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-800 disabled:opacity-50"
                value={scope}
                disabled={filtersDisabled}
                onChange={(e) => onScopeChange(e.target.value as CheckRankingScopeKey | "")}
              >
                <option value="">請選擇範圍</option>
                {CHECK_RANKING_SCOPE_OPTIONS.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0 sm:min-w-[200px]">
              <label className="block text-xs font-medium text-gray-700 mb-1">科目</label>
              <select
                className="w-full p-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-800 disabled:opacity-50"
                value={subject}
                disabled={filtersDisabled}
                onChange={(e) => onSubjectChange(e.target.value)}
              >
                <option value="">請選擇科目</option>
                {CHECK_RANKING_SUBJECT_OPTIONS.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            {scope === "district" && (
              <div className="min-w-0 sm:min-w-[200px]">
                <label className="block text-xs font-medium text-gray-700 mb-1">地區</label>
                <select
                  className="w-full p-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-800 disabled:opacity-50"
                  value={district}
                  disabled={filtersDisabled || needsSchoolHard || !schoolsLoaded}
                  onChange={(e) => onDistrictChange(e.target.value)}
                >
                  <option value="">請選擇地區</option>
                  {districtOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {scope === "school" && (
              <>
                <div className="min-w-0 sm:min-w-[200px]">
                  <label className="block text-xs font-medium text-gray-700 mb-1">地區</label>
                  <select
                    className="w-full p-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-800 disabled:opacity-50"
                    value={district}
                    disabled={filtersDisabled || needsSchoolHard || !schoolsLoaded}
                    onChange={(e) => onDistrictChange(e.target.value)}
                  >
                    <option value="">請選擇地區</option>
                    {districtOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0 sm:min-w-[220px]">
                  <label className="block text-xs font-medium text-gray-700 mb-1">學校</label>
                  <select
                    className="w-full p-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-800 disabled:opacity-50"
                    value={schoolId}
                    disabled={
                      filtersDisabled ||
                      needsSchoolHard ||
                      !schoolsLoaded ||
                      !district.trim()
                    }
                    onChange={(e) => onSchoolChange(e.target.value)}
                  >
                    <option value="">
                      {district.trim() ? "請選擇學校" : "請先選擇地區"}
                    </option>
                    {schoolsInDistrict.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name_zh || s.name_en}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <button
              type="button"
              onClick={onQuery}
              disabled={ctaDisabled}
              className="sm:ml-auto px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 w-full sm:w-auto"
            >
              {queryLoading ? "查詢中…" : "查詢排名"}
            </button>
          </div>
          {showGeoHelper && !needsSchoolHard && (
            <p className="text-xs text-indigo-700 leading-relaxed">
              可選擇任意地區／學校作比較；預設為學生本身地區／學校。
            </p>
          )}
          {needsSchoolHard && (
            <div className="rounded-lg border border-indigo-200 bg-white/90 p-3 space-y-3">
              <p className="text-sm text-gray-800 leading-relaxed">
                尚未設定學校資料。請先到「戶口管理」為學生選擇學校，再查詢比較地區或比較學校排名。
              </p>
              <button
                type="button"
                onClick={onAccount}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                前往戶口管理
              </button>
            </div>
          )}
          {filterError && <p className="text-sm text-red-600">{filterError}</p>}
        </div>

        <div className="mt-6">
          <p className="text-sm font-bold text-gray-800">排名結果</p>
          <p className="text-xs text-gray-500 mt-1 mb-3 leading-relaxed">
            以下結果會按你已選擇的範圍／科目顯示；未查詢前唔顯示數據。
          </p>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-xl border border-gray-200 bg-white p-3 min-h-[120px] flex flex-col">
              <p className="text-xs font-semibold text-gray-600 mb-2">名次摘要</p>
              <div className="flex-1 flex items-center justify-center text-center px-1">
                <div className="text-xs text-gray-500 w-full [&_.text-sm]:text-sm [&_.text-sm]:text-gray-800">
                  {cardBody("summary")}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-3 min-h-[120px] flex flex-col">
              <p className="text-xs font-semibold text-gray-600 mb-2">相對位置</p>
              <div className="flex-1 flex items-center justify-center text-center px-1">
                <div className="text-xs text-gray-500 w-full">{cardBody("bar")}</div>
              </div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-3 min-h-[120px] flex flex-col">
              <p className="text-xs font-semibold text-gray-600 mb-2">正確率</p>
              <div className="flex-1 flex items-center justify-center text-center px-1">
                <div className="text-xs text-gray-500 w-full">{cardBody("metric")}</div>
              </div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-3 min-h-[120px] flex flex-col">
              <p className="text-xs font-semibold text-gray-600 mb-2">比較說明</p>
              <div className="flex-1 flex items-center justify-center text-center px-1">
                <div className="text-xs text-gray-500 w-full">{cardBody("note")}</div>
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="mt-8 inline-flex w-full max-w-sm mx-auto flex items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 hover:bg-sky-50"
        >
          返回
        </button>
      </div>
    </div>
  );
}

function RoleSelectScreen({
  onStudent,
  onParent,
  onCheckRanking,
  onAccount,
  onUpgrade,
  tierStatus,
  onBack,
}: {
  onStudent: () => void;
  onParent: () => void;
  onCheckRanking: () => void;
  onAccount: () => void;
  onUpgrade: () => void;
  tierStatus: ParentTierStatus;
  onBack: () => void;
}) {
  const whatsappHref = `https://wa.me/85252861715?text=${encodeURIComponent("客戶服務查詢")}`;

  return (
    <div
      className="min-h-screen bg-white/60 backdrop-blur-sm flex items-center justify-center px-4"
      onContextMenu={preventContextMenu}
    >
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">選擇身份</h1>
          <p className="mt-2 text-gray-500">請選擇登入身份</p>
          <div className={`mt-3 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
            tierStatus.is_paid ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-700"
          }`}>
            {tierStatus.is_paid ? "月費用戶" : "免費用戶"}
          </div>
        </div>
        {!tierStatus.is_paid && (
          <div className="mb-3 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
            <HomePageNoticeBlock className="mb-3" />
            <p className="text-sm text-gray-700">
              升級月費會員 ($99)，解鎖全港同級排名！助您精準掌握子女中英數實力水平。附設無限題庫，隨時按弱項強化，讓孩子在同儕中脫穎而出！
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={getRankSampleImageUrl()}
              alt="排名範例"
              className="mt-3 w-full rounded-xl border border-gray-200"
            />
            <button
              onClick={onUpgrade}
              className="mt-3 w-full rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              解鎖無限題庫，取得排名資訊
            </button>
          </div>
        )}
        {tierStatus.is_paid && <HomePageNoticeBlock className="mb-3" />}
        <div className="space-y-3">
          <button
            onClick={onStudent}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
          >
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center text-white text-xl">
              📝
            </div>
            <div className="text-left">
              <p className="text-base font-semibold text-gray-900">學生</p>
              <p className="text-sm text-gray-500">開始練習</p>
            </div>
          </button>
          <button
            onClick={onParent}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
          >
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white text-xl">
              📊
            </div>
            <div className="text-left">
              <p className="text-base font-semibold text-gray-900">家長</p>
              <p className="text-sm text-gray-500">查看練習報告</p>
            </div>
          </button>
          <button
            type="button"
            onClick={onCheckRanking}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
          >
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-violet-400 to-indigo-600 flex items-center justify-center text-white text-xl">
              📈
            </div>
            <div className="text-left">
              <p className="text-base font-semibold text-gray-900">檢查排名</p>
              <p className="text-sm text-gray-500">全港同級／比較地區／比較學校比較</p>
            </div>
          </button>
          <button
            onClick={onAccount}
            className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
          >
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white text-xl">
              ⚙️
            </div>
            <div className="text-left">
              <p className="text-base font-semibold text-gray-900">戶口管理</p>
              <p className="text-sm text-gray-500">題目餘額及管理戶口資料</p>
            </div>
          </button>
          {tierStatus.is_paid && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full bg-white rounded-2xl shadow-md border border-gray-100 p-6 flex items-center gap-4 hover:border-indigo-300 hover:shadow-lg transition-all duration-200 active:scale-[0.98]"
            >
              <div className="w-12 h-12 rounded-full bg-[#25D366] flex items-center justify-center text-white">
                <svg
                  viewBox="0 0 24 24"
                  width="24"
                  height="24"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    fill="currentColor"
                    d="M20.52 3.48A11.82 11.82 0 0 0 12.12 0C5.54 0 .18 5.36.18 11.94c0 2.1.55 4.15 1.6 5.97L0 24l6.28-1.65a11.9 11.9 0 0 0 5.84 1.5h.01c6.58 0 11.94-5.36 11.94-11.94 0-3.2-1.25-6.2-3.55-8.43ZM12.13 21.8h-.01a9.86 9.86 0 0 1-5.03-1.38l-.36-.22-3.72.98 1-3.62-.24-.37a9.82 9.82 0 0 1-1.5-5.25c0-5.44 4.42-9.86 9.87-9.86 2.64 0 5.12 1.03 6.98 2.9a9.8 9.8 0 0 1 2.9 6.97c0 5.44-4.43 9.85-9.88 9.85Zm5.4-7.35c-.3-.15-1.8-.89-2.08-.99-.28-.1-.49-.15-.69.15-.2.3-.79.99-.96 1.2-.18.2-.36.23-.67.08-.3-.15-1.29-.47-2.46-1.5-.91-.8-1.52-1.8-1.7-2.1-.18-.3-.02-.46.13-.6.13-.13.3-.34.45-.5.15-.18.2-.3.3-.5.1-.2.05-.38-.02-.53-.08-.15-.69-1.67-.95-2.29-.25-.6-.5-.52-.69-.53h-.59c-.2 0-.53.08-.8.38-.28.3-1.06 1.03-1.06 2.5s1.08 2.9 1.23 3.1c.15.2 2.12 3.24 5.13 4.54.72.31 1.28.5 1.72.64.72.23 1.37.2 1.89.12.58-.09 1.8-.74 2.05-1.45.26-.72.26-1.33.18-1.45-.07-.13-.28-.2-.58-.35Z"
                  />
                </svg>
              </div>
              <div className="text-left">
                <p className="text-base font-semibold text-gray-900">客戶服務</p>
                <p className="text-sm text-gray-500">WhatsApp 即時查詢</p>
              </div>
            </a>
          )}
        </div>
        <button
          onClick={onBack}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>
        {!tierStatus.is_paid && (
          <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-center text-sm text-indigo-700">
            有問題或意見？歡迎電郵至{" "}
            <a
              href="mailto:cs@gearupquiz.com"
              className="font-semibold underline decoration-indigo-300 underline-offset-2 hover:text-indigo-900"
            >
              cs@gearupquiz.com
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function ParentGradeRankPanel({
  studentName,
  rank,
  subjectUiLabel,
}: {
  studentName: string;
  rank: ParentGradeRankPayload | null;
  /** Current dashboard subject tab (rank + charts match this subject) */
  subjectUiLabel: string;
}) {
  const notReady = (
    <div className="relative overflow-hidden rounded-2xl border border-dashed border-gray-200 bg-gradient-to-b from-rose-100/80 via-amber-100/80 to-emerald-100/80 h-14" aria-hidden>
      <div className="absolute inset-0 flex items-center justify-center bg-white/60 backdrop-blur-[1px]">
        <p className="text-center text-xs text-gray-600 px-3 leading-relaxed">
          學生完成100題練習後，系統將會提供評級數據。
        </p>
      </div>
    </div>
  );

  if (!rank || !rank.has_snapshot) {
    return (
      <div className="mb-4 rounded-2xl border border-amber-100 bg-amber-50/50 px-4 py-3">
        <p className="text-[11px] text-gray-500 mb-2 leading-snug">
          「同級排名」按<strong>{subjectUiLabel}</strong>科目計算（與下方練習列表、趨勢圖同一科目）。
        </p>
        <p className="text-sm text-amber-800/90">暫無同級排名資料（系統每日更新）。</p>
        <p className="mt-1 text-[11px] text-gray-400 leading-snug">
          僅計算<strong>{subjectUiLabel}</strong>科目已累積完成至少 100 題的學生；排名以該科目「最近 10 次練習」的平均正確率比較，每日凌晨批次更新。
        </p>
      </div>
    );
  }

  const displayName = (rank.student_name || studentName).trim() || "學生";
  const eligible = rank.is_eligible === true;
  const total = rank.total_eligible_in_grade ?? 0;
  const rnk = rank.rank_in_grade;
  const avg = rank.last_10_avg_correct_pct;
  const calcAt = rank.calculated_at
    ? new Date(rank.calculated_at)
    : null;
  const updatedStr = calcAt
    ? `${calcAt.getFullYear()}/${calcAt.getMonth() + 1}/${calcAt.getDate()} ${String(calcAt.getHours()).padStart(2, "0")}:${String(calcAt.getMinutes()).padStart(2, "0")}`
    : null;

  if (!eligible) {
    return (
      <div className="mb-4 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
        <p className="text-[11px] text-gray-500 mb-2 leading-snug">
          「同級排名」按<strong>{subjectUiLabel}</strong>科目計算（與下方練習列表、趨勢圖同一科目）。
        </p>
        <p className="text-sm text-gray-800">
          {displayName} 完成累積 100 題練習後，即可與同級同學比較表現。
        </p>
        {notReady}
        <p className="mt-2 text-[11px] text-gray-400 leading-snug">
          僅計算<strong>{subjectUiLabel}</strong>科目已累積完成至少 100 題的學生；排名以該科目「最近 10 次練習」的平均正確率比較，每日凌晨更新。{updatedStr ? ` 資料更新：${updatedStr}。` : ""}
        </p>
      </div>
    );
  }

  if (total === 0 || rnk == null) {
    return (
      <div className="mb-4 rounded-2xl border border-amber-100 bg-amber-50/50 px-4 py-3">
        <p className="text-[11px] text-gray-500 mb-2 leading-snug">
          「同級排名」按<strong>{subjectUiLabel}</strong>科目計算（與下方練習列表、趨勢圖同一科目）。
        </p>
        <p className="text-sm text-amber-800/90">同級暫時沒有足夠學生可顯示排名。</p>
        {notReady}
        <p className="mt-2 text-[11px] text-gray-400 leading-snug">
          僅計算<strong>{subjectUiLabel}</strong>科目已累積完成至少 100 題的學生；排名以該科目「最近 10 次練習」的平均正確率比較，每日凌晨更新。
        </p>
      </div>
    );
  }

  const posPct =
    total <= 1
      ? 50
      : Math.min(100, Math.max(0, ((total - rnk) / (total - 1)) * 100));

  return (
    <div className="mb-4 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
      <p className="text-[11px] text-gray-500 mb-2 leading-snug">
        「同級排名」按<strong>{subjectUiLabel}</strong>科目計算（與下方練習列表、趨勢圖同一科目）。
      </p>
      <p className="text-sm text-gray-800 font-medium">
        {displayName} 在同級活躍用戶中排第 {rnk} 名（共 {total} 人）
      </p>
      <p className="mt-1 text-xs text-gray-500">
        最近 10 次練習平均正確率
        {avg != null
          ? `：${(Math.round(Number(avg) * 10) / 10).toFixed(1)}%`
          : "：—"}
        {updatedStr ? ` · 資料更新：${updatedStr}` : ""}
      </p>
      <div className="mt-3 relative h-9 select-none" role="img" aria-label="同級表現位置（紅至綠）">
        <div className="absolute inset-0 flex rounded-lg overflow-hidden">
          <div className="flex-1 bg-gradient-to-b from-rose-400 to-rose-500" />
          <div className="flex-1 bg-gradient-to-b from-amber-300 to-amber-400" />
          <div className="flex-1 bg-gradient-to-b from-emerald-400 to-emerald-500" />
        </div>
        <div
          className="absolute -top-1 w-0 h-0 border-l-[7px] border-r-[7px] border-b-[9px] border-l-transparent border-r-transparent border-b-gray-800 -translate-x-1/2"
          style={{ left: `${posPct}%` }}
        />
      </div>
      <p className="mt-2 text-[11px] text-gray-400 leading-snug">
        僅納入該科目累積完成至少 100 題的同級學生；以該科目「最近 10 次練習」各次正確率之平均排序，表現愈高排名愈前。箭頭表示相對位置（紅：待加強，綠：表現佳）。每日凌晨批次更新，非即時。
      </p>
    </div>
  );
}

function ParentDashboard({
  studentName,
  gradeRank,
  sessions,
  year,
  month,
  subject,
  chartData,
  onMonthChange,
  onSubjectChange,
  onViewDetail,
  tierStatus,
  onUpgrade,
  onBack,
}: {
  studentName: string;
  gradeRank: ParentGradeRankPayload | null;
  sessions: SessionSummary[];
  year: number;
  month: number;
  subject: string;
  chartData: ChartDataPayload | null;
  onMonthChange: (y: number, m: number) => void;
  onSubjectChange: (s: string) => void;
  onViewDetail: (s: SessionSummary) => void;
  tierStatus: ParentTierStatus;
  onUpgrade: () => void;
  onBack: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [chartsExpanded, setChartsExpanded] = useState(false);
  const subjects = STUDENT_SUBJECT_OPTIONS.map(({ key, label }) => ({ key, label }));
  const monthLabel = `${year} 年 ${month} 月`;

  const prevMonth = () => {
    const m = month === 1 ? 12 : month - 1;
    const y = month === 1 ? year - 1 : year;
    onMonthChange(y, m);
    setSelectedId(null);
  };
  const nextMonth = () => {
    const m = month === 12 ? 1 : month + 1;
    const y = month === 12 ? year + 1 : year;
    onMonthChange(y, m);
    setSelectedId(null);
  };

  const totalQuestions = sessions.reduce((s, x) => s + x.questions_attempted, 0);
  const totalCorrect = sessions.reduce((s, x) => s + x.score, 0);
  const avgPct = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm" onContextMenu={preventContextMenu}>
      <div className="bg-white/80 backdrop-blur border-b border-gray-200 px-4 py-3">
        <span className="text-sm font-medium text-gray-700">{studentName} 的練習報告</span>
      </div>
      <div className="max-w-4xl mx-auto px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-wrap gap-2 mb-4">
          {subjects.map((s) => (
            <button
              key={s.key}
              onClick={() => { onSubjectChange(s.key); setSelectedId(null); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                subject === s.key
                  ? "bg-indigo-600 text-white shadow-md"
                  : "bg-white text-gray-600 border border-gray-200 hover:border-indigo-300"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {tierStatus.is_paid ? (
          <ParentGradeRankPanel
            studentName={studentName}
            rank={gradeRank}
            subjectUiLabel={subjectDisplayLabel(subject)}
          />
        ) : (
          <div className="mb-4 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
            <p className="text-sm text-gray-700">升級月費會員 ($99)，解鎖全港同級排名！助您精準掌握子女中英數實力水平。附設無限題庫，隨時按弱項強化，讓孩子在同儕中脫穎而出！</p>
            <img
              src={getRankSampleImageUrl()}
              alt="排名範例"
              className="mt-3 w-full rounded-xl border border-gray-200"
            />
            <button
              onClick={onUpgrade}
              className="mt-3 w-full rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              解鎖無限題庫，取得排名資訊
            </button>
          </div>
        )}

        <div className="flex items-center justify-between mb-4">
          <button onClick={prevMonth} className="p-2 rounded-lg hover:bg-white transition-colors text-gray-600 hover:text-indigo-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          </button>
          <span className="text-base font-semibold text-gray-800">{monthLabel}</span>
          <button onClick={nextMonth} className="p-2 rounded-lg hover:bg-white transition-colors text-gray-600 hover:text-indigo-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>

        {sessions.length > 0 && (
          <div className="bg-white rounded-2xl shadow-md border border-gray-100 p-4 mb-4 flex justify-around text-center">
            <div>
              <p className="text-2xl font-bold text-indigo-600">{sessions.length}</p>
              <p className="text-xs text-gray-500">練習次數</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-emerald-600">{avgPct}%</p>
              <p className="text-xs text-gray-500">平均正確率</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-700">{totalQuestions}</p>
              <p className="text-xs text-gray-500">總題數</p>
            </div>
          </div>
        )}

        {chartData && chartData.sessions.length > 0 && (
          <OverallChart chartData={chartData} />
        )}

        {sessions.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-gray-400 text-base">本月暫無練習記錄</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              {sessions.map((s) => {
                const pct = s.questions_attempted > 0 ? Math.round((s.score / s.questions_attempted) * 100) : 0;
                const isSelected = selectedId === s.id;
                let borderColor = "border-gray-100";
                let scoreColor = "text-red-600";
                if (pct >= 80) { scoreColor = "text-emerald-600"; borderColor = isSelected ? "border-emerald-400" : "border-gray-100"; }
                else if (pct >= 60) { scoreColor = "text-amber-600"; borderColor = isSelected ? "border-amber-400" : "border-gray-100"; }
                else { borderColor = isSelected ? "border-red-400" : "border-gray-100"; }

                const d = new Date(s.created_at);
                const dateStr = `${d.getMonth() + 1}/${d.getDate()}`;
                const timeStr = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedId(isSelected ? null : s.id)}
                    className={`bg-white rounded-xl shadow-sm border-2 p-3 text-center transition-all duration-200 hover:shadow-md ${
                      isSelected ? borderColor + " shadow-md" : "border-gray-100"
                    }`}
                  >
                    <p className="text-xs text-gray-400">{dateStr} {timeStr}</p>
                    <p className={`text-xl font-bold mt-1 ${scoreColor}`}>{s.score}/{s.questions_attempted}</p>
                    <p className="text-xs text-gray-500">{pct}%</p>
                  </button>
                );
              })}
            </div>

            {selectedId && (
              <div className="mt-4 text-center">
                <button
                  onClick={() => {
                    const s = sessions.find((x) => x.id === selectedId);
                    if (s) onViewDetail(s);
                  }}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 transition-all duration-200 shadow-md hover:shadow-lg active:scale-[0.98]"
                >
                  查看詳情
                </button>
              </div>
            )}
          </>
        )}

        {tierStatus.is_paid && chartData && chartData.type_sessions.length > 0 && (
          <div className="mt-6">
            <button
              onClick={() => setChartsExpanded(!chartsExpanded)}
              className="w-full flex items-center justify-between bg-white rounded-2xl shadow-sm border border-gray-100 px-4 py-3 hover:shadow-md transition-all"
            >
              <span className="text-sm font-semibold text-gray-700">各題型正確率趨勢</span>
              <svg className={`w-5 h-5 text-gray-400 transition-transform duration-200 ${chartsExpanded ? "rotate-180" : ""}`}
                fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {chartsExpanded && (
              <TypeCharts chartData={chartData} />
            )}
          </div>
        )}
        {!tierStatus.is_paid && (
          <div className="mt-6 rounded-2xl border border-indigo-100 bg-white p-4">
            <p className="text-sm text-gray-700">成為月費會員(每月$99)，即可獲得學生於各題型的正確率資訊。</p>
            <button
              onClick={onUpgrade}
              className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              取得資訊
            </button>
          </div>
        )}

        <button
          onClick={onBack}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-8 py-3.5 font-semibold text-sky-700 transition-all duration-200 hover:bg-sky-50"
        >
          返回
        </button>

        <ContactFooter />
      </div>
    </div>
  );
}

function ParentSessionDetail({
  session,
  answers,
  studentName,
  onBack,
  onLogout,
}: {
  session: SessionSummary;
  answers: SessionDetailAnswer[];
  studentName: string;
  onBack: () => void;
  onLogout: () => void;
}) {
  const score = answers.filter((a) => a.is_correct).length;
  const total = answers.length;
  const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
  const incorrect = total - score;

  const d = new Date(session.created_at);
  const dateStr = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const mins = Math.floor(session.time_spent_seconds / 60);
  const secs = session.time_spent_seconds % 60;
  const timeStr = mins > 0 ? `${mins} 分 ${secs} 秒` : `${secs} 秒`;

  let scoreColor = "text-red-600";
  let scoreBg = "bg-red-50 border-red-200";
  if (percentage >= 80) { scoreColor = "text-emerald-600"; scoreBg = "bg-emerald-50 border-emerald-200"; }
  else if (percentage >= 60) { scoreColor = "text-amber-600"; scoreBg = "bg-amber-50 border-amber-200"; }

  const wrongAnswers = answers
    .map((a, i) => ({ answer: a, index: i }))
    .filter(({ answer }) => !answer.is_correct);

  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm" onContextMenu={preventContextMenu}>
      <Header studentName={`${studentName} 的練習報告`} onLogout={onLogout} />
      <div className="max-w-4xl mx-auto px-4 py-6 sm:px-6 lg:px-8">
        <button
          onClick={onBack}
          className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-indigo-600 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          返回列表
        </button>

        <div className={`text-center p-5 rounded-2xl border-2 ${scoreBg} mb-6`}>
          <p className="text-sm text-gray-500">{dateStr} · {subjectDisplayLabel(session.subject)} · 用時 {timeStr}</p>
          <p className={`mt-2 text-4xl font-extrabold ${scoreColor}`}>{score} / {total}</p>
          <p className="mt-1 text-base text-gray-600">{percentage}% 正確 · 答對 {score} 題 · 答錯 {incorrect} 題</p>
        </div>

        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden mb-6">
          <table className="w-full">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase w-12">#</th>
                <th className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase">答案</th>
                <th className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase">結果</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {answers.map((a, i) => {
                const sa = a.question.opt_a == null && a.question.opt_b == null && a.question.opt_c == null && a.question.opt_d == null;
                return (
                  <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-gray-50/50"}>
                    <td className="px-3 py-3 text-center text-sm font-medium text-gray-500">{i + 1}</td>
                    <td className="px-3 py-3 text-center">
                      {sa ? (
                        <span className="inline-block px-2 py-0.5 rounded-lg bg-gray-100 text-sm font-medium text-gray-700 max-w-[120px] truncate">{a.student_answer}</span>
                      ) : (
                        <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-gray-100 text-sm font-bold text-gray-700">{a.student_answer}</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {a.is_correct ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-xs font-medium">✓ 正確</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-100 text-red-700 text-xs font-medium">✗ 錯誤</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {wrongAnswers.length > 0 && (
          <div>
            <h2 className="text-lg font-bold text-gray-800 mb-3">錯題解析</h2>
            <div className="space-y-4">
              {wrongAnswers.map(({ answer, index }) => (
                <div key={index} className="bg-white rounded-2xl shadow-md border border-red-100 overflow-hidden">
                  <div className="bg-red-50 px-4 py-3 border-b border-red-100">
                    <p className="text-sm font-semibold text-gray-800">
                      <span className="text-red-500 mr-1">第 {index + 1} 題</span>
                      <span className="text-gray-400 mx-1">|</span>
                      <span className="text-xs text-gray-500">答案：{answer.student_answer}</span>
                      <span className="text-gray-400 mx-1">|</span>
                      <span className="text-xs text-emerald-600">正確：{answer.question.correct_answer}</span>
                    </p>
                  </div>
                  <div className="px-4 py-3 space-y-2">
                    <QuestionContentParagraphs
                      content={answer.question.content}
                      className="text-sm text-gray-700"
                      paragraphGapClass="mt-3"
                    />
                    {hasImage(answer.question) && (
                      <QuestionImage
                        src={getImagePublicUrl(answer.question)!}
                      />
                    )}
                    {answer.question.explanation ? (
                      <QuestionContentParagraphs
                        content={answer.question.explanation}
                        className="text-sm text-gray-500 bg-gray-50 rounded-lg p-3"
                        paragraphGapClass="mt-2"
                      />
                    ) : (
                      <p className="text-sm text-gray-400 italic">沒有解釋</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 text-center">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-8 py-3.5 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 transition-all duration-200 shadow-md"
          >
            返回列表
          </button>
        </div>

        <ContactFooter />
      </div>
    </div>
  );
}

function Spinner({ size = "sm" }: { size?: "sm" | "lg" }) {
  const sizeClass = size === "lg" ? "w-8 h-8" : "w-5 h-5";
  return (
    <svg
      className={`${sizeClass} animate-spin text-indigo-600`}
      fill="none"
      viewBox="0 0 24 24"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );
}

function PaymentScreen({
  mobileNumber,
  tierStatus,
  onBack,
  onPaid,
}: {
  mobileNumber: string;
  tierStatus: ParentTierStatus;
  onBack: () => void;
  onPaid: () => void;
}) {
  const [discountCode, setDiscountCode] = useState("");
  const [discount, setDiscount] = useState<DiscountValidationResult | null>(null);
  const [validatingCode, setValidatingCode] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [termsText, setTermsText] = useState("");
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [sdkReady, setSdkReady] = useState(() => hasAirwallexSdk());
  const [walletProcessing, setWalletProcessing] = useState<
    ParentHkWalletCheckoutMethod | null
  >(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hasAirwallexSdk()) {
      setSdkReady(true);
      return;
    }
    const intervalId = window.setInterval(() => {
      if (hasAirwallexSdk()) {
        setSdkReady(true);
        window.clearInterval(intervalId);
      }
    }, 500);
    const timeoutId = window.setTimeout(() => {
      window.clearInterval(intervalId);
    }, 15000);
    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
    };
  }, []);

  const hkWalletOneoffEnabled = tierStatus.hk_wallet_oneoff_enabled === true;

  const originalPrice = MONTHLY_PAID_PRICE_HKD;
  const discountPercent = discount?.valid ? discount.discount_percent : 0;
  const finalAmount = Math.max(originalPrice * (1 - discountPercent / 100), 0);

  const validateDiscount = useCallback(async () => {
    const code = discountCode.trim().toUpperCase();
    if (!code) {
      setDiscount(null);
      return;
    }
    setValidatingCode(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc("validate_discount_code", {
        p_code: code,
      });
      if (rpcErr) throw rpcErr;
      setDiscount((data as DiscountValidationResult) ?? null);
    } catch {
      setDiscount({
        valid: false,
        code,
        discount_percent: 0,
        salesperson: null,
      });
    } finally {
      setValidatingCode(false);
    }
  }, [discountCode]);

  const openTerms = useCallback(async () => {
    setShowTerms(true);
    if (termsText || loadingTerms) return;
    setLoadingTerms(true);
    try {
      const resp = await fetch(
        getPaymentTermsUrl(),
        { cache: "no-store" }
      );
      const text = await resp.text();
      setTermsText(text);
    } catch {
      setTermsText("未能載入付款條款，請稍後再試。");
    } finally {
      setLoadingTerms(false);
    }
  }, [termsText, loadingTerms]);

  const startHostedCheckout = useCallback(
    async (paymentMethodSelection: string) => {
      const res = await fetch("/api/payment/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile_number: mobileNumber.trim(),
          discount_code: discount?.valid ? discount.code : null,
          payment_method: paymentMethodSelection,
        }),
      });
      const payload = (await res.json()) as {
        checkout_url?: string;
        intent_id?: string;
        client_secret?: string;
        currency?: string;
        country_code?: string;
        final_amount_hkd?: number;
        mode?: string;
        customer_id?: string;
        airwallex_customer_id?: string;
        payment_consent?: {
          next_triggered_by?: string;
          merchant_trigger_reason?: string;
          terms_of_use?: MitRecurringTermsOfUse;
        };
        recurring_terms_of_use?: MitRecurringTermsOfUse;
        airwallex_env?: "demo" | "prod";
        airwallex_locale?: string;
        airwallex_available_methods?: string[];
        applepay_available?: boolean | null;
        payment_method?: string;
        methods?: string[];
        applepay_setup_warning?: string | null;
        message?: string;
        paid?: boolean;
        error?: string;
        expects_recurring_mit?: boolean;
        hpp_oneoff?: boolean;
      };
      if (!res.ok) throw new Error(payload.error || "未能建立付款訂單");
      if (payload.paid) {
        setMsg(payload.message || "付款成功，已升級月費用戶。");
        await onPaid();
        return;
      }
      let resolvedIntentId = payload.intent_id || null;
      let resolvedClientSecret = payload.client_secret || null;
      let resolvedCurrency = payload.currency || "HKD";
      let resolvedCountryCode = payload.country_code || "HK";
      const resolvedAirwallexEnv = payload.airwallex_env || getAirwallexEnv();
      let resolvedPaymentMethod = payload.payment_method || "all";
      if ((!resolvedIntentId || !resolvedClientSecret) && payload.checkout_url) {
        try {
          const parsed = new URL(payload.checkout_url, window.location.origin);
          resolvedIntentId = resolvedIntentId || parsed.searchParams.get("intent_id");
          resolvedClientSecret = resolvedClientSecret || parsed.searchParams.get("client_secret");
          resolvedCurrency = parsed.searchParams.get("currency") || resolvedCurrency;
          resolvedCountryCode = parsed.searchParams.get("country_code") || resolvedCountryCode;
          resolvedPaymentMethod =
            parsed.searchParams.get("payment_method") || resolvedPaymentMethod;
        } catch {
          // Ignore legacy URL parsing errors and fallback to redirect below.
        }
      }
      if (resolvedIntentId && resolvedClientSecret) {
        const sdkReadyNow = await waitForAirwallexSdkReady();
        if (!sdkReadyNow) {
          throw new Error("付款 SDK 尚未準備好，請稍候再試。");
        }
        const appBaseUrl =
          (process.env.NEXT_PUBLIC_APP_BASE_URL || "").trim().replace(/\/$/, "") ||
          window.location.origin;
        const resolvedLocale =
          (payload.airwallex_locale || "").trim() || "zh-HK";
        const resolvedFinalAmount =
          typeof payload.final_amount_hkd === "number" && Number.isFinite(payload.final_amount_hkd)
            ? Math.max(payload.final_amount_hkd, 0)
            : Math.max(finalAmount, 0);
        const methods =
          payload.methods && payload.methods.length > 0
            ? payload.methods
            : (() => {
                switch (resolvedPaymentMethod || "all") {
                  case "cards":
                    return ["card"];
                  case "apple_pay":
                    return ["applepay"];
                  case "google_pay":
                    return ["googlepay"];
                  default:
                    return ["card", "applepay", "googlepay"];
                }
              })();
        if (payload.applepay_setup_warning && methods.includes("applepay")) {
          console.warn("[Airwallex Apple Pay setup warning]", payload.applepay_setup_warning);
        }
        if (methods.includes("applepay")) {
          const availableMethods = Array.isArray(payload.airwallex_available_methods)
            ? payload.airwallex_available_methods
            : [];
          if (payload.applepay_available === false) {
            console.warn(
              "[Airwallex Apple Pay diagnostics] applepay is not active for HKD/HK one-off checkout. Available methods:",
              availableMethods
            );
          }
          // Browser/OS only affects which wallet buttons Airwallex shows.
          // MIT consent fields are always passed below for every browser.
        }
        const isOneoffCheckout =
          payload.mode === "oneoff" ||
          payload.hpp_oneoff === true ||
          payload.expects_recurring_mit === false;
        const successUrl = `${appBaseUrl}/payment-callback?result=success&mobile=${encodeURIComponent(
          mobileNumber.trim()
        )}&intent_id=${encodeURIComponent(resolvedIntentId)}`;
        const cancelUrl = `${appBaseUrl}/payment-callback?result=cancel&mobile=${encodeURIComponent(
          mobileNumber.trim()
        )}&intent_id=${encodeURIComponent(resolvedIntentId)}`;
        const payments = await resolveAirwallexPaymentsApi(resolvedAirwallexEnv);
        if (isOneoffCheckout) {
          payments.redirectToCheckout(
            buildOneoffHppRedirectProps({
              intentId: resolvedIntentId,
              clientSecret: resolvedClientSecret,
              currency: resolvedCurrency,
              countryCode: resolvedCountryCode,
              locale: resolvedLocale,
              methods,
              successUrl,
              cancelUrl,
            })
          );
          return;
        }
        const applePayRequestOptions = methods.includes("applepay")
          ? buildApplePaySubscribeRequestOptions({
              countryCode: resolvedCountryCode,
              amount: resolvedFinalAmount,
            })
          : undefined;
        const resolvedCustomerId =
          (payload.customer_id || "").trim() ||
          (payload.airwallex_customer_id || "").trim();
        if (!resolvedCustomerId) {
          throw new Error("付款設定不完整：缺少 customer_id，無法建立下月自動續費授權。");
        }
        const termsOfUse =
          payload.payment_consent?.terms_of_use ||
          payload.recurring_terms_of_use ||
          null;
        // Critical: HPP must receive mode/customer_id/payment_consent or Apple Pay
        // can succeed without a VERIFIED merchant-scheduled consent (#135/#136 gap).
        payments.redirectToCheckout(
          buildMitHppRedirectProps({
            intentId: resolvedIntentId,
            clientSecret: resolvedClientSecret,
            currency: resolvedCurrency,
            countryCode: resolvedCountryCode,
            locale: resolvedLocale,
            customerId: resolvedCustomerId,
            methods,
            termsOfUse,
            applePayRequestOptions,
            successUrl,
            cancelUrl,
          })
        );
        return;
      }
      if (payload.checkout_url) {
        let isLegacyInternalBridge = false;
        try {
          const parsed = new URL(payload.checkout_url, window.location.origin);
          isLegacyInternalBridge = parsed.pathname === "/payment-airwallex";
        } catch {
          isLegacyInternalBridge = false;
        }
        if (isLegacyInternalBridge) {
          setMsg("系統正在同步付款資料，請再按一次「確認並前往 Airwallex 付款」。");
          return;
        }
        window.location.href = payload.checkout_url;
        return;
      }
      setMsg(payload.message || "已建立付款訂單，請稍後再試。");
    },
    [discount, finalAmount, mobileNumber, onPaid]
  );

  const handleConfirm = useCallback(async () => {
    if (!agreed) {
      setMsg("請先同意付款條款。");
      return;
    }
    setProcessing(true);
    setMsg(null);
    try {
      await startHostedCheckout("all");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "付款流程發生錯誤");
    } finally {
      setProcessing(false);
    }
  }, [agreed, startHostedCheckout]);

  const handleWalletCheckout = useCallback(
    async (walletMethod: ParentHkWalletCheckoutMethod) => {
      if (!agreed) {
        setMsg("請先同意付款條款。");
        return;
      }
      setWalletProcessing(walletMethod);
      setMsg(null);
      try {
        await startHostedCheckout(walletMethod);
      } catch (err) {
        setMsg(err instanceof Error ? err.message : "付款流程發生錯誤");
      } finally {
        setWalletProcessing(null);
      }
    },
    [agreed, startHostedCheckout]
  );

  const canPay = agreed && !processing && !walletProcessing && !validatingCode;
  return (
    <div className="min-h-screen bg-white/60 backdrop-blur-sm py-8 px-4" onContextMenu={preventContextMenu}>
      <Script
        src={AIRWALLEX_SDK_SRC}
        strategy="afterInteractive"
        onLoad={() => setSdkReady(hasAirwallexSdk())}
        onReady={() => setSdkReady(hasAirwallexSdk())}
        onError={() => setSdkReady(false)}
      />
      <div className="mx-auto max-w-lg space-y-4">
        <div className="flex items-center justify-between">
          <button onClick={onBack} className="text-sm text-gray-500 hover:text-indigo-600">返回</button>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
            tierStatus.is_paid ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-700"
          }`}>
            {tierStatus.is_paid ? "月費用戶" : "免費用戶"}
          </span>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h1 className="text-xl font-bold text-gray-900">月費會員付款</h1>
          <p className="mt-1 text-sm text-gray-500">電話號碼：{mobileNumber}</p>

          <div className="mt-4 rounded-xl border border-gray-200 p-4">
            <p className="text-sm font-semibold text-gray-800">月費會員（每月）</p>
            <p className="mt-1 text-2xl font-bold text-indigo-700">HKD $99</p>
          </div>

          <div className="mt-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">折扣碼</label>
            <div className="flex gap-2">
              <input
                value={discountCode}
                onChange={(e) => setDiscountCode(e.target.value.toUpperCase().replace(/[^A-Za-z0-9]/g, "").slice(0, 6))}
                placeholder="輸入6位折扣碼"
                className="flex-1 rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={validateDiscount}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                套用
              </button>
            </div>
            {validatingCode && <p className="mt-1 text-xs text-gray-500">驗證中...</p>}
            {discount && (
              <p className={`mt-1 text-xs ${discount.valid ? "text-emerald-600" : "text-red-500"}`}>
                {discount.valid
                  ? `折扣碼有效：${discount.discount_percent}%（負責銷售：${discount.salesperson || "—"}）`
                  : "折扣碼無效"}
              </p>
            )}
          </div>

          <div className="mt-4 rounded-xl bg-gray-50 p-3 text-sm text-gray-700">
            <p>原價：HKD $99</p>
            <p>折扣：{discountPercent}%</p>
            <p className="mt-1 font-semibold text-gray-900">應付：HKD ${finalAmount.toFixed(2)}</p>
          </div>

          <p className="mt-4 text-xs text-gray-500">
            付款方式將於 Airwallex 付款頁面中選擇。
          </p>

          {hkWalletOneoffEnabled && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
              <p className="text-sm font-semibold text-gray-800">支付寶香港／微信支付（單次付款）</p>
              <p className="text-xs text-amber-900 leading-relaxed">
                {PARENT_HK_WALLET_ONEOFF_REMARK}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void handleWalletCheckout("alipay_hk")}
                  disabled={!canPay}
                  className={`rounded-xl px-4 py-3 text-sm font-semibold ${
                    canPay
                      ? "bg-sky-600 text-white hover:bg-sky-700"
                      : "bg-gray-200 text-gray-400"
                  }`}
                >
                  {walletProcessing === "alipay_hk" ? "處理中..." : "支付寶香港付款"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleWalletCheckout("wechat_pay")}
                  disabled={!canPay}
                  className={`rounded-xl px-4 py-3 text-sm font-semibold ${
                    canPay
                      ? "bg-emerald-600 text-white hover:bg-emerald-700"
                      : "bg-gray-200 text-gray-400"
                  }`}
                >
                  {walletProcessing === "wechat_pay" ? "處理中..." : "微信支付付款"}
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 rounded-xl border border-gray-200 p-3">
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                本人確認已閱讀並同意本平台的
                <button
                  type="button"
                  onClick={openTerms}
                  className="ml-1 text-indigo-600 underline hover:text-indigo-700"
                >
                  付款條款及細則
                </button>
              </span>
            </label>
          </div>

          {msg && <p className="mt-3 text-sm text-gray-700">{msg}</p>}
          {!sdkReady && (
            <p className="mt-2 text-xs text-amber-600">
              付款元件載入中，如按鈕後未有反應請稍候 1-2 秒再試。
            </p>
          )}

          <button
            type="button"
            onClick={handleConfirm}
            disabled={!canPay}
            className={`mt-4 w-full rounded-xl px-4 py-3 text-sm font-semibold ${
              canPay ? "bg-indigo-600 text-white hover:bg-indigo-700" : "bg-gray-200 text-gray-400"
            }`}
          >
            {processing ? "處理中..." : "確認並前往 Airwallex 付款"}
          </button>
        </div>
      </div>

      {showTerms && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-gray-800">付款條款及細則</h2>
              <button onClick={() => setShowTerms(false)} className="text-sm text-gray-500 hover:text-gray-700">關閉</button>
            </div>
            <div className="max-h-[70vh] overflow-auto px-4 py-3">
              {loadingTerms ? (
                <p className="text-sm text-gray-500">載入中...</p>
              ) : (
                <pre className="whitespace-pre-wrap text-sm text-gray-700">{termsText}</pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

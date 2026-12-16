import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function readSource(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), "utf8");
}

describe("anti-missing regression guards", () => {
  it("keeps results page summary bubble without banana banner and explanation blocks", () => {
    const pageSource = readSource("src/app/page.tsx");
    const resultsViewMatch = pageSource.match(
      /function ResultsView\([\s\S]*?\n\}\n\nfunction QuestionImage/
    );
    expect(resultsViewMatch).toBeTruthy();
    const resultsViewSource = resultsViewMatch![0];
    expect(resultsViewSource).toContain("{summaryText}");
    expect(resultsViewSource).not.toContain("小香蕉的練習小結");
    expect(resultsViewSource).toContain("錯題解析");
    expect(resultsViewSource).toContain("你的答案（值）");
    expect(resultsViewSource).toContain("正確答案（值）");
    expect(resultsViewSource).toContain("fetch(\"/api/send-question-report\"");
    expect(pageSource).toContain("再做一次");
    expect(pageSource).toContain("回到主畫面");
    expect(pageSource).toContain("px-8 py-3.5");
    expect(pageSource).toContain("bg-sky-500 text-white font-semibold rounded-xl");
    expect(pageSource).toContain("bg-white text-sky-700 font-semibold rounded-xl border border-sky-200");
    expect(pageSource).toContain("bg-sky-50 text-sky-700 font-semibold rounded-xl border border-sky-200");
    expect(pageSource).toContain("const handleBackToHome = () => {");
    expect(pageSource).toContain("setScreen(\"login_role\")");
    expect(pageSource).toContain("登出");
    expect(pageSource).toContain("ResultRecentTrendChart");
    expect(pageSource).toContain("resultStreakEncouragement");
  });

  it("keeps question-report notification API route", () => {
    const reportApiSource = readSource("src/app/api/send-question-report/route.ts");
    expect(reportApiSource).toContain("題目反映通知");
    expect(reportApiSource).toContain("QUESTION_REPORT_NOTIFY_EMAIL");
    expect(reportApiSource).toContain("GearUp Quiz <noreply@updates.hkedutech.com>");
    expect(reportApiSource).toContain(
      'QUESTION_REPORT_NOTIFY_POLICY_VERSION = "question-report-cs-only-v1"'
    );
    expect(reportApiSource).toContain("[anti-missing][quiz][question-report]");
    expect(reportApiSource).toContain("includes_parent_lookup: false");
    expect(reportApiSource).toContain('notify_policy: "cs-only"');
    expect(reportApiSource).not.toContain("parents(email");
    expect(reportApiSource).not.toContain("parentEmail");
  });

  it("keeps student registration CTA placement and tutor referral field", () => {
    const pageSource = readSource("src/app/page.tsx");
    expect(pageSource).toContain(
      "mb-4 w-full p-4 rounded-xl border-2 border-indigo-200 bg-indigo-50 text-base font-semibold text-indigo-700"
    );
    expect(pageSource).toContain("負責教師編號（選填）");
    expect(pageSource).toContain("referralCode");
    expect(pageSource).toContain("fetch(\"/api/auth/register\"");

    const registerApiSource = readSource("src/app/api/auth/register/route.ts");
    expect(registerApiSource).toContain("tutor_referral_usages");
    expect(registerApiSource).toContain("REFERRAL_CODE_RE");
  });

  it("keeps paid-user payment history entry and API", () => {
    const pageSource = readSource("src/app/page.tsx");
    expect(pageSource).toContain("\"payment_history\"");
    expect(pageSource).toContain("onPaymentHistory");
    expect(pageSource).toContain("消費紀錄");
    expect(pageSource).toContain("查看付款日期、金額及付款方式");
    expect(pageSource).toContain("fetch(\"/api/payment/history\"");

    const paymentHistoryApiSource = readSource("src/app/api/payment/history/route.ts");
    expect(paymentHistoryApiSource).toContain("get_parent_tier_status");
    expect(paymentHistoryApiSource).toContain("parent_payment_orders");
    expect(paymentHistoryApiSource).toContain("目前僅限月費用戶查看消費紀錄");
  });

  it("keeps login enquiry email as cs@gearupquiz.com", () => {
    const pageSource = readSource("src/app/page.tsx");
    expect(pageSource).toContain("有問題或意見？歡迎電郵至");
    expect(pageSource).toContain('href="mailto:cs@gearupquiz.com"');
    expect(pageSource).toContain("cs@gearupquiz.com");
  });

  it("keeps home countdown timer CTA above login enquiry block", () => {
    const pageSource = readSource("src/app/page.tsx");
    const timerIdx = pageSource.indexOf('href="/countdown"');
    const enquiryIdx = pageSource.indexOf("有問題或意見？歡迎電郵至");
    expect(timerIdx).toBeGreaterThan(-1);
    expect(pageSource).toContain("學習計時器");
    expect(timerIdx).toBeLessThan(enquiryIdx);
  });

  it("keeps home about-us block after parent visibility guide and above fixed footer", () => {
    const pageSource = readSource("src/app/page.tsx");
    const aboutIdx = pageSource.indexOf('id="about-us-heading"');
    const parentGuideIdx = pageSource.indexOf('id="parent-visibility-guide-heading"');
    const footerIdx = pageSource.indexOf("© 2026 GearUp EduTech Limited");
    expect(aboutIdx).toBeGreaterThan(-1);
    expect(parentGuideIdx).toBeGreaterThan(-1);
    expect(footerIdx).toBeGreaterThan(-1);
    expect(aboutIdx).toBeGreaterThan(parentGuideIdx);
    expect(aboutIdx).toBeLessThan(footerIdx);
    expect(pageSource).toContain("關於我們");
    expect(pageSource).toContain(
      "由一班香港人創立，專注教育科技，務求令專業學習更易入手、更可負擔"
    );
    expect(pageSource).toContain("如有問題或查詢，請電郵");
    const aboutSection = pageSource.slice(aboutIdx, aboutIdx + 1200);
    expect(aboutSection).toContain('href="mailto:cs@gearupquiz.com"');
  });

  it("shows paid upsell on subject select when free quota is exhausted", () => {
    const pageSource = readSource("src/app/page.tsx");
    expect(pageSource).toContain("function SubjectSelectScreen(");
    expect(pageSource).toContain("showPaidUpsell");
    expect(pageSource).toContain("免費練習題目額度已用完|升級成為月費用戶");
    expect(pageSource).toContain("解鎖無限題庫，取得排名資訊");
    expect(pageSource).toContain("getRankSampleImageUrl()");
  });

  it("keeps 普通話練習 entry above quiz subjects and guoyu compose chrome", () => {
    const pageSource = readSource("src/app/page.tsx");
    const guoyuIdx = pageSource.indexOf("普通話練習");
    const subjectsIdx = pageSource.indexOf("STUDENT_SUBJECT_OPTIONS.map");
    expect(guoyuIdx).toBeGreaterThan(-1);
    expect(subjectsIdx).toBeGreaterThan(guoyuIdx);
    expect(pageSource).toContain("onGuoyu");
    expect(pageSource).toContain('window.location.assign("/guoyu")');

    const composeSource = readSource("src/components/guoyu/GuoyuComposeScreen.tsx");
    expect(composeSource).toContain("練習普通話拼音");
    expect(composeSource).toContain("生成練習");
    expect(composeSource).toContain("GuoyuOcrQuotaCircles");
    expect(readSource("src/lib/guoyu/quota-copy.ts")).toContain("免費 OCR：本月尚餘");

    const sqlSource = readSource("supabase_guoyu_ocr_quota.sql");
    expect(sqlSource).toContain("guoyu_ocr_cap_for_parent");
    expect(sqlSource).toContain("paid_until >= now()");

    const grantSource = readSource("src/lib/server/admin-parent-paid-grant.ts");
    expect(grantSource).toContain("never paid_started_at");
    expect(readSource("src/app/admin/page.tsx")).toContain("付款狀態更新");
    expect(sqlSource).toContain("guoyu_ocr_parent_is_tutor");
    const ttsSql = readSource("supabase_guoyu_tts_quota.sql");
    expect(ttsSql).toContain("HOLD");
    expect(ttsSql).toContain("consume_parent_guoyu_tts_quota");
  });

  it("keeps parent practice email readability and wrong-question details", () => {
    const emailSource = readSource("src/app/api/send-quiz-email/route.ts");
    expect(emailSource).toContain('meta name="x-apple-disable-message-reformatting"');
    expect(emailSource).toContain('meta name="color-scheme" content="light"');
    expect(emailSource).toContain("color-scheme: light only");
    expect(emailSource).toContain("老師給家長的練習小結");
    expect(emailSource).toContain("錯題詳解（錯題逐題詳解）");
    expect(emailSource).toContain("你的答案（值）");
    expect(emailSource).toContain("正確答案（值）");
    expect(emailSource).toContain("class=\"summary-text\"");
    expect(emailSource).toContain("font-size:17px;color:#111827;line-height:1.9");
    expect(emailSource).toContain("Keep up the great work! 繼續加油！ 💪");
  });

  it("keeps practice summary comparison for first / last-one / last-10", () => {
    const summarySource = readSource("src/lib/session-practice-summary.ts");
    expect(summarySource).toContain("buildPracticeComparison");
    expect(summarySource).toContain("第一次完成練習");
    expect(summarySource).toContain("比上次");
    expect(summarySource).toContain("近10次平均");
    expect(summarySource).toContain("進步喇");
    expect(summarySource).toContain("低少少都唔緊要");
    expect(summarySource).toContain("今次正確率有");
    expect(summarySource).toContain("題型既");
    expect(summarySource).toContain("你答咗");
    expect(summarySource).toContain("想一想");
    expect(summarySource).toContain("pickCoachWrongAnswer");
    const pageSource = readSource("src/app/page.tsx");
    expect(pageSource).toContain("priorSessionsFromChart");
    expect(pageSource).toContain("get_student_chart_data");
  });

  it("keeps tutor portal and admin tutor+MIT modules", () => {
    const tutorPageSource = readSource("src/app/tutor/page.tsx");
    expect(tutorPageSource).toContain("GearUp Tutor");
    expect(tutorPageSource).toContain("導師登入");
    expect(tutorPageSource).toContain("首次登入請更新密碼");
    expect(tutorPageSource).toContain("返回主頁");
    expect(tutorPageSource).toContain("導師自行登記");
    expect(tutorPageSource).toContain("新登記導師");
    const tutorLayoutSource = readSource("src/app/tutor/layout.tsx");
    expect(tutorLayoutSource).toContain("tutor-portal-root");
    expect(readSource("src/app/globals.css")).toContain(".tutor-portal-root");
    expect(tutorPageSource).toContain("學生註冊時請填寫此教師編號");
    expect(tutorPageSource).toContain('data-anti-missing="tutor-login-back-to-main"');
    expect(tutorPageSource).toContain("[anti-missing][tutor][login] back-to-main-clicked");
    expect(tutorPageSource).toContain(
      'className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"'
    );
    expect(tutorPageSource).toContain("bg-white/60 backdrop-blur-sm");
    expect(tutorPageSource).toContain("rounded-xl border border-sky-200 bg-sky-100");
    expect(tutorPageSource).toContain("學生姓名");
    expect(tutorPageSource).toContain("同一登記手機如有多位學生，會分列顯示；View 只開啟該學生。");
    expect(tutorPageSource).toContain("row.student_id");

    const tutorDetailSource = readSource("src/app/tutor/student/[hash]/page.tsx");
    expect(tutorDetailSource).toContain("OverallChart");
    expect(tutorDetailSource).toContain("TypeCharts");
    expect(tutorDetailSource).toContain("各題型正確率趨勢");
    expect(tutorDetailSource).toContain("錯題解析");
    expect(tutorDetailSource).toContain("你的答案（含值）");
    expect(tutorDetailSource).toContain("離線練習卷");
    expect(tutorDetailSource).toContain("學生卷");
    expect(tutorDetailSource).toContain("答案卷");
    expect(tutorDetailSource).toContain("練習記錄（學生：");
    expect(tutorDetailSource).toContain("/api/tutor/session-detail?session_id=");
    expect(tutorDetailSource).toContain("&hash=");

    const tutorSessionsApiSource = readSource("src/app/api/tutor/sessions/route.ts");
    expect(tutorSessionsApiSource).toContain("get_student_chart_data");
    expect(tutorSessionsApiSource).toContain("resolveTutorBoundStudentFromHash");
    expect(tutorSessionsApiSource).toContain(".eq(\"student_id\", studentId)");

    const tutorStudentsApiSource = readSource("src/app/api/tutor/students/route.ts");
    expect(tutorStudentsApiSource).toContain("student_name");
    expect(tutorStudentsApiSource).toContain("computeTutorStudentScopeHash");

    const tutorHashSource = readSource("src/lib/server/tutor-student-hash.ts");
    expect(tutorHashSource).toContain("computeTutorStudentHash");
    expect(tutorHashSource).toContain("computeTutorStudentScopeHash");
    expect(tutorHashSource).toContain("getTutorHashSecret");
    expect(tutorHashSource).toContain("TUTOR_SESSION_SECRET");
    expect(tutorHashSource).toContain("tutor-student-v2");

    const adminPageSource = readSource("src/app/admin/page.tsx");
    expect(adminPageSource).toContain("教師編號維護");
    expect(adminPageSource).toContain("初始密碼");
    expect(adminPageSource).toContain("重設導師登入密碼");
    expect(adminPageSource).toContain("今日需發起 MIT");
    expect(adminPageSource).toContain("今日已發起 MIT");
    expect(adminPageSource).toContain("今日 MIT cron 執行");
    expect(adminPageSource).toContain("Consent 已捕捉");
    expect(adminPageSource).toContain("可下月自動續費");
    expect(adminPageSource).toContain("MIT last_error");
    expect(adminPageSource).toContain("consent_captured");
    expect(adminPageSource).toContain("recurring_linkage_ready");
    expect(adminPageSource).toContain("今日練習明細");
    expect(adminPageSource).toContain("今日練習時間");
    expect(adminPageSource).toContain("家長電話");
    expect(adminPageSource).toContain("練習科目");
    expect(adminPageSource).toContain("練習題數");
    expect(adminPageSource).toContain("本月練習題數分佈（按家長）");
    expect(adminPageSource).toContain("const [mtdQuestionsExpanded, setMtdQuestionsExpanded] = useState(true)");
    expect(adminPageSource).toContain("序號");
    expect(adminPageSource).toContain("MTD 練習題數");

    const adminApiSource = readSource("src/app/api/admin/console/route.ts");
    expect(adminApiSource).toContain("last_error: readString(recurringProfile?.last_error)");
    expect(adminApiSource).toContain("payment_recurring_monitor_summary");
    expect(adminApiSource).toContain("getLatestRecurringCronRun");
    expect(adminApiSource).toContain("cron_run: cronRun");
    expect(adminApiSource).toContain("tutor_referral_code_create");
    expect(adminApiSource).toContain("tutor_referral_code_summary");
    expect(adminApiSource).toContain("tutor_referral_password_reset");
    expect(adminApiSource).toContain("payment_recurring_monitor_summary");
    expect(adminApiSource).toContain("consent_captured");
    expect(adminApiSource).toContain("recurring_linkage_ready");
    expect(adminApiSource).toContain("today_practice_details_summary");
    expect(adminApiSource).toContain("mtd_parent_questions_summary");

    const finalizeSource = readSource("src/lib/server/payment-finalize.ts");
    expect(finalizeSource).toContain("getAirwallexPaymentConsent");
    expect(finalizeSource).toContain("mergeSnapshotWithConsentFallback");
    expect(finalizeSource).toContain("snapshotHasRecurringLinkage");
    expect(finalizeSource).toContain("listAirwallexPaymentConsentsByCustomer");
    expect(finalizeSource).toContain("pickBestPaymentConsentForMit");
    expect(finalizeSource).toContain(
      "[anti-missing][payment][mit-policy] missing-payment-consent-id"
    );
    expect(finalizeSource).toContain(
      "[anti-missing][payment][mit-policy] payment-consent-list-matched"
    );

    const pageSource = readSource("src/app/page.tsx");
    expect(pageSource).toContain("buildMitHppRedirectProps");
    expect(pageSource).toContain("buildOneoffHppRedirectProps");
    expect(pageSource).toContain("payment_consent");
    expect(readSource("src/lib/parent-hk-wallet-oneoff.ts")).toContain(
      "支付寶香港及微信支付為單次付款，不會自動續費。到期後如需繼續使用，請再次付款。"
    );
    expect(readSource("src/app/admin/page.tsx")).toContain("payment_status_hk_wallet_oneoff_set");
    expect(pageSource).toContain("airwallex_customer_id");
    expect(pageSource).toContain("缺少 customer_id");

    const hppMitSource = readSource("src/lib/airwallex-hpp-mit.ts");
    expect(hppMitSource).toContain('mode: "recurring"');
    expect(hppMitSource).toContain('next_triggered_by: "merchant"');
    expect(hppMitSource).toContain('merchant_trigger_reason: "scheduled"');

    const cronSource = readSource("src/app/api/cron-recurring-payments/route.ts");
    expect(cronSource).toContain("buildMitConfirmAttempts");
    expect(cronSource).toContain("triggered_by");
    expect(cronSource).toContain('merchant_trigger_reason: "scheduled"');
    expect(cronSource).toContain("classifyRecurringChargeFailure");
    expect(cronSource).toContain("buildMitConfirmAttempts");
    expect(cronSource).toContain("shouldTryNextMitConfirmShape");
    const tutorMitSource = readSource("src/lib/server/tutor-billing.ts");
    expect(tutorMitSource).toContain("buildMitConfirmAttempts");
    expect(tutorMitSource).toContain("shouldTryNextMitConfirmShape");
    expect(tutorMitSource).toContain("isConsentUsableForMit");
    expect(tutorMitSource).toContain("filterEligibleMitCronProfiles");
    expect(tutorMitSource).toContain("mitChargeLeaseIso");
    expect(tutorMitSource).toContain("nextMitChargeAtAfterSuccess");
    expect(tutorMitSource).toContain("tutor-subsequent-confirm-retry");
    expect(tutorMitSource).not.toContain("attempts[0]?.payload");
    expect(cronSource).toContain("subsequent-confirm-retry");
    expect(cronSource).toContain("cron-auth-rejected");
    expect(cronSource).toContain("filterEligibleMitCronProfiles");
    expect(cronSource).toContain("nextMitChargeAtAfterSuccess");
    expect(cronSource).toContain('.in("status", [...MIT_CRON_SELECT_STATUSES])');
    expect(cronSource).toContain("recurring_cron_runs");
    expect(cronSource).not.toContain("external_recurring_data");
    expect(cronSource).not.toContain('.eq("status", "active")');

    const mitConfirmSource = readSource("src/lib/server/recurring-mit-confirm.ts");
    expect(mitConfirmSource).toContain("MIT_TRIGGERED_BY_MERCHANT");
    expect(mitConfirmSource).toContain("buildMitConfirmAttempts");
    expect(mitConfirmSource).toContain("shouldTryNextMitConfirmShape");
    expect(mitConfirmSource).toContain("nextMitConfirmTriggeredByRetry");
    expect(mitConfirmSource).toContain("payment_consent_id");
    expect(mitConfirmSource).toContain("triggered_by should not be set");
    expect(mitConfirmSource).not.toContain("external_recurring_data");

    const checkoutApiSource = readSource("src/app/api/payment/checkout/route.ts");
    expect(checkoutApiSource).toContain("hpp_mit_fields_required: true");
    expect(checkoutApiSource).toContain("payment_consent: paymentConsentForHpp");

    const verifySource = readSource("src/app/api/payment/verify/route.ts");
    expect(verifySource).toContain("consent_captured");
    expect(verifySource).toContain("recurring_linkage_ready");
    expect(verifySource).toContain("postpay-consent-not-ready");

    const callbackSource = readSource("src/app/payment-callback/page.tsx");
    expect(callbackSource).toContain("recurring_linkage_ready");
    expect(callbackSource).toContain("尚未捕捉到自動續費授權");
  });

  it("keeps quiz star progress per-question markers (Soft #263)", () => {
    const quizUiSource = readSource("src/components/student-quiz-experience.tsx");
    expect(quizUiSource).toContain(
      'STAR_PROGRESS_POLICY_VERSION = "quiz-star-per-question-v3"'
    );
    expect(quizUiSource).toContain("STAR_PROGRESS_COLUMNS = 10");
    expect(quizUiSource).toContain("[anti-missing][quiz][star-progress]");
    expect(quizUiSource).toContain(
      "marker_rule: \"per-question-visited-answered-skipped-current-ring\""
    );
    expect(quizUiSource).toContain(
      "gridTemplateColumns: `repeat(${STAR_PROGRESS_COLUMNS}, minmax(0, 1fr))`"
    );
    expect(quizUiSource).toContain("data-star-progress-policy={STAR_PROGRESS_POLICY_VERSION}");
    expect(quizUiSource).toContain("buildQuestionProgressMarkers");
    expect(quizUiSource).toContain("data-star-progress-interactive=\"false\"");
    expect(quizUiSource).not.toContain("flex flex-wrap items-center justify-center gap-1.5");
  });

  it("keeps release SOP fresh-branch safety rule", () => {
    const releaseSopSource = readSource("docs/release-sop.md");
    expect(releaseSopSource).toContain("create a fresh branch **for every new task**");
    expect(releaseSopSource).toContain("git checkout -b cursor/<task-name>-2d42 origin/main");
  });

  it("keeps paid parent check ranking screen and peer SQL (Soft #245 Phase 1)", () => {
    const pageSource = readSource("src/app/page.tsx");
    expect(pageSource).toContain("\"check_ranking\"");
    expect(pageSource).toContain("onCheckRanking={handleOpenCheckRanking}");
    expect(pageSource).toContain("parent_check_ranking_peer");
    expect(pageSource).toContain("全港同級／比較地區／比較學校比較");
    expect(pageSource).toContain("p_district");
    const sqlSource = readSource("supabase_parent_check_ranking_peer.sql");
    expect(sqlSource).toContain("parent_check_ranking_peer");
    expect(sqlSource).toContain("last-10");
  });
});


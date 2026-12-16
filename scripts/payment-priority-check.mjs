import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function fail(message) {
  console.error(`[payment-priority] ${message}`);
  process.exit(1);
}

function requireFile(path) {
  const absPath = resolve(process.cwd(), path);
  if (!existsSync(absPath)) {
    fail(`required file missing: ${path}`);
  }
  return readFileSync(absPath, "utf8");
}

const checks = [
  {
    path: "src/app/api/payment/checkout/route.ts",
    snippets: [
      "payment_consent",
      "merchant_trigger_reason: \"scheduled\"",
      "DEFAULT_AIRWALLEX_CHECKOUT_LOCALE = \"zh-HK\"",
      "hpp_mit_fields_required: true",
      "mode: \"recurring\"",
    ],
  },
  {
    path: "src/lib/airwallex-hpp-mit.ts",
    snippets: [
      "mode: \"recurring\"",
      "next_triggered_by: \"merchant\"",
      "merchant_trigger_reason: \"scheduled\"",
      "buildMitHppRedirectProps",
      "buildOneoffHppRedirectProps",
    ],
  },
  {
    path: "src/app/page.tsx",
    snippets: ["buildMitHppRedirectProps", "buildOneoffHppRedirectProps", "payment_consent"],
  },
  {
    path: "src/app/api/payment/webhook/route.ts",
    snippets: ["eventType.startsWith(\"payment_attempt.\")", "finalizePaymentByIntent"],
  },
  {
    path: "src/app/api/payment/verify/route.ts",
    snippets: [
      "finalizePaymentByIntent",
      "consent_captured",
      "recurring_linkage_ready",
      "postpay-consent-not-ready",
    ],
  },
  {
    path: "src/app/payment-callback/page.tsx",
    snippets: ["recurring_linkage_ready", "尚未捕捉到自動續費授權", "expects_recurring_mit === false"],
  },
  {
    path: "src/app/api/cron-recurring-payments/route.ts",
    snippets: [
      "merchant_trigger_reason: \"scheduled\"",
      "airwallex_payment_consent_id",
      "buildMitConfirmAttempts",
      "shouldTryNextMitConfirmShape",
      "filterEligibleMitCronProfiles",
      "claimMitChargeCycle",
      ".in(\"status\", [...MIT_CRON_SELECT_STATUSES])",
      "recurring_cron_runs",
    ],
  },
  {
    path: "src/lib/server/recurring-mit-confirm.ts",
    snippets: ["nextMitConfirmTriggeredByRetry", "payment_consent_id", "triggered_by should not be set"],
  },
  {
    path: "src/lib/airwallex-checkout-methods.ts",
    snippets: ["\"card\"", "\"applepay\"", "\"googlepay\""],
  },
  {
    path: "src/app/admin/page.tsx",
    snippets: ["付款狀態查詢", "付款狀態更新", "月費家長月度明細", "MIT last_error", "今日 MIT cron 執行"],
  },
  {
    path: "src/app/api/admin/console/route.ts",
    snippets: [
      "payment_status_enquiry",
      "payment_status_grant_paid",
      "payment_monthly_paid_summary",
      "getLatestRecurringCronRun",
    ],
  },
  {
    path: "src/lib/server/payment-finalize.ts",
    snippets: ["verifyAndFinalizeParentPayment", "finalizePaymentByIntent", "orderExpectsRecurringMit"],
  },
  {
    path: "vercel.json",
    snippets: ["/api/cron-recurring-payments", "20 1 * * *"],
  },
];

for (const check of checks) {
  const content = requireFile(check.path);
  for (const snippet of check.snippets) {
    if (!content.includes(snippet)) {
      fail(`missing snippet in ${check.path}: ${JSON.stringify(snippet)}`);
    }
  }
}

requireFile("src/lib/airwallex-checkout-methods.test.ts");
requireFile("src/lib/admin-paid-summary.test.ts");
requireFile("src/lib/admin-parent-paid-grant.test.ts");
requireFile("src/lib/airwallex-hpp-mit.test.ts");
requireFile("src/lib/parent-hk-wallet-oneoff.test.ts");
requireFile("src/lib/server/payment-finalize-consent.test.ts");
requireFile("src/lib/server/recurring-mit-confirm.test.ts");
requireFile("src/lib/server/recurring-mit-cron.test.ts");

console.log(`[payment-priority] OK: ${checks.length} payment guard files validated`);


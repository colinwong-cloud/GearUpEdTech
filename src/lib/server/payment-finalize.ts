import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const AIRWALLEX_SUCCESS_STATES = new Set([
  "SUCCEEDED",
  "SUCCESS",
  "PAID",
  "CAPTURE_REQUESTED",
  "SETTLED",
]);

type AirwallexLoginResponse = {
  token?: string;
  expires_at?: string;
  message?: string;
};

type AirwallexIntentResponse = {
  id?: string;
  status?: string;
  customer_id?: string;
  payment_consent_id?: string;
  payment_consent?: {
    id?: string;
  };
  payment_method?: AirwallexPaymentMethod;
  latest_payment_attempt?: {
    id?: string;
    status?: string;
  };
};

type PaymentOrderRow = {
  id: string;
  parent_id: string | null;
  mobile_number: string;
  merchant_order_id: string;
  status: string;
  final_amount_hkd: number;
  finalized_at: string | null;
  airwallex_customer_id: string | null;
  airwallex_payment_consent_id: string | null;
  airwallex_payment_method_id: string | null;
  payment_method_type: string | null;
  airwallex_payment_intent_id: string | null;
  is_recurring_payment?: boolean | null;
};

export function orderExpectsRecurringMit(order: {
  is_recurring_payment?: boolean | null;
}): boolean {
  return order.is_recurring_payment !== false;
}

type AirwallexFailureDetails = {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
};

type AirwallexPaymentMethod = {
  id?: string;
  type?: string;
  customer_id?: string;
  card?: {
    brand?: string;
    last4?: string;
  };
  applepay?: {
    tokenized_card?: {
      brand?: string;
      last4?: string;
    };
  };
  googlepay?: {
    tokenized_card?: {
      brand?: string;
      last4?: string;
    };
  };
  [key: string]: unknown;
};

type AirwallexAttemptResponse = {
  id?: string;
  status?: string;
  customer_id?: string;
  payment_consent_id?: string;
  payment_method_transaction_id?: string;
  payment_method?: AirwallexPaymentMethod;
  failure_code?: string;
  failure_details?: AirwallexFailureDetails;
  provider_original_response_code?: string;
  provider_original_response_message?: string;
};

type AirwallexPaymentAttemptListResponse = {
  items?: AirwallexAttemptResponse[];
};

type AirwallexPaymentConsentResponse = {
  id?: string;
  customer_id?: string;
  payment_method_id?: string;
  payment_method_type?: string;
  payment_method_brand?: string;
  payment_method?: AirwallexPaymentMethod;
  status?: string;
  next_triggered_by?: string;
  merchant_trigger_reason?: string;
  initial_payment_intent_id?: string;
  created_at?: string;
};

type AirwallexPaymentConsentListResponse = {
  items?: AirwallexPaymentConsentResponse[];
  has_more?: boolean;
};

type PaymentDetailSnapshot = {
  customerId: string | null;
  paymentConsentId: string | null;
  paymentMethodId: string | null;
  paymentMethodType: string | null;
  paymentMethodBrand: string | null;
  paymentMethodLast4: string | null;
  paymentMethodLabel: string | null;
  paymentMethodTransactionId: string | null;
  paymentAttemptStatus: string | null;
  paymentFailureCode: string | null;
  paymentFailureMessage: string | null;
  paymentProviderResponseCode: string | null;
  paymentProviderResponseMessage: string | null;
};

export type VerifyFinalizeResult = {
  paid: boolean;
  order_id: string;
  mobile_number: string;
  already_finalized: boolean;
  status: string;
  payment_intent_id: string | null;
  payment_attempt_id: string | null;
};

function readString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function normalizeMethodType(value: string | null): string | null {
  if (!value) return null;
  return value.trim().toLowerCase();
}

function normalizeCardBrand(value: string | null): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized.includes("master")) return "mastercard";
  if (normalized.includes("visa")) return "visa";
  return normalized;
}

function toPaymentMethodLabel(
  methodType: string | null,
  cardBrand: string | null
): string | null {
  if (!methodType) return null;
  if (methodType === "card") {
    if (cardBrand === "visa") return "visa";
    if (cardBrand === "mastercard") return "mastercard";
    return "card";
  }
  if (methodType === "applepay") return "apple pay";
  if (methodType === "googlepay") return "google pay";
  if (methodType === "alipayhk") return "alipay hk";
  if (methodType === "wechatpay") return "wechat pay hk";
  return methodType;
}

function addOneMonthIso(date: Date): string {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next.toISOString();
}

function extractAttemptObject(rawPayload: Record<string, unknown>): Record<string, unknown> | null {
  if (readObject(rawPayload.payment_method)) return rawPayload;
  const envelope = readObject(rawPayload.data);
  const object = readObject(envelope?.object);
  if (object && readObject(object.payment_method)) return object;
  return null;
}

function extractIntentObject(rawPayload: Record<string, unknown>): AirwallexIntentResponse | null {
  if (readObject(rawPayload.latest_payment_attempt)) {
    return rawPayload as AirwallexIntentResponse;
  }
  const envelope = readObject(rawPayload.data);
  const object = readObject(envelope?.object);
  if (object && readObject(object.latest_payment_attempt)) {
    return object as AirwallexIntentResponse;
  }
  return null;
}

function buildSnapshotFromAttempt(
  attempt: AirwallexAttemptResponse | null,
  intent: AirwallexIntentResponse | null
): PaymentDetailSnapshot {
  const method = attempt?.payment_method || intent?.payment_method;
  const normalizedType = normalizeMethodType(readString(method?.type));
  const tokenizedBrand =
    readString(method?.applepay?.tokenized_card?.brand) ||
    readString(method?.googlepay?.tokenized_card?.brand) ||
    null;
  const cardBrand = normalizeCardBrand(
    readString(method?.card?.brand) || normalizeCardBrand(tokenizedBrand)
  );
  const cardLast4 =
    readString(method?.card?.last4) ||
    readString(method?.applepay?.tokenized_card?.last4) ||
    readString(method?.googlepay?.tokenized_card?.last4) ||
    null;

  const failureDetails = attempt?.failure_details || {};
  const nestedFailure = readObject(failureDetails.details);
  const failureMessage =
    readString(failureDetails.message) ||
    readString(nestedFailure?.original_response_message) ||
    null;
  const providerResponseMessage =
    readString(attempt?.provider_original_response_message) ||
    readString(nestedFailure?.original_response_message) ||
    null;
  const providerResponseCode =
    readString(attempt?.provider_original_response_code) ||
    readString(nestedFailure?.original_response_code) ||
    null;

  const customerId =
    readString(attempt?.customer_id) ||
    readString(method?.customer_id) ||
    readString(intent?.customer_id) ||
    null;

  return {
    customerId,
    paymentConsentId:
      readString(attempt?.payment_consent_id) ||
      readString(intent?.payment_consent_id) ||
      readString(intent?.payment_consent?.id) ||
      null,
    paymentMethodId: readString(method?.id),
    paymentMethodType: normalizedType,
    paymentMethodBrand: cardBrand,
    paymentMethodLast4: cardLast4,
    paymentMethodLabel: toPaymentMethodLabel(normalizedType, cardBrand),
    paymentMethodTransactionId: readString(attempt?.payment_method_transaction_id),
    paymentAttemptStatus: readString(attempt?.status),
    paymentFailureCode:
      readString(attempt?.failure_code) || readString(failureDetails.code) || null,
    paymentFailureMessage: failureMessage,
    paymentProviderResponseCode: providerResponseCode,
    paymentProviderResponseMessage: providerResponseMessage,
  };
}

function mergeSnapshotWithConsentFallback(
  snapshot: PaymentDetailSnapshot,
  consent: AirwallexPaymentConsentResponse | null
): PaymentDetailSnapshot {
  if (!consent) return snapshot;
  const method = consent.payment_method;
  const normalizedType = normalizeMethodType(
    readString(consent.payment_method_type) || readString(method?.type)
  );
  const tokenizedBrand =
    readString(method?.applepay?.tokenized_card?.brand) ||
    readString(method?.googlepay?.tokenized_card?.brand) ||
    null;
  const cardBrand = normalizeCardBrand(
    readString(consent.payment_method_brand) ||
      readString(method?.card?.brand) ||
      normalizeCardBrand(tokenizedBrand)
  );
  const cardLast4 =
    readString(method?.card?.last4) ||
    readString(method?.applepay?.tokenized_card?.last4) ||
    readString(method?.googlepay?.tokenized_card?.last4) ||
    null;
  const methodType = snapshot.paymentMethodType || normalizedType;
  const methodBrand = snapshot.paymentMethodBrand || cardBrand;
  return {
    ...snapshot,
    customerId: snapshot.customerId || readString(consent.customer_id) || null,
    paymentConsentId: snapshot.paymentConsentId || readString(consent.id) || null,
    paymentMethodId:
      snapshot.paymentMethodId ||
      readString(consent.payment_method_id) ||
      readString(method?.id) ||
      null,
    paymentMethodType: methodType,
    paymentMethodBrand: methodBrand,
    paymentMethodLast4: snapshot.paymentMethodLast4 || cardLast4,
    paymentMethodLabel:
      snapshot.paymentMethodLabel || toPaymentMethodLabel(methodType, methodBrand),
  };
}

function snapshotHasRecurringLinkage(snapshot: PaymentDetailSnapshot): boolean {
  return Boolean(
    snapshot.customerId &&
      snapshot.paymentConsentId &&
      snapshot.paymentMethodId &&
      snapshot.paymentMethodType
  );
}

function mergeSnapshotWithOrderFallback(
  snapshot: PaymentDetailSnapshot,
  order: PaymentOrderRow
): PaymentDetailSnapshot {
  return {
    ...snapshot,
    customerId: snapshot.customerId || order.airwallex_customer_id || null,
    paymentConsentId: snapshot.paymentConsentId || order.airwallex_payment_consent_id || null,
    paymentMethodId: snapshot.paymentMethodId || order.airwallex_payment_method_id || null,
    paymentMethodType: snapshot.paymentMethodType || order.payment_method_type || null,
  };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function updateOrderPaymentDetails(
  supabaseAdmin: SupabaseClient,
  orderId: string,
  paymentAttemptId: string | null,
  snapshot: PaymentDetailSnapshot
) {
  const payload: Record<string, unknown> = {};
  if (paymentAttemptId) payload.airwallex_payment_attempt_id = paymentAttemptId;
  if (snapshot.customerId) payload.airwallex_customer_id = snapshot.customerId;
  if (snapshot.paymentConsentId) {
    payload.airwallex_payment_consent_id = snapshot.paymentConsentId;
  }
  if (snapshot.paymentMethodId) payload.airwallex_payment_method_id = snapshot.paymentMethodId;
  if (snapshot.paymentMethodType) payload.payment_method_type = snapshot.paymentMethodType;
  if (snapshot.paymentMethodBrand) payload.payment_method_brand = snapshot.paymentMethodBrand;
  if (snapshot.paymentMethodLast4) payload.payment_method_last4 = snapshot.paymentMethodLast4;
  if (snapshot.paymentMethodLabel) payload.payment_method_label = snapshot.paymentMethodLabel;
  if (snapshot.paymentMethodTransactionId) {
    payload.airwallex_payment_method_transaction_id = snapshot.paymentMethodTransactionId;
  }
  if (snapshot.paymentAttemptStatus) payload.payment_attempt_status = snapshot.paymentAttemptStatus;
  payload.payment_failure_code = snapshot.paymentFailureCode;
  payload.payment_failure_message = snapshot.paymentFailureMessage;
  payload.payment_provider_response_code = snapshot.paymentProviderResponseCode;
  payload.payment_provider_response_message = snapshot.paymentProviderResponseMessage;

  if (Object.keys(payload).length === 0) return;

  const { error } = await supabaseAdmin
    .from("parent_payment_orders")
    .update(payload)
    .eq("id", orderId);
  if (error) {
    throw error;
  }
}

async function recordRecurringSetupFailure(
  supabaseAdmin: SupabaseClient,
  orderId: string,
  message: string
) {
  const { error } = await supabaseAdmin
    .from("parent_payment_orders")
    .update({
      payment_failure_code: "recurring_setup_incomplete",
      payment_failure_message: message,
    })
    .eq("id", orderId);
  if (error) {
    throw error;
  }
}

async function upsertRecurringProfile(
  supabaseAdmin: SupabaseClient,
  order: PaymentOrderRow,
  snapshot: PaymentDetailSnapshot
) {
  if (!snapshotHasRecurringLinkage(snapshot)) {
    console.error(
      "[anti-missing][payment][mit-policy] missing-payment-consent-id",
      JSON.stringify({
        order_id: order.id,
        mobile_number: order.mobile_number,
        payment_method_type: snapshot.paymentMethodType,
        payment_method_id: snapshot.paymentMethodId,
        has_customer_id: Boolean(snapshot.customerId),
        has_payment_consent_id: Boolean(snapshot.paymentConsentId),
        has_payment_method_id: Boolean(snapshot.paymentMethodId),
        has_payment_method_type: Boolean(snapshot.paymentMethodType),
      })
    );
    throw new Error(
      "Recurring setup incomplete: missing customer/consent/payment method details from Airwallex."
    );
  }
  const amount = Number(order.final_amount_hkd || 0);
  if (!(amount > 0)) return;

  const nowIso = new Date().toISOString();
  const nextChargeAt = addOneMonthIso(new Date());
  const { error } = await supabaseAdmin.from("parent_recurring_profiles").upsert(
    {
      parent_id: order.parent_id,
      mobile_number: order.mobile_number,
      status: "active",
      airwallex_customer_id: snapshot.customerId,
      airwallex_payment_consent_id: snapshot.paymentConsentId,
      airwallex_payment_method_id: snapshot.paymentMethodId,
      payment_method_type: snapshot.paymentMethodType,
      payment_method_brand: snapshot.paymentMethodBrand,
      payment_method_label: snapshot.paymentMethodLabel,
      recurring_amount_hkd: amount,
      currency: "HKD",
      next_charge_at: nextChargeAt,
      last_charged_at: nowIso,
      last_order_id: order.id,
      last_order_status: "paid",
      last_error: null,
      updated_at: nowIso,
    },
    { onConflict: "mobile_number" }
  );
  if (error) {
    throw error;
  }
}

async function getAirwallexPaymentIntent({
  baseUrl,
  accessToken,
  paymentIntentId,
}: {
  baseUrl: string;
  accessToken: string;
  paymentIntentId: string;
}): Promise<AirwallexIntentResponse> {
  const resp = await fetch(
    `${baseUrl}/api/v1/pa/payment_intents/${encodeURIComponent(paymentIntentId)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    }
  );

  const payload = (await resp.json()) as AirwallexIntentResponse;
  if (!resp.ok) {
    throw new Error("Unable to retrieve payment intent from Airwallex");
  }
  return payload;
}

async function getAirwallexPaymentConsent({
  baseUrl,
  accessToken,
  paymentConsentId,
}: {
  baseUrl: string;
  accessToken: string;
  paymentConsentId: string;
}): Promise<AirwallexPaymentConsentResponse> {
  const resp = await fetch(
    `${baseUrl}/api/v1/pa/payment_consents/${encodeURIComponent(paymentConsentId)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    }
  );

  const payload = (await resp.json()) as AirwallexPaymentConsentResponse;
  if (!resp.ok) {
    throw new Error("Unable to retrieve payment consent from Airwallex");
  }
  return payload;
}

async function listAirwallexPaymentConsentsByCustomer({
  baseUrl,
  accessToken,
  customerId,
  mitScheduledOnly = true,
}: {
  baseUrl: string;
  accessToken: string;
  customerId: string;
  mitScheduledOnly?: boolean;
}): Promise<AirwallexPaymentConsentResponse[]> {
  const url = new URL(`${baseUrl}/api/v1/pa/payment_consents`);
  url.searchParams.set("customer_id", customerId);
  url.searchParams.set("page_num", "0");
  url.searchParams.set("page_size", "50");
  if (mitScheduledOnly) {
    url.searchParams.set("next_triggered_by", "merchant");
    url.searchParams.set("merchant_trigger_reason", "scheduled");
  }

  const resp = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    cache: "no-store",
  });
  const payload = (await resp.json()) as AirwallexPaymentConsentListResponse;
  if (!resp.ok) {
    throw new Error("Unable to list payment consents from Airwallex");
  }
  return Array.isArray(payload.items) ? payload.items : [];
}

/** Exported for unit tests: pick the best MIT consent from an Airwallex list response. */
export function pickBestPaymentConsentForMit(
  items: AirwallexPaymentConsentResponse[],
  paymentIntentId?: string | null
): AirwallexPaymentConsentResponse | null {
  if (!items.length) return null;
  const intentId = readString(paymentIntentId);
  const scored = items
    .map((item, index) => {
      const status = String(item.status || "").trim().toUpperCase();
      const hasMethod = Boolean(
        readString(item.payment_method_id) || readString(item.payment_method?.id)
      );
      const matchesIntent = Boolean(
        intentId && readString(item.initial_payment_intent_id) === intentId
      );
      const merchantScheduled =
        String(item.next_triggered_by || "").trim().toLowerCase() === "merchant" &&
        String(item.merchant_trigger_reason || "")
          .trim()
          .toLowerCase() === "scheduled";
      let score = 0;
      if (status === "VERIFIED") score += 100;
      else if (status === "PENDING") score += 20;
      if (matchesIntent) score += 50;
      if (hasMethod) score += 25;
      if (merchantScheduled) score += 10;
      const createdAt = Date.parse(String(item.created_at || ""));
      return {
        item,
        score,
        createdAt: Number.isFinite(createdAt) ? createdAt : 0,
        index,
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
      return a.index - b.index;
    });

  const best = scored[0];
  if (!best || best.score < 100) {
    // Require VERIFIED for MIT recharge safety.
    return null;
  }
  return best.item;
}

async function enrichSnapshotWithCustomerConsentList({
  baseUrl,
  accessToken,
  snapshot,
  paymentIntentId,
  mobileNumber,
  orderId,
}: {
  baseUrl: string;
  accessToken: string;
  snapshot: PaymentDetailSnapshot;
  paymentIntentId: string | null;
  mobileNumber: string;
  orderId: string;
}): Promise<PaymentDetailSnapshot> {
  if (snapshotHasRecurringLinkage(snapshot) || !snapshot.customerId) {
    return snapshot;
  }
  let items = await listAirwallexPaymentConsentsByCustomer({
    baseUrl,
    accessToken,
    customerId: snapshot.customerId,
    mitScheduledOnly: true,
  });
  let best = pickBestPaymentConsentForMit(items, paymentIntentId);
  // Some Apple Pay consents may omit/filter-mismatch merchant_trigger_reason.
  // Retry unfiltered by customer, still requiring VERIFIED + merchant-scheduled score.
  if (!best) {
    const unfiltered = await listAirwallexPaymentConsentsByCustomer({
      baseUrl,
      accessToken,
      customerId: snapshot.customerId,
      mitScheduledOnly: false,
    });
    if (unfiltered.length > items.length) {
      items = unfiltered;
      best = pickBestPaymentConsentForMit(items, paymentIntentId);
    }
  }
  if (!best) {
    console.error(
      "[anti-missing][payment][mit-policy] payment-consent-list-empty-or-unverified",
      JSON.stringify({
        order_id: orderId,
        mobile_number: mobileNumber,
        customer_id: snapshot.customerId,
        payment_intent_id: paymentIntentId,
        listed_count: items.length,
        statuses: items.map((item) => item.status || null),
        next_triggered_by: items.map((item) => item.next_triggered_by || null),
        merchant_trigger_reason: items.map(
          (item) => item.merchant_trigger_reason || null
        ),
      })
    );
    return snapshot;
  }
  console.info(
    "[anti-missing][payment][mit-policy] payment-consent-list-matched",
    JSON.stringify({
      order_id: orderId,
      mobile_number: mobileNumber,
      customer_id: snapshot.customerId,
      payment_intent_id: paymentIntentId,
      consent_id: best.id || null,
      consent_status: best.status || null,
      initial_payment_intent_id: best.initial_payment_intent_id || null,
    })
  );
  return mergeSnapshotWithConsentFallback(snapshot, best);
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim() ||
    "";
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!url || !serviceRole) return null;
  return createClient(url, serviceRole);
}

export function getAirwallexBaseUrl(): string {
  const isProductionRuntime =
    process.env.NODE_ENV === "production" ||
    (process.env.VERCEL_ENV || "").toLowerCase() === "production";
  const explicit = process.env.AIRWALLEX_BASE_URL?.trim();
  if (explicit) {
    const normalized = explicit.toLowerCase();
    if (normalized === "prod" || normalized === "production" || normalized === "live") {
      return "https://api.airwallex.com";
    }
    if (normalized === "demo" || normalized === "sandbox" || normalized === "test") {
      if (isProductionRuntime) return "https://api.airwallex.com";
      return "https://api-demo.airwallex.com";
    }
    if (normalized === "api.airwallex.com") {
      return "https://api.airwallex.com";
    }
    if (normalized === "api-demo.airwallex.com") {
      if (isProductionRuntime) return "https://api.airwallex.com";
      return "https://api-demo.airwallex.com";
    }
    if (explicit.startsWith("http://") || explicit.startsWith("https://")) {
      try {
        const parsed = new URL(explicit);
        if (isProductionRuntime && parsed.hostname.toLowerCase() === "api-demo.airwallex.com") {
          return "https://api.airwallex.com";
        }
      } catch {
        // keep previous behavior for malformed custom host
      }
      return explicit.replace(/\/$/, "");
    }
    return `https://${explicit.replace(/\/$/, "")}`;
  }
  const env = process.env.AIRWALLEX_ENV?.trim().toLowerCase();
  if (env === "prod" || env === "production" || isProductionRuntime) {
    return "https://api.airwallex.com";
  }
  if (env === "demo" || env === "sandbox" || env === "test") {
    return "https://api-demo.airwallex.com";
  }
  return "https://api.airwallex.com";
}

export function hasAirwallexApiCredentials(): boolean {
  return Boolean(
    process.env.AIRWALLEX_CLIENT_ID?.trim() &&
    process.env.AIRWALLEX_API_KEY?.trim()
  );
}

export async function getAirwallexAccessToken(baseUrl: string): Promise<string> {
  const clientId = process.env.AIRWALLEX_CLIENT_ID?.trim() || "";
  const apiKey = process.env.AIRWALLEX_API_KEY?.trim() || "";
  const loginAs = process.env.AIRWALLEX_ACCOUNT_ID?.trim();

  if (!clientId || !apiKey) {
    throw new Error("Missing AIRWALLEX_CLIENT_ID or AIRWALLEX_API_KEY");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-client-id": clientId,
    "x-api-key": apiKey,
  };
  if (loginAs) headers["x-login-as"] = loginAs;

  const resp = await fetch(`${baseUrl}/api/v1/authentication/login`, {
    method: "POST",
    headers,
    cache: "no-store",
  });

  const data = (await resp.json()) as AirwallexLoginResponse;
  if (!resp.ok || !data.token) {
    throw new Error(data.message || "Airwallex authentication failed");
  }
  return data.token;
}

export async function getAirwallexPaymentAttempt({
  baseUrl,
  accessToken,
  paymentAttemptId,
}: {
  baseUrl: string;
  accessToken: string;
  paymentAttemptId: string;
}): Promise<AirwallexAttemptResponse> {
  const resp = await fetch(
    `${baseUrl}/api/v1/pa/payment_attempts/${encodeURIComponent(paymentAttemptId)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    }
  );
  const payload = (await resp.json()) as AirwallexAttemptResponse;
  if (!resp.ok) {
    throw new Error("Unable to retrieve payment attempt from Airwallex");
  }
  return payload;
}

export async function getLatestAirwallexPaymentAttemptByIntent({
  baseUrl,
  accessToken,
  paymentIntentId,
}: {
  baseUrl: string;
  accessToken: string;
  paymentIntentId: string;
}): Promise<AirwallexAttemptResponse | null> {
  const params = new URLSearchParams({
    page_num: "0",
    page_size: "1",
    payment_intent_id: paymentIntentId,
  });
  const resp = await fetch(
    `${baseUrl}/api/v1/pa/payment_attempts?${params.toString()}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    }
  );
  const payload = (await resp.json()) as AirwallexPaymentAttemptListResponse;
  if (!resp.ok) {
    throw new Error("Unable to list payment attempts from Airwallex");
  }
  const attempts = Array.isArray(payload.items) ? payload.items : [];
  return attempts[0] ?? null;
}

const PAYMENT_ORDER_SELECT_FIELDS =
  "id,parent_id,mobile_number,merchant_order_id,status,finalized_at,final_amount_hkd,airwallex_customer_id,airwallex_payment_consent_id,airwallex_payment_method_id,payment_method_type,airwallex_payment_intent_id,is_recurring_payment";

function isMissingIsRecurringPaymentColumnError(message: string): boolean {
  return /is_recurring_payment|42703|does not exist/i.test(message || "");
}

async function getOrderByReference(
  supabaseAdmin: SupabaseClient,
  paymentIntentId: string | null,
  merchantOrderId: string | null
): Promise<PaymentOrderRow | null> {
  const queryOrder = async (filter: { column: string; value: string }) => {
    const richResponse = await supabaseAdmin
      .from("parent_payment_orders")
      .select(PAYMENT_ORDER_SELECT_FIELDS)
      .eq(filter.column, filter.value)
      .order("created_at", { ascending: false })
      .limit(1);
    if (richResponse.error && isMissingIsRecurringPaymentColumnError(richResponse.error.message)) {
      const fallbackResponse = await supabaseAdmin
        .from("parent_payment_orders")
        .select(
          "id,parent_id,mobile_number,merchant_order_id,status,finalized_at,final_amount_hkd,airwallex_customer_id,airwallex_payment_consent_id,airwallex_payment_method_id,payment_method_type,airwallex_payment_intent_id"
        )
        .eq(filter.column, filter.value)
        .order("created_at", { ascending: false })
        .limit(1);
      if (fallbackResponse.error) throw fallbackResponse.error;
      return (fallbackResponse.data?.[0] as PaymentOrderRow | undefined) ?? null;
    }
    if (richResponse.error) throw richResponse.error;
    return (richResponse.data?.[0] as PaymentOrderRow | undefined) ?? null;
  };

  if (paymentIntentId) {
    const row = await queryOrder({
      column: "airwallex_payment_intent_id",
      value: paymentIntentId,
    });
    if (row) return row;
  }

  if (merchantOrderId) {
    return queryOrder({ column: "merchant_order_id", value: merchantOrderId });
  }

  return null;
}

export async function verifyAndFinalizeParentPayment({
  supabaseAdmin,
  paymentIntentId,
  merchantOrderId,
}: {
  supabaseAdmin: SupabaseClient;
  paymentIntentId?: string | null;
  merchantOrderId?: string | null;
}): Promise<VerifyFinalizeResult> {
  const normalizedIntentId = paymentIntentId?.trim() || null;
  const normalizedOrderId = merchantOrderId?.trim() || null;
  const order = await getOrderByReference(
    supabaseAdmin,
    normalizedIntentId,
    normalizedOrderId
  );
  if (!order) {
    throw new Error("Payment order not found");
  }

  if (order.finalized_at) {
    return {
      paid: order.status === "paid",
      order_id: order.id,
      mobile_number: order.mobile_number,
      already_finalized: true,
      status: order.status,
      payment_intent_id: order.airwallex_payment_intent_id,
      payment_attempt_id: null,
    };
  }

  const intentId = normalizedIntentId || order.airwallex_payment_intent_id;
  if (!intentId) {
    throw new Error("Payment intent reference missing");
  }
  if (!hasAirwallexApiCredentials()) {
    throw new Error("Airwallex credentials not configured");
  }

  const baseUrl = getAirwallexBaseUrl();
  const accessToken = await getAirwallexAccessToken(baseUrl);
  const intent = await getAirwallexPaymentIntent({
    baseUrl,
    accessToken,
    paymentIntentId: intentId,
  });

  const normalizedStatus = String(intent.status || "").toUpperCase();
  const latestStatus = String(
    intent.latest_payment_attempt?.status || ""
  ).toUpperCase();
  const isPaid =
    AIRWALLEX_SUCCESS_STATES.has(normalizedStatus) ||
    AIRWALLEX_SUCCESS_STATES.has(latestStatus);

  const { data: finalizeData, error: finalizeErr } = await supabaseAdmin.rpc(
    "finalize_parent_payment",
    {
      p_order_id: order.id,
      p_payment_intent_id: intentId,
      p_payment_attempt_id: intent.latest_payment_attempt?.id ?? null,
      p_paid: isPaid,
      p_raw_response: intent as unknown as Record<string, unknown>,
    }
  );
  if (finalizeErr) {
    throw finalizeErr;
  }

  const paymentAttemptId = intent.latest_payment_attempt?.id?.trim() || null;
  try {
    let attempt: AirwallexAttemptResponse | null = null;
    if (paymentAttemptId) {
      attempt = await getAirwallexPaymentAttempt({
        baseUrl,
        accessToken,
        paymentAttemptId,
      });
    } else {
      attempt = await getLatestAirwallexPaymentAttemptByIntent({
        baseUrl,
        accessToken,
        paymentIntentId: intentId,
      });
    }
    let snapshot = mergeSnapshotWithOrderFallback(
      buildSnapshotFromAttempt(attempt, intent),
      order
    );
    const expectsRecurringMit = orderExpectsRecurringMit(order);
    if (isPaid && expectsRecurringMit && !snapshotHasRecurringLinkage(snapshot)) {
      for (let i = 0; i < 3; i += 1) {
        const refreshedIntent = await getAirwallexPaymentIntent({
          baseUrl,
          accessToken,
          paymentIntentId: intentId,
        });
        const refreshedAttemptId =
          readString(refreshedIntent.latest_payment_attempt?.id) || paymentAttemptId;
        if (refreshedAttemptId) {
          attempt = await getAirwallexPaymentAttempt({
            baseUrl,
            accessToken,
            paymentAttemptId: refreshedAttemptId,
          });
        }
        snapshot = mergeSnapshotWithOrderFallback(
          buildSnapshotFromAttempt(attempt, refreshedIntent),
          order
        );
        if (snapshotHasRecurringLinkage(snapshot)) break;
        if (i < 2) await sleep(800);
      }
    }
    if (
      isPaid &&
      expectsRecurringMit &&
      !snapshotHasRecurringLinkage(snapshot) &&
      snapshot.paymentConsentId
    ) {
      const consent = await getAirwallexPaymentConsent({
        baseUrl,
        accessToken,
        paymentConsentId: snapshot.paymentConsentId,
      });
      snapshot = mergeSnapshotWithConsentFallback(snapshot, consent);
    }
    if (isPaid && expectsRecurringMit && !snapshotHasRecurringLinkage(snapshot)) {
      snapshot = await enrichSnapshotWithCustomerConsentList({
        baseUrl,
        accessToken,
        snapshot,
        paymentIntentId: intentId,
        mobileNumber: order.mobile_number,
        orderId: order.id,
      });
    }
    await updateOrderPaymentDetails(
      supabaseAdmin,
      order.id,
      readString(attempt?.id) || paymentAttemptId,
      snapshot
    );
    if (isPaid && expectsRecurringMit) {
      await upsertRecurringProfile(supabaseAdmin, order, snapshot);
    }
  } catch (error) {
    if (isPaid) {
      const message =
        error instanceof Error
          ? `Recurring setup failed: ${error.message}`
          : "Recurring setup failed: Unknown error";
      try {
        await recordRecurringSetupFailure(supabaseAdmin, order.id, message);
      } catch {
        // No-op: enrichment failure should not block payment finalization.
      }
    }
    // Payment status finalization should not fail because of metadata enrichment.
  }

  const finalizePayload = (finalizeData as { already_finalized?: boolean; status?: string } | null) ?? {};
  return {
    paid: (finalizePayload.status || (isPaid ? "paid" : "failed")) === "paid",
    order_id: order.id,
    mobile_number: order.mobile_number,
    already_finalized: Boolean(finalizePayload.already_finalized),
    status: finalizePayload.status || (isPaid ? "paid" : "failed"),
    payment_intent_id: intentId,
    payment_attempt_id: paymentAttemptId,
  };
}

export type FinalizeByIntentResult = {
  ok: boolean;
  alreadyFinalized: boolean;
  orderId: string | null;
  error?: string;
  statusCode?: number;
};

export async function finalizePaymentByIntent({
  supabaseAdmin,
  paymentIntentId,
  paid,
  paymentAttemptId,
  rawPayload,
  merchantOrderId,
}: {
  supabaseAdmin: SupabaseClient;
  paymentIntentId: string;
  paid: boolean;
  paymentAttemptId?: string | null;
  rawPayload: Record<string, unknown>;
  merchantOrderId?: string | null;
}): Promise<FinalizeByIntentResult> {
  const order = await getOrderByReference(
    supabaseAdmin,
    paymentIntentId || null,
    merchantOrderId || null
  );
  if (!order) {
    return { ok: false, alreadyFinalized: false, orderId: null, error: "Payment order not found", statusCode: 404 };
  }
  const orderId = order.id;

  const { data: finalizeData, error: finalizeErr } = await supabaseAdmin.rpc(
    "finalize_parent_payment",
    {
      p_order_id: orderId,
      p_payment_intent_id: paymentIntentId,
      p_payment_attempt_id: paymentAttemptId ?? null,
      p_paid: paid,
      p_raw_response: rawPayload,
    }
  );

  if (finalizeErr) {
    return {
      ok: false,
      alreadyFinalized: false,
      orderId,
      error: finalizeErr.message,
      statusCode: 500,
    };
  }

  const payload = (finalizeData as { already_finalized?: boolean } | null) ?? {};
  try {
    const nestedAttempt = extractAttemptObject(rawPayload) as AirwallexAttemptResponse | null;
    const nestedIntent = extractIntentObject(rawPayload);
    let attempt: AirwallexAttemptResponse | null = nestedAttempt;
    let intent: AirwallexIntentResponse | null = nestedIntent;
    const normalizedAttemptId =
      readString(paymentAttemptId) || readString(nestedAttempt?.id) || null;
    const canQueryAirwallex = hasAirwallexApiCredentials();
    let baseUrl: string | null = null;
    let accessToken: string | null = null;
    const ensureAirwallexContext = async (): Promise<{
      baseUrl: string;
      accessToken: string;
    } | null> => {
      if (!canQueryAirwallex) return null;
      if (baseUrl && accessToken) return { baseUrl, accessToken };
      baseUrl = getAirwallexBaseUrl();
      accessToken = await getAirwallexAccessToken(baseUrl);
      return { baseUrl, accessToken };
    };

    if (canQueryAirwallex) {
      const context = await ensureAirwallexContext();
      if (context && (!intent || paid)) {
        intent = await getAirwallexPaymentIntent({
          baseUrl: context.baseUrl,
          accessToken: context.accessToken,
          paymentIntentId,
        });
      }
      if (context && !attempt) {
        const fallbackAttemptId =
          normalizedAttemptId || readString(intent?.latest_payment_attempt?.id);
        if (fallbackAttemptId) {
          attempt = await getAirwallexPaymentAttempt({
            baseUrl: context.baseUrl,
            accessToken: context.accessToken,
            paymentAttemptId: fallbackAttemptId,
          });
        } else {
          attempt = await getLatestAirwallexPaymentAttemptByIntent({
            baseUrl: context.baseUrl,
            accessToken: context.accessToken,
            paymentIntentId,
          });
        }
      }
    }

    let snapshot = mergeSnapshotWithOrderFallback(
      buildSnapshotFromAttempt(attempt, intent),
      order
    );
    const expectsRecurringMit = orderExpectsRecurringMit(order);
    if (paid && expectsRecurringMit && !snapshotHasRecurringLinkage(snapshot) && canQueryAirwallex) {
      const context = await ensureAirwallexContext();
      if (context) {
        for (let i = 0; i < 3; i += 1) {
          intent = await getAirwallexPaymentIntent({
            baseUrl: context.baseUrl,
            accessToken: context.accessToken,
            paymentIntentId,
          });
          const fallbackAttemptId =
            normalizedAttemptId || readString(intent?.latest_payment_attempt?.id);
          if (fallbackAttemptId) {
            attempt = await getAirwallexPaymentAttempt({
              baseUrl: context.baseUrl,
              accessToken: context.accessToken,
              paymentAttemptId: fallbackAttemptId,
            });
          } else {
            attempt = await getLatestAirwallexPaymentAttemptByIntent({
              baseUrl: context.baseUrl,
              accessToken: context.accessToken,
              paymentIntentId,
            });
          }
          snapshot = mergeSnapshotWithOrderFallback(
            buildSnapshotFromAttempt(attempt, intent),
            order
          );
          if (snapshotHasRecurringLinkage(snapshot)) break;
          if (i < 2) await sleep(800);
        }
        if (!snapshotHasRecurringLinkage(snapshot) && snapshot.paymentConsentId) {
          const consent = await getAirwallexPaymentConsent({
            baseUrl: context.baseUrl,
            accessToken: context.accessToken,
            paymentConsentId: snapshot.paymentConsentId,
          });
          snapshot = mergeSnapshotWithConsentFallback(snapshot, consent);
        }
        if (!snapshotHasRecurringLinkage(snapshot)) {
          snapshot = await enrichSnapshotWithCustomerConsentList({
            baseUrl: context.baseUrl,
            accessToken: context.accessToken,
            snapshot,
            paymentIntentId,
            mobileNumber: order.mobile_number,
            orderId,
          });
        }
      }
    }
    await updateOrderPaymentDetails(
      supabaseAdmin,
      orderId,
      readString(attempt?.id) || normalizedAttemptId,
      snapshot
    );
    if (paid && expectsRecurringMit) {
      await upsertRecurringProfile(supabaseAdmin, order, snapshot);
    }
  } catch (error) {
    if (paid) {
      const message =
        error instanceof Error
          ? `Recurring setup failed: ${error.message}`
          : "Recurring setup failed: Unknown error";
      try {
        await recordRecurringSetupFailure(supabaseAdmin, orderId, message);
      } catch {
        // Keep webhook finalization successful even if this fallback fails.
      }
    }
    // Keep webhook/verify finalization successful even if enrichment fails.
  }

  return {
    ok: true,
    alreadyFinalized: Boolean(payload.already_finalized),
    orderId,
  };
}

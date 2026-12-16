import type { SupabaseClient } from "@supabase/supabase-js";

const COLUMN = "hk_wallet_oneoff_enabled";

export function isMissingHkWalletOneoffColumnError(message: string): boolean {
  return /hk_wallet_oneoff_enabled|42703|does not exist/i.test(message || "");
}

export async function readParentHkWalletOneoffEnabled(
  supabase: SupabaseClient,
  mobile: string
): Promise<boolean> {
  const normalized = mobile.trim();
  if (!normalized) return false;

  const { data, error } = await supabase
    .from("parents")
    .select(COLUMN)
    .eq("mobile_number", normalized)
    .maybeSingle();

  if (error) {
    if (isMissingHkWalletOneoffColumnError(error.message)) {
      return false;
    }
    throw error;
  }

  const row = data as Record<string, unknown> | null;
  return row?.[COLUMN] === true;
}

export async function writeParentHkWalletOneoffEnabled(
  supabase: SupabaseClient,
  mobile: string,
  enabled: boolean
): Promise<void> {
  const normalized = mobile.trim();
  if (!normalized) {
    throw new Error("Missing mobile_number");
  }

  const { error } = await supabase
    .from("parents")
    .update({ [COLUMN]: enabled })
    .eq("mobile_number", normalized);

  if (error) {
    if (isMissingHkWalletOneoffColumnError(error.message)) {
      throw new Error(
        "尚未套用 parent HK wallet one-off SQL（hk_wallet_oneoff_enabled）。請先於 Supabase 執行 supabase_parent_hk_wallet_oneoff.sql。"
      );
    }
    throw error;
  }
}
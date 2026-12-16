export const PARENT_HK_WALLET_ONEOFF_REMARK =
  "支付寶香港及微信支付為單次付款，不會自動續費。到期後如需繼續使用，請再次付款。";

export const PARENT_HK_WALLET_CHECKOUT_METHODS = {
  alipay_hk: "alipayhk",
  wechat_pay: "wechatpay",
} as const;

export type ParentHkWalletCheckoutMethod = keyof typeof PARENT_HK_WALLET_CHECKOUT_METHODS;

export function isParentHkWalletCheckoutMethod(
  paymentMethod: string | null | undefined
): paymentMethod is ParentHkWalletCheckoutMethod {
  const key = String(paymentMethod || "").trim().toLowerCase();
  return key === "alipay_hk" || key === "wechat_pay";
}

export function parentHkWalletAirwallexMethod(
  paymentMethod: ParentHkWalletCheckoutMethod
): string {
  return PARENT_HK_WALLET_CHECKOUT_METHODS[paymentMethod];
}
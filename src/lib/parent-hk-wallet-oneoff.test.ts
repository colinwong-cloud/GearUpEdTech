import { describe, expect, it } from "vitest";
import {
  PARENT_HK_WALLET_ONEOFF_REMARK,
  isParentHkWalletCheckoutMethod,
  parentHkWalletAirwallexMethod,
} from "./parent-hk-wallet-oneoff";

describe("parent-hk-wallet-oneoff", () => {
  it("keeps the approved payment-page remark exact", () => {
    expect(PARENT_HK_WALLET_ONEOFF_REMARK).toBe(
      "支付寶香港及微信支付為單次付款，不會自動續費。到期後如需繼續使用，請再次付款。"
    );
  });

  it("detects wallet checkout payment methods", () => {
    expect(isParentHkWalletCheckoutMethod("alipay_hk")).toBe(true);
    expect(isParentHkWalletCheckoutMethod("wechat_pay")).toBe(true);
    expect(isParentHkWalletCheckoutMethod("all")).toBe(false);
  });

  it("maps checkout methods to Airwallex method tokens", () => {
    expect(parentHkWalletAirwallexMethod("alipay_hk")).toBe("alipayhk");
    expect(parentHkWalletAirwallexMethod("wechat_pay")).toBe("wechatpay");
  });
});
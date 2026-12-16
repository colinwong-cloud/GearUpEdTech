import { describe, expect, it } from "vitest";
import {
  addHktCalendarMonths,
  assertAdminParentPaidGrantAllowedOnDeployment,
  buildParentPaidGrantUpdate,
  defaultParentPaidGrantEndDateHkt,
  isShorteningParentPaidUntil,
  isValidHktDateYmd,
  paidGrantEndMustBeAfterNow,
  paidUntilIsoFromHktEndDate,
} from "./admin-parent-paid-grant";

describe("admin parent paid grant", () => {
  it("defaults end date to one HKT calendar month after today", () => {
    const now = new Date("2026-01-31T10:00:00.000Z");
    expect(defaultParentPaidGrantEndDateHkt(now)).toBe("2026-02-28");
    const jan15 = new Date("2026-01-15T00:00:00.000Z");
    expect(defaultParentPaidGrantEndDateHkt(jan15)).toBe("2026-02-15");
  });

  it("stores paid_until as 23:59:59 HKT on the chosen day", () => {
    expect(paidUntilIsoFromHktEndDate("2026-06-16")).toBe("2026-06-16T15:59:59.000Z");
  });

  it("rejects end dates that are not after now", () => {
    const now = new Date("2026-06-16T16:00:00.000Z");
    const endToday = paidUntilIsoFromHktEndDate("2026-06-16");
    expect(paidGrantEndMustBeAfterNow(endToday, now)).toBe(false);
    expect(paidGrantEndMustBeAfterNow(paidUntilIsoFromHktEndDate("2026-06-17"), now)).toBe(true);
  });

  it("detects shortening an active paid_until", () => {
    const now = new Date("2026-06-01T00:00:00.000Z");
    const current = "2026-12-31T15:59:59.000Z";
    const shorter = paidUntilIsoFromHktEndDate("2026-06-30");
    expect(isShorteningParentPaidUntil(current, shorter, now)).toBe(true);
    const longer = paidUntilIsoFromHktEndDate("2027-01-15");
    expect(isShorteningParentPaidUntil(current, longer, now)).toBe(false);
    expect(isShorteningParentPaidUntil(null, shorter, now)).toBe(false);
  });

  it("updates only subscription_tier and paid_until", () => {
    const update = buildParentPaidGrantUpdate("2026-07-01T15:59:59.000Z");
    expect(update).toEqual({
      subscription_tier: "paid",
      paid_until: "2026-07-01T15:59:59.000Z",
    });
    expect(Object.keys(update).sort()).toEqual(["paid_until", "subscription_tier"]);
  });

  it("adds calendar months like Postgres interval", () => {
    expect(addHktCalendarMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addHktCalendarMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(isValidHktDateYmd("2026-13-01")).toBe(false);
  });

  it("blocks complimentary grant on preview for non-test mobiles", () => {
    const prev = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "preview";
    try {
      expect(() => assertAdminParentPaidGrantAllowedOnDeployment("61234567")).toThrow(/9999/);
      expect(() => assertAdminParentPaidGrantAllowedOnDeployment("99990001")).not.toThrow();
    } finally {
      process.env.VERCEL_ENV = prev;
    }
  });
});
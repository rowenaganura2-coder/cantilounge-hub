import { describe, expect, it } from "vitest";
import { calculateTenderTotals } from "../lib/order-payment";

describe("calculateTenderTotals", () => {
  it("adds a GCash top-up to the original cash tender", () => {
    expect(
      calculateTenderTotals({ total_amount: 120, payment_method: "CASH", gcash_amount: 0 }, [
        { amount_delta: 20, payment_method: "GCASH" },
      ]),
    ).toEqual({ cash: 100, gcash: 20 });
  });

  it("subtracts a cash refund from the original GCash tender", () => {
    expect(
      calculateTenderTotals({ total_amount: 80, payment_method: "GCASH", gcash_amount: 100 }, [
        { amount_delta: -20, payment_method: "CASH" },
      ]),
    ).toEqual({ cash: -20, gcash: 100 });
  });

  it("preserves the original split and includes later cash adjustments", () => {
    expect(
      calculateTenderTotals({ total_amount: 140, payment_method: "SPLIT", gcash_amount: 40 }, [
        { amount_delta: 20, payment_method: "CASH" },
      ]),
    ).toEqual({ cash: 100, gcash: 40 });
  });
});

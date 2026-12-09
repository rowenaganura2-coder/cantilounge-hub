export type PaymentAdjustment = {
  amount_delta: number | string;
  payment_method: string;
};

export function calculateTenderTotals(
  order: { total_amount: number | string; payment_method: string; gcash_amount: number | string },
  adjustments: PaymentAdjustment[],
) {
  const adjustmentTotal = adjustments.reduce(
    (sum, adjustment) => sum + Number(adjustment.amount_delta),
    0,
  );
  const originalTotal = Number(order.total_amount) - adjustmentTotal;
  const originalGcash =
    order.payment_method === "GCASH"
      ? originalTotal
      : order.payment_method === "SPLIT"
        ? Number(order.gcash_amount)
        : 0;
  const originalCash =
    order.payment_method === "CASH"
      ? originalTotal
      : order.payment_method === "SPLIT"
        ? originalTotal - originalGcash
        : 0;
  const cashAdjustments = adjustments
    .filter((adjustment) => adjustment.payment_method === "CASH")
    .reduce((sum, adjustment) => sum + Number(adjustment.amount_delta), 0);
  const gcashAdjustments = adjustments
    .filter((adjustment) => adjustment.payment_method === "GCASH")
    .reduce((sum, adjustment) => sum + Number(adjustment.amount_delta), 0);

  return {
    cash: Math.round((originalCash + cashAdjustments) * 100) / 100,
    gcash: Math.round((originalGcash + gcashAdjustments) * 100) / 100,
  };
}

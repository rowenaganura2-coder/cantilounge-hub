import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMysqlAuth } from "@/integrations/mysql/auth-middleware";

async function sendOwnerEmail(subject: string, text: string, html?: string) {
  const recipient = process.env["OWNER_ALERT_EMAIL"];
  if (!recipient) {
    throw new Error("Email alerts require OWNER_ALERT_EMAIL.");
  }

  const resendApiKey = process.env["RESEND_API_KEY"];
  if (resendApiKey) {
    const from = process.env["RESEND_FROM"];
    if (!from) {
      throw new Error("RESEND_FROM is required when RESEND_API_KEY is configured.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [recipient], subject, text, html }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`Resend email API failed (HTTP ${response.status}): ${detail}`);
      }
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error("Resend email request timed out after 15 seconds.");
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    return;
  }

  const host = process.env["SMTP_HOST"];
  const user = process.env["SMTP_USER"];
  const pass = process.env["SMTP_PASS"];
  if (!host || !user || !pass) {
    throw new Error("Email alerts require SMTP_HOST, SMTP_USER, and SMTP_PASS.");
  }
  const port = Number(process.env["SMTP_PORT"] || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid TCP port.");
  }
  const { createTransport } = await import("nodemailer");
  const secureSetting = process.env["SMTP_SECURE"]?.toLowerCase();
  if (secureSetting && secureSetting !== "true" && secureSetting !== "false") {
    throw new Error("SMTP_SECURE must be true or false.");
  }
  const transporter = createTransport({
    host,
    port,
    secure: secureSetting ? secureSetting === "true" : port === 465,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  try {
    await transporter.sendMail({
      from: process.env["SMTP_FROM"] || user,
      to: recipient,
      subject,
      text,
      html,
    });
  } finally {
    transporter.close();
  }
}

type IngredientAlert = {
  id: string;
  name: string;
  unit: string;
  current_stock: number;
  reorder_level: number;
  is_available: boolean;
  expires_at: string | null;
  low_stock_notified_at: string | null;
} & import("mysql2/promise").RowDataPacket;

export const sendLowStockAlerts = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .handler(async ({ context }) => {
    if (
      !context.roles.some((role) =>
        ["OWNER", "ADMIN", "MANAGER", "CASHIER", "BARISTA", "KITCHEN"].includes(role),
      )
    ) {
      throw new Error("Forbidden");
    }
    const { execute, queryRows } = await import("@/integrations/mysql/db.server");
    const ingredients = await queryRows<IngredientAlert>(
      "SELECT id, name, unit, current_stock, reorder_level, is_available, expires_at, low_stock_notified_at FROM ingredients",
    );
    const today = new Date();
    const soon = new Date(today);
    soon.setDate(today.getDate() + 7);
    const todayIso = today.toISOString().slice(0, 10);
    const soonIso = soon.toISOString().slice(0, 10);
    const eligible = ingredients.filter((ingredient) => {
      const low = Number(ingredient.current_stock) <= Number(ingredient.reorder_level);
      const expiring = ingredient.expires_at !== null && ingredient.expires_at >= todayIso && ingredient.expires_at <= soonIso;
      const overdue = ingredient.expires_at !== null && ingredient.expires_at < todayIso;
      const notified = ingredient.low_stock_notified_at ? new Date(ingredient.low_stock_notified_at).getTime() : 0;
      return (low || !ingredient.is_available || expiring || overdue) &&
        (!notified || Date.now() - notified > 12 * 60 * 60 * 1000);
    });
    if (eligible.length === 0) return { sent: 0 };
    const body = eligible.map((ingredient) => {
      const stock = `${Number(ingredient.current_stock)} ${ingredient.unit}`;
      const reasons = [
        Number(ingredient.current_stock) <= Number(ingredient.reorder_level)
          ? `low stock (${stock}; reorder at ${Number(ingredient.reorder_level)})`
          : null,
        !ingredient.is_available ? "marked unavailable / 86'd" : null,
        ingredient.expires_at && ingredient.expires_at < todayIso
          ? `expired ${ingredient.expires_at}`
          : ingredient.expires_at && ingredient.expires_at <= soonIso
            ? `expires ${ingredient.expires_at}`
            : null,
      ].filter(Boolean);
      return `- ${ingredient.name}: ${reasons.join(", ")}`;
    }).join("\n");
    await sendOwnerEmail("CantiLounge inventory alert", body);
    for (const ingredient of eligible) {
      await execute("UPDATE ingredients SET low_stock_notified_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [ingredient.id]);
    }
    return { sent: eligible.length };
  });

export const sendVoidAlert = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    if (!context.roles.some((role) => ["OWNER", "ADMIN", "MANAGER", "CASHIER"].includes(role))) {
      throw new Error("Forbidden");
    }
    const { queryRows } = await import("@/integrations/mysql/db.server");
    const [orders, staff, audits] = await Promise.all([
      queryRows<{ order_number: number; total_amount: number } & import("mysql2/promise").RowDataPacket>(
        "SELECT order_number, total_amount FROM orders WHERE id = ? LIMIT 1",
        [data.orderId],
      ),
      queryRows<{ full_name: string } & import("mysql2/promise").RowDataPacket>(
        "SELECT full_name FROM users WHERE id = ? LIMIT 1",
        [context.userId],
      ),
      queryRows<{
        reason: string | null;
        created_at: string;
        refund_amount: string | null;
        refund_method: string | null;
        refund_reference: string | null;
      } & import("mysql2/promise").RowDataPacket>(
        "SELECT reason, created_at, JSON_UNQUOTE(JSON_EXTRACT(after_state, '$.refund_amount')) AS refund_amount, JSON_UNQUOTE(JSON_EXTRACT(after_state, '$.refund_method')) AS refund_method, JSON_UNQUOTE(JSON_EXTRACT(after_state, '$.refund_reference')) AS refund_reference FROM order_audit_logs WHERE order_id = ? AND action = 'VOID' ORDER BY created_at DESC LIMIT 1",
        [data.orderId],
      ),
    ]);
    const order = orders[0];
    const audit = audits[0];
    if (!order || !audit) throw new Error("Voided order details were not found.");
    await sendOwnerEmail(
      `CantiLounge critical alert: Order #${order.order_number} voided`,
      [
        `Order: #${order.order_number}`,
        `Amount: PHP ${Number(order.total_amount).toFixed(2)}`,
        ...(Number(audit.refund_amount ?? 0) > 0
          ? [
              `Refund: PHP ${Number(audit.refund_amount).toFixed(2)} via ${audit.refund_method ?? "Not recorded"}`,
              ...(audit.refund_reference ? [`Refund reference: ${audit.refund_reference}`] : []),
            ]
          : []),
        `Reason: ${audit.reason ?? "Not recorded"}`,
        `Authorized by: ${staff[0]?.full_name ?? "Unknown staff"}`,
        `Time: ${new Date(audit.created_at).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}`,
      ].join("\n"),
    );
    return { sent: true };
  });

export const sendDailySalesReport = createServerFn({ method: "POST" })
  .middleware([requireMysqlAuth])
  .validator((input) =>
    z.object({
      day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`))),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    if (!context.roles.some((role) => role === "OWNER" || role === "ADMIN")) throw new Error("Forbidden");
    const { queryRows } = await import("@/integrations/mysql/db.server");
    const start = new Date(`${data.day}T00:00:00+08:00`);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const [orders, voids] = await Promise.all([
      queryRows<{
        id: string;
        total_amount: number;
        cash_received: number;
        gcash_amount: number;
        discount_amount: number | null;
      } & import("mysql2/promise").RowDataPacket>(
        "SELECT id, total_amount, cash_received, gcash_amount, discount_amount FROM orders WHERE status = 'COMPLETED' AND settled_at >= ? AND settled_at < ?",
        [start, end],
      ),
      queryRows<{ total: number } & import("mysql2/promise").RowDataPacket>(
        "SELECT COUNT(*) AS total FROM order_audit_logs WHERE action = 'VOID' AND created_at >= ? AND created_at < ?",
        [start, end],
      ),
    ]);
    const adjustments = orders.length
      ? await queryRows<{
          order_id: string;
          amount_delta: number | string;
          payment_method: string;
        } & import("mysql2/promise").RowDataPacket>(
          `SELECT order_id, amount_delta, payment_method FROM order_payment_adjustments WHERE order_id IN (${orders.map(() => "?").join(", ")})`,
          orders.map((order) => order.id),
        )
      : [];
    const adjustmentsByOrder = new Map<string, typeof adjustments>();
    for (const adjustment of adjustments) {
      const entries = adjustmentsByOrder.get(adjustment.order_id) ?? [];
      entries.push(adjustment);
      adjustmentsByOrder.set(adjustment.order_id, entries);
    }
    const gross = orders.reduce((sum, order) => sum + Number(order.total_amount ?? 0), 0);
    const tenderTotals = orders.reduce(
      (totals, order) => {
        const orderAdjustments = adjustmentsByOrder.get(order.id) ?? [];
        totals.cash +=
          Number(order.cash_received ?? 0) +
          orderAdjustments
            .filter((adjustment) => adjustment.payment_method === "CASH")
            .reduce((sum, adjustment) => sum + Number(adjustment.amount_delta), 0);
        totals.gcash +=
          Number(order.gcash_amount ?? 0) +
          orderAdjustments
            .filter((adjustment) => adjustment.payment_method === "GCASH")
            .reduce((sum, adjustment) => sum + Number(adjustment.amount_delta), 0);
        return totals;
      },
      { cash: 0, gcash: 0 },
    );
    const cash = tenderTotals.cash;
    const gcash = tenderTotals.gcash;
    const discounts = orders.reduce((sum, order) => sum + Number(order.discount_amount ?? 0), 0);
    const voidCount = Number(voids[0]?.total ?? 0);
    const businessDate = `${data.day} (Asia/Manila)`;
    const voidColor = voidCount > 0 ? "#F87171" : "#F5ECE2";
    const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#120D0A;color:#F5ECE2;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:#120D0A;">
      <tr>
        <td align="center" style="padding:12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;border:1px solid #33251C;border-radius:16px;background:#1C140F;border-collapse:separate;">
            <tr>
              <td style="padding:30px 30px 22px;">
                <p style="margin:0 0 12px;color:#D98A4E;font-size:11px;font-weight:bold;letter-spacing:1.5px;">CANTILOUNGE MANGA &amp; BOOK CAFE &bull; DAILY X-READ</p>
                <h1 style="margin:0;color:#F5ECE2;font-size:28px;line-height:1.25;">Daily Sales Summary</h1>
                <p style="margin:9px 0 0;color:#A8988A;font-size:14px;">Business Date: ${businessDate}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:0 30px 22px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:#251B14;">
                  <tr>
                    <td style="padding:20px 22px;">
                      <p style="margin:0 0 8px;color:#A8988A;font-size:11px;font-weight:bold;letter-spacing:1.2px;">GROSS SALES COLLECTED</p>
                      <p style="margin:0;color:#D98A4E;font-size:30px;font-weight:bold;">PHP ${gross.toFixed(2)}</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 30px 26px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                  <tr>
                    <td style="padding:12px 0;border-bottom:1px solid #2C2018;color:#A8988A;font-size:14px;">Cash Collected</td>
                    <td align="right" style="padding:12px 0;border-bottom:1px solid #2C2018;color:#F5ECE2;font-size:14px;font-weight:bold;">PHP ${cash.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 0;border-bottom:1px solid #2C2018;color:#A8988A;font-size:14px;">GCash Collected</td>
                    <td align="right" style="padding:12px 0;border-bottom:1px solid #2C2018;color:#F5ECE2;font-size:14px;font-weight:bold;">PHP ${gcash.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 0;border-bottom:1px solid #2C2018;color:#A8988A;font-size:14px;">Discounts Given</td>
                    <td align="right" style="padding:12px 0;border-bottom:1px solid #2C2018;color:#F5ECE2;font-size:14px;font-weight:bold;">PHP ${discounts.toFixed(2)}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 0;border-bottom:1px solid #2C2018;color:#A8988A;font-size:14px;">Total Completed Orders</td>
                    <td align="right" style="padding:12px 0;border-bottom:1px solid #2C2018;color:#F5ECE2;font-size:14px;font-weight:bold;">${orders.length}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 0;color:#A8988A;font-size:14px;">Voided / Cancelled Tickets</td>
                    <td align="right" style="padding:12px 0;color:${voidColor};font-size:14px;font-weight:bold;">${voidCount}</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 30px;border-top:1px solid #2C2018;color:#A8988A;font-size:11px;line-height:1.6;">
                Automated X-Read Report &bull; CantiLounge Hub POS &bull; 218 Urbiztondo St., Cantilan, Surigao del Sur
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
    await sendOwnerEmail(
      `CantiLounge daily X-Read — ${data.day}`,
      [
        `Business date: ${businessDate}`,
        `Gross Sales: PHP ${gross.toFixed(2)}`,
        `Cash: PHP ${cash.toFixed(2)}`,
        `GCash: PHP ${gcash.toFixed(2)}`,
        `Discounts Given: PHP ${discounts.toFixed(2)}`,
        `Total Orders: ${orders.length}`,
        `Voided / Cancelled Tickets: ${voidCount}`,
      ].join("\n"),
      html,
    );
    return { sent: true, orderCount: orders.length };
  });

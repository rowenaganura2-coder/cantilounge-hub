import { createFileRoute } from "@tanstack/react-router";
import { LiveOrderQueue } from "@/components/live-order-queue";
import { requireRouteRoles } from "@/lib/route-access";

export const Route = createFileRoute("/_authenticated/orders")({
  beforeLoad: ({ context }) =>
    requireRouteRoles(context.staff.roles, [
      "OWNER",
      "ADMIN",
      "MANAGER",
      "CASHIER",
      "BARISTA",
      "KITCHEN",
    ]),
  head: () => ({
    meta: [
      { title: "Order Queue — CantiLounge Hub" },
      { name: "description", content: "View active CantiLounge orders." },
    ],
  }),
  component: OrdersRoute,
});

function OrdersRoute() {
  const { staff } = Route.useRouteContext();
  return <LiveOrderQueue roles={staff.roles} />;
}

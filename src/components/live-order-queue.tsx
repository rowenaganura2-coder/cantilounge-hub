import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { mysql } from "@/integrations/mysql/client";
import type { Database } from "@/integrations/mysql/types";
import type { Role } from "@/lib/staff-auth";
import { Button } from "@/components/ui/button";

type QueueItem = Database["public"]["Functions"]["get_live_order_queue"]["Returns"][number];

export function LiveOrderQueue({ roles }: { roles: Role[] }) {
  const queryClient = useQueryClient();
  const canAdvanceAll = roles.some((role) => ["OWNER", "ADMIN", "MANAGER"].includes(role));
  const canSeeAllStations = canAdvanceAll || roles.includes("CASHIER");
  const stationRoles = roles.filter(
    (role): role is "BARISTA" | "KITCHEN" => role === "BARISTA" || role === "KITCHEN",
  );
  const { data, isPending, isError } = useQuery({
    queryKey: ["live-order-queue"],
    queryFn: async () => {
      const { data, error } = await mysql.rpc("get_live_order_queue");
      if (error) throw new Error(error.message);
      return data;
    },
    refetchInterval: 5000,
  });
  const [busyItem, setBusyItem] = useState<string | null>(null);

  const advance = async (item: QueueItem, status: "IN_PREP" | "READY") => {
    setBusyItem(item.item_id);
    try {
      const { error } = await mysql.rpc("mark_order_items_ready", {
        _item_ids: [item.item_id],
        _station: item.station,
        _status: status,
      });
      if (error) throw new Error(error.message);
      await queryClient.invalidateQueries({ queryKey: ["live-order-queue"] });
      toast.success(status === "IN_PREP" ? "Item marked in preparation" : "Item marked ready");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update order item");
    } finally {
      setBusyItem(null);
    }
  };

  const items = data ?? [];
  const visibleItems = canSeeAllStations
    ? items
    : items.filter((item) => stationRoles.includes(item.station));
  const groupedOrders = new Map<string, QueueItem[]>();
  for (const item of visibleItems) {
    const group = groupedOrders.get(item.order_id) ?? [];
    group.push(item);
    groupedOrders.set(item.order_id, group);
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(212,163,115,0.13),_transparent_36%),#1A120F] p-4 text-[#FAF0E6] sm:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl">
        <header className="mb-7">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.24em] text-[#D4A373]">
            Live orders
          </p>
          <h1 className="font-display text-4xl sm:text-5xl">
            {stationRoles.length && !canSeeAllStations
              ? `${stationRoles.join(" & ")} Queue`
              : "Order Queue"}
          </h1>
          <p className="mt-2 text-sm text-[#C8B6A6]">
            Active orders refresh automatically. Completed and cancelled tickets are not shown.
          </p>
        </header>
        {isError ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-400/25 p-4 text-sm text-rose-200"
          >
            Could not load the live order queue.
          </p>
        ) : isPending ? (
          <p className="text-sm text-[#C8B6A6]">Loading active orders…</p>
        ) : groupedOrders.size === 0 ? (
          <p className="rounded-2xl border border-[#3A261D] bg-[#1C120E]/90 p-8 text-center text-[#C8B6A6]">
            No active items in this queue.
          </p>
        ) : (
          <div className="space-y-4">
            {[...groupedOrders.entries()].map(([, orderItems]) => {
              const first = orderItems[0];
              if (!first) return null;
              return (
                <section
                  key={first.order_id}
                  className="rounded-2xl border border-[#3A261D] bg-[#1C120E]/90 p-4 sm:p-5"
                >
                  <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#442E24] pb-3">
                    <h2 className="font-display text-xl text-[#E9B988]">
                      Order #{first.order_number}
                    </h2>
                    <p className="text-xs text-[#A98D7D]">
                      {first.order_type.replace("_", " ")}
                      {first.table_number ? ` · Table ${first.table_number}` : ""}
                      {" · "}
                      {new Intl.DateTimeFormat("en-PH", {
                        timeZone: "Asia/Manila",
                        timeStyle: "short",
                      }).format(new Date(first.created_at))}
                    </p>
                  </header>
                  <ul className="space-y-2">
                    {orderItems.map((item) => {
                      const canAdvance = canAdvanceAll || stationRoles.includes(item.station);
                      return (
                        <li
                          key={item.item_id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#442E24] bg-[#120B09]/50 p-3"
                        >
                          <div>
                            <p className="font-semibold">
                              <span className="mr-2 font-mono text-[#E9B988]">
                                {item.quantity}×
                              </span>
                              {item.item_name}
                            </p>
                            <p aria-live="polite" className="mt-1 text-xs text-[#A98D7D]">
                              {item.station} · {item.item_status.replace("_", " ")}
                            </p>
                          </div>
                          {canAdvance && (
                            <Button
                              type="button"
                              disabled={busyItem === item.item_id}
                              onClick={() =>
                                void advance(
                                  item,
                                  item.item_status === "PENDING" ? "IN_PREP" : "READY",
                                )
                              }
                              className="bg-[#B85D19] text-white hover:bg-[#A34F15]"
                            >
                              {busyItem === item.item_id
                                ? "Saving…"
                                : item.item_status === "PENDING"
                                  ? "Start prep"
                                  : "Mark ready"}
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

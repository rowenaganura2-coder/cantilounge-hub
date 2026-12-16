import {
  createFileRoute,
  Outlet,
  redirect,
  Link,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ChartNoAxesCombined,
  ClipboardList,
  Clock,
  Coffee,
  Menu,
  LogOut,
  Package,
  ReceiptText,
  ShoppingBag,
  Users,
  Wifi,
  WifiOff,
  RefreshCw,
} from "lucide-react";
import { signOutStaff } from "@/integrations/mysql/auth.functions";
import { loadStaffSession, clearStaffSessionCache } from "@/lib/session";
import { startSyncListeners, useSync } from "@/lib/sync";
import { hasAny, peso, type Role } from "@/lib/staff-auth";
import {
  clearPosDraft,
  POS_DRAFT_UPDATED_EVENT,
  POS_FOCUS_ORDER_KEY,
  readActiveOrderSummary,
} from "@/lib/pos-draft";
import { CafeLogo } from "@/components/cafe-logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const staff = await loadStaffSession();
    if (!staff) throw redirect({ to: "/" });
    return { staff };
  },
  component: Shell,
});

const NAV: {
  to: "/pos" | "/inventory" | "/staff" | "/clock" | "/analytics" | "/orders" | "/audit-logs";
  label: string;
  icon: typeof Coffee;
  roles: Role[];
}[] = [
  { to: "/pos", label: "POS", icon: ShoppingBag, roles: ["OWNER", "ADMIN", "MANAGER", "CASHIER"] },
  {
    to: "/orders",
    label: "Orders",
    icon: ReceiptText,
    roles: ["OWNER", "ADMIN", "MANAGER", "CASHIER", "BARISTA", "KITCHEN"],
  },
  { to: "/analytics", label: "Income", icon: ChartNoAxesCombined, roles: ["OWNER", "ADMIN"] },
  { to: "/audit-logs", label: "Audit", icon: ClipboardList, roles: ["OWNER", "ADMIN"] },
  {
    to: "/inventory",
    label: "Stock",
    icon: Package,
    roles: ["OWNER", "ADMIN", "MANAGER", "CASHIER", "BARISTA", "KITCHEN"],
  },
  { to: "/staff", label: "Staff & Roles", icon: Users, roles: ["OWNER", "ADMIN"] },
  {
    to: "/clock",
    label: "Clock",
    icon: Clock,
    roles: ["OWNER", "ADMIN", "MANAGER", "CASHIER", "BARISTA", "KITCHEN"],
  },
];

function navigationLabel(item: (typeof NAV)[number], roles: Role[]) {
  if (
    item.to === "/inventory" &&
    !roles.some((role) => role === "OWNER" || role === "ADMIN" || role === "MANAGER")
  ) {
    return "Menu";
  }
  return item.label;
}

function Shell() {
  const { staff } = Route.useRouteContext();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const qc = useQueryClient();
  const { online, pending, syncing, flush } = useSync();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState(readActiveOrderSummary);
  const [clockPromptOpen, setClockPromptOpen] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem("cl-clock-in-prompt") !== "true") return;
    sessionStorage.removeItem("cl-clock-in-prompt");
    setClockPromptOpen(true);
  }, []);
  useEffect(() => startSyncListeners(), []);
  useEffect(() => {
    const refreshActiveOrder = () => setActiveOrder(readActiveOrderSummary());
    window.addEventListener(POS_DRAFT_UPDATED_EVENT, refreshActiveOrder);
    return () => window.removeEventListener(POS_DRAFT_UPDATED_EVENT, refreshActiveOrder);
  }, []);

  const signOut = async () => {
    clearPosDraft();
    await qc.cancelQueries();
    qc.clear();
    clearStaffSessionCache();
    await signOutStaff();
    navigate({ to: "/", replace: true });
  };

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-[#100A08]/90 sm:flex-row">
      <header className="sticky top-0 z-40 flex h-[calc(3rem+env(safe-area-inset-top))] w-full items-center justify-between border-b border-[#2D1B14] bg-[#100A08]/95 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <div className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#1B120F] ring-1 ring-[#4A3831]">
            <CafeLogo className="size-7 object-cover" />
          </div>
          <span className="truncate font-display text-sm text-[#FAF0E6]">CantiLounge Hub</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open navigation menu"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(true)}
          className="size-10 text-[#FAF0E6]"
        >
          <Menu className="size-5" />
        </Button>
      </header>
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent
          side="left"
          className="w-[min(18rem,85vw)] border-[#2D1B14] bg-[#100A08] p-5 text-[#FAF0E6] sm:hidden"
        >
          <SheetTitle className="mb-6 flex items-center gap-3 pr-8 font-display text-xl">
            <CafeLogo className="size-10 rounded-lg object-cover" />
            CantiLounge Hub
          </SheetTitle>
          <nav className="flex flex-col gap-2">
            {NAV.filter((item) => hasAny(staff.roles, item.roles)).map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#C8B6A6] transition hover:bg-sidebar-accent hover:text-[#FAF0E6]"
                activeProps={{
                  className: "bg-sidebar-accent text-sidebar-primary font-semibold",
                }}
              >
                <item.icon className="size-5 shrink-0" />
                {navigationLabel(item, staff.roles)}
              </Link>
            ))}
          </nav>
          <div className="absolute inset-x-5 bottom-5 space-y-4 border-t border-[#2D1B14] pt-4">
            <button
              onClick={() => void flush()}
              title={online ? "Online" : "Offline — orders are saved on this device"}
              className={`flex min-h-10 items-center gap-3 text-sm ${online ? "text-success" : "text-warning"}`}
            >
              {syncing ? (
                <RefreshCw className="size-4 animate-spin" />
              ) : online ? (
                <Wifi className="size-4" />
              ) : (
                <WifiOff className="size-4" />
              )}
              {pending > 0 ? `${pending} queued` : online ? "Online" : "Offline"}
            </button>
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-sm text-[#C8B6A6]">{staff.fullName}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void signOut()}
                className="shrink-0 text-[#C8B6A6] hover:text-destructive"
              >
                <LogOut className="mr-2 size-4" />
                Sign out
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
      <aside className="sticky top-0 hidden h-screen w-20 shrink-0 flex-col items-center gap-2 border-r border-[#2D1B14] bg-[#100A08]/90 py-4 backdrop-blur-md sm:flex">
        <div className="mb-4 overflow-hidden rounded-xl bg-[#1B120F] shadow-glow ring-1 ring-[#4A3831]">
          <CafeLogo className="size-11 object-cover" />
        </div>
        {NAV.filter((n) => hasAny(staff.roles, n.roles)).map((n) => (
          <Link
            key={n.to}
            to={n.to}
            className="flex w-16 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center text-[11px] font-medium leading-tight text-sidebar-foreground/70 transition hover:bg-sidebar-accent"
            activeProps={{ className: "bg-sidebar-accent text-sidebar-primary" }}
          >
            <n.icon className="size-5" />
            <span className="leading-tight">{navigationLabel(n, staff.roles)}</span>
          </Link>
        ))}
        <div className="mt-auto flex flex-col items-center gap-3">
          <button
            onClick={() => flush()}
            title={online ? "Online" : "Offline — orders are saved on this device"}
            className={`flex w-16 flex-col items-center gap-1 rounded-xl py-2 text-[10px] ${online ? "text-success" : "text-warning"}`}
          >
            {syncing ? (
              <RefreshCw className="size-4 animate-spin" />
            ) : online ? (
              <Wifi className="size-4" />
            ) : (
              <WifiOff className="size-4" />
            )}
            {pending > 0 ? `${pending} queued` : online ? "Online" : "Offline"}
          </button>
          <div
            className="grid size-10 place-items-center rounded-full bg-secondary font-display text-crema"
            title={staff.fullName}
          >
            {staff.fullName.charAt(0)}
          </div>
          <button
            onClick={signOut}
            className="text-muted-foreground hover:text-destructive"
            title="Sign out"
          >
            <LogOut className="size-5" />
          </button>
        </div>
      </aside>
      <main
        className={`min-w-0 flex-1 ${activeOrder && pathname !== "/pos" ? "pb-20 sm:pb-0" : ""}`}
      >
        <Outlet />
      </main>
      <Dialog open={clockPromptOpen} onOpenChange={setClockPromptOpen}>
        <DialogContent className="border-[#4A3831] bg-[#1C120E] text-[#FAF0E6]">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Ready to start your shift?</DialogTitle>
            <DialogDescription className="text-[#C8B6A6]">
              Verify your face at the time clock to record your attendance.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setClockPromptOpen(false)}
              className="text-[#C8B6A6] hover:text-[#FAF0E6]"
            >
              Not now
            </Button>
            <Button
              onClick={() => {
                setClockPromptOpen(false);
                navigate({ to: "/clock" });
              }}
              className="bg-[#B85D19] text-white hover:bg-[#A34F15]"
            >
              Open time clock
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {activeOrder && pathname !== "/pos" && (
        <button
          type="button"
          onClick={() => {
            sessionStorage.setItem(POS_FOCUS_ORDER_KEY, "true");
            navigate({ to: "/pos" });
          }}
          className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 flex min-h-14 items-center justify-between rounded-2xl border border-[#D4A373]/60 bg-[#1A110D]/95 px-4 text-[#FAF0E6] shadow-[0_12px_40px_rgba(0,0,0,0.45)] backdrop-blur-lg sm:hidden"
          aria-label={`Return to order with ${activeOrder.itemCount} items, ${peso(activeOrder.total)}`}
        >
          <span className="text-sm font-semibold">
            {activeOrder.itemCount} item{activeOrder.itemCount === 1 ? "" : "s"}
          </span>
          <span className="font-mono text-base font-bold text-[#E9B988]">
            {peso(activeOrder.total)}
          </span>
          <span className="rounded-xl bg-[#D4A373] px-3 py-2 text-xs font-bold text-[#1A120F]">
            View order
          </span>
        </button>
      )}
    </div>
  );
}

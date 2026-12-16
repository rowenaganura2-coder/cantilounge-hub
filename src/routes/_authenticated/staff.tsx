import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Clock, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { mysql } from "@/integrations/mysql/client";
import {
  createStaff,
  archiveStaff,
  restoreArchivedStaff,
  resetStaffPin,
  setStaffActive,
  updateStaffRoles,
} from "@/lib/staff.functions";
import { recordAdminPinOverride } from "@/lib/attendance.functions";
import { ROLES, type Role, peso } from "@/lib/staff-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { requireRouteRoles } from "@/lib/route-access";

export const Route = createFileRoute("/_authenticated/staff")({
  beforeLoad: ({ context }) => requireRouteRoles(context.staff.roles, ["OWNER", "ADMIN"]),
  head: () => ({
    meta: [
      { title: "Staff — CantiLounge Hub" },
      { name: "description", content: "Manage Cantilounge staff accounts, roles, PINs and rates." },
      { property: "og:title", content: "Staff — CantiLounge Hub" },
      { property: "og:description", content: "Team roster and access roles." },
    ],
  }),
  component: StaffPage,
});

function StaffPage() {
  const qc = useQueryClient();
  const create = useServerFn(createStaff);
  const resetPin = useServerFn(resetStaffPin);
  const updateRoles = useServerFn(updateStaffRoles);
  const changeActive = useServerFn(setStaffActive);
  const archive = useServerFn(archiveStaff);
  const restore = useServerFn(restoreArchivedStaff);
  const forceClockOut = useServerFn(recordAdminPinOverride);
  const staffQuery = useQuery({
    queryKey: ["staff"],
    queryFn: async () => {
      const { data, error } = await mysql
        .from("staff_profiles")
        .select("id, full_name, hourly_rate, is_active, archived_at, user_roles(role)")
        .order("full_name");
      if (error) throw error;
      return data;
    },
  });
  const activeShifts = useQuery({
    queryKey: ["active-staff-shifts"],
    queryFn: async () => {
      const { data, error } = await mysql
        .from("attendance_logs")
        .select("user_id, clock_in")
        .is("clock_out", null);
      if (error) throw error;
      return data;
    },
  });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; roles: Role[] } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; name: string } | null>(null);
  const [forceClockOutTarget, setForceClockOutTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [adminPin, setAdminPin] = useState("");
  const [breakMinutes, setBreakMinutes] = useState("0");
  const [showArchived, setShowArchived] = useState(false);
  const [f, setF] = useState({
    fullName: "",
    pin: "",
    hourlyRate: "80",
    isActive: true,
    roles: ["CASHIER"] as Role[],
  });

  const submit = async () => {
    setBusy(true);
    try {
      await create({ data: { ...f, hourlyRate: Number(f.hourlyRate) } });
      toast.success(`${f.fullName} added`);
      setOpen(false);
      setF({
        fullName: "",
        pin: "",
        hourlyRate: "80",
        isActive: true,
        roles: ["CASHIER"],
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["staff"] }),
        qc.invalidateQueries({ queryKey: ["login-staff"] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (id: string, v: boolean) => {
    try {
      await changeActive({ data: { userId: id, isActive: v } });
      toast.success(v ? "Staff account activated" : "Staff account deactivated");
      await qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update staff account");
    }
  };

  const saveRoles = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await updateRoles({ data: { userId: editing.id, roles: editing.roles } });
      toast.success(`${editing.name}'s roles updated`);
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update staff roles");
    } finally {
      setBusy(false);
    }
  };

  const doReset = async (id: string, name: string) => {
    const pin = window.prompt(`New 4–6 digit PIN for ${name}`);
    if (!pin) return;
    try {
      await resetPin({ data: { userId: id, pin } });
      toast.success("PIN updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setBusy(true);
    try {
      await archive({ data: { userId: archiveTarget.id } });
      toast.success(`${archiveTarget.name} deleted; records have been preserved`);
      setArchiveTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["staff"] }),
        qc.invalidateQueries({ queryKey: ["login-staff"] }),
        qc.invalidateQueries({ queryKey: ["clock-override-staff"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete staff account");
    } finally {
      setBusy(false);
    }
  };

  const restoreStaff = async (id: string, name: string) => {
    setBusy(true);
    try {
      await restore({ data: { userId: id } });
      toast.success(`${name} restored`);
      await qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not restore staff account");
    } finally {
      setBusy(false);
    }
  };

  const submitForceClockOut = async () => {
    if (!forceClockOutTarget) return;
    if (!/^\d{4,6}$/.test(adminPin)) {
      toast.error("Enter your 4–6 digit admin PIN.");
      return;
    }
    const breakValue = Number(breakMinutes);
    if (!Number.isInteger(breakValue) || breakValue < 0 || breakValue > 240) {
      toast.error("Break minutes must be between 0 and 240.");
      return;
    }
    setBusy(true);
    try {
      const result = await forceClockOut({
        data: {
          targetUserId: forceClockOutTarget.id,
          adminPin,
          action: "CLOCK_OUT",
          breakMinutes: breakValue,
        },
      });
      toast.success(`${result.fullName} was clocked out by an admin.`);
      setAdminPin("");
      setForceClockOutTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["active-staff-shifts"] }),
        qc.invalidateQueries({ queryKey: ["attendance"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not force clock out.");
    } finally {
      setBusy(false);
    }
  };

  const visibleStaff = (staffQuery.data ?? []).filter(
    (staff) => Boolean(staff.archived_at) === showArchived,
  );
  const staffErrorMessage =
    staffQuery.error instanceof Error
      ? staffQuery.error.message
      : typeof staffQuery.error === "object" &&
          staffQuery.error !== null &&
          "message" in staffQuery.error
        ? String(staffQuery.error.message)
        : String(staffQuery.error ?? "");
  const archiveMigrationMissing =
    /archived_at/i.test(staffErrorMessage) &&
    /(unknown|column|does not exist|not found)/i.test(staffErrorMessage);

  return (
    <div className="min-w-0 p-4 sm:p-6">
      <div className="mb-6 flex flex-col items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl leading-tight sm:text-3xl">Staff &amp; Roles Management</h1>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="outline" onClick={() => setShowArchived((value) => !value)}>
            {showArchived ? "Show current staff" : "Show deleted staff"}
          </Button>
          {!showArchived && (
            <Button onClick={() => setOpen(true)} className="w-full sm:w-auto">
              <Plus />
              Add staff
            </Button>
          )}
        </div>
      </div>
      {activeShifts.isError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Could not load active shifts:{" "}
          {activeShifts.error instanceof Error ? activeShifts.error.message : "Unknown error"}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {staffQuery.isPending ? (
          <p className="text-sm text-muted-foreground">Loading staff accounts…</p>
        ) : staffQuery.isError ? (
          <div role="alert" className="col-span-full rounded-xl border border-destructive/40 p-4">
            <p className="font-semibold">Could not load staff accounts.</p>
            <p className="mt-1 text-sm text-muted-foreground">{staffErrorMessage}</p>
            {archiveMigrationMissing && (
              <p className="mt-2 text-sm text-muted-foreground">
                Apply migrations/20261216_archive_staff.sql to the production database, then retry.
              </p>
            )}
            <Button
              variant="outline"
              className="mt-3"
              onClick={() => void staffQuery.refetch()}
            >
              Try again
            </Button>
          </div>
        ) : visibleStaff.length === 0 ? (
          <p className="col-span-full text-sm text-muted-foreground">
            {showArchived ? "No deleted staff accounts." : "No staff accounts found."}
          </p>
        ) : visibleStaff.map((s) => (
          <div
            key={s.id}
            className={`rounded-2xl border bg-card p-4 sm:p-5 ${s.is_active ? "" : "opacity-50"}`}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="grid size-11 place-items-center rounded-full bg-secondary font-display text-lg text-crema">
                  {s.full_name.charAt(0)}
                </div>
                <div>
                  <div className="font-semibold">{s.full_name}</div>
                  <div className="text-xs text-muted-foreground">{peso(s.hourly_rate)}/hr</div>
                  {!s.is_active && <div className="mt-1 text-xs text-amber-300">Inactive</div>}
                </div>
              </div>
              {!showArchived && (
                <Switch
                  checked={Boolean(s.is_active)}
                  aria-label={`${s.is_active ? "Deactivate" : "Activate"} ${s.full_name}`}
                  onCheckedChange={(v) => setActive(s.id, v)}
                />
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {(s.user_roles ?? []).map((r) => (
                <span
                  key={r.role}
                  className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary"
                >
                  {r.role}
                </span>
              ))}
            </div>
            {!showArchived && activeShifts.data?.some((shift) => shift.user_id === s.id) && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
                <span className="flex items-center gap-2 text-xs text-amber-200">
                  <Clock className="size-4" />
                  Currently clocked in
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setAdminPin("");
                    setBreakMinutes("0");
                    setForceClockOutTarget({ id: s.id, name: s.full_name });
                  }}
                  className="border-amber-500/40 text-amber-100 hover:bg-amber-500/10"
                >
                  Force clock out
                </Button>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {showArchived ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void restoreStaff(s.id, s.full_name)}
                >
                  <RotateCcw className="mr-2 size-4" />
                  Restore
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setEditing({
                        id: s.id,
                        name: s.full_name,
                        roles: (s.user_roles ?? []).map((role) => role.role as Role),
                      })
                    }
                  >
                    Edit roles
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => doReset(s.id, s.full_name)}>
                    Reset PIN
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setArchiveTarget({ id: s.id, name: s.full_name })}
                  >
                    <Trash2 className="mr-2 size-4" />
                    Delete
                  </Button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <Dialog
        open={Boolean(archiveTarget)}
        onOpenChange={(isOpen) => !isOpen && setArchiveTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {archiveTarget?.name}?</DialogTitle>
            <DialogDescription>
              This removes their access to sign in. Attendance and order history will be preserved,
              and you can restore the account later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setArchiveTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void confirmArchive()}>
              {busy && <Loader2 className="animate-spin" />}
              Delete staff
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(forceClockOutTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen && !busy) {
            setForceClockOutTarget(null);
            setAdminPin("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Force clock out {forceClockOutTarget?.name}?</DialogTitle>
            <DialogDescription>
              This records an audited admin clock-out. Enter your admin PIN to confirm.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="force-clock-out-pin">Admin PIN</Label>
              <Input
                id="force-clock-out-pin"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                maxLength={6}
                value={adminPin}
                onChange={(event) =>
                  setAdminPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
              />
            </div>
            <div>
              <Label htmlFor="force-clock-out-break">Break minutes</Label>
              <Input
                id="force-clock-out-break"
                type="number"
                min={0}
                max={240}
                step={1}
                value={breakMinutes}
                onChange={(event) => setBreakMinutes(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setForceClockOutTarget(null);
                setAdminPin("");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy || !/^\d{4,6}$/.test(adminPin)}
              onClick={() => void submitForceClockOut()}
            >
              {busy && <Loader2 className="animate-spin" />}
              Confirm clock out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add staff member</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Full name</Label>
              <Input
                value={f.fullName}
                onChange={(e) => setF({ ...f, fullName: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>PIN</Label>
                <Input
                  type="password"
                  inputMode="numeric"
                  value={f.pin}
                  onChange={(e) =>
                    setF({ ...f, pin: e.target.value.replace(/\D/g, "").slice(0, 6) })
                  }
                />
              </div>
              <div>
                <Label>₱ / hour</Label>
                <Input
                  type="number"
                  value={f.hourlyRate}
                  onChange={(e) => setF({ ...f, hourlyRate: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label>Roles</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {ROLES.map((r) => {
                  const on = f.roles.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        setF({ ...f, roles: on ? f.roles.filter((x) => x !== r) : [...f.roles, r] })
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : ""}`}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
              Active account
              <Switch
                checked={f.isActive}
                onCheckedChange={(isActive) => setF({ ...f, isActive })}
              />
            </label>
            <Button
              className="w-full"
              disabled={busy || !f.fullName || f.pin.length < 4 || !f.roles.length}
              onClick={submit}
            >
              {busy && <Loader2 className="animate-spin" />}Create account
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(editing)} onOpenChange={(isOpen) => !isOpen && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit roles for {editing?.name}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {ROLES.map((role) => {
              const selected = editing?.roles.includes(role) ?? false;
              return (
                <button
                  key={role}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    setEditing((current) =>
                      current
                        ? {
                            ...current,
                            roles: selected
                              ? current.roles.filter((item) => item !== role)
                              : [...current.roles, role],
                          }
                        : current,
                    )
                  }
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${selected ? "border-primary bg-primary text-primary-foreground" : ""}`}
                >
                  {role}
                </button>
              );
            })}
          </div>
          <Button
            disabled={busy || !editing?.roles.length}
            onClick={() => void saveRoles()}
            className="w-full"
          >
            {busy && <Loader2 className="animate-spin" />}Save roles
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

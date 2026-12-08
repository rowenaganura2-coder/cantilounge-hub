import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { registerStaff } from "@/lib/staff.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CafeLogo } from "@/components/cafe-logo";

export const Route = createFileRoute("/signup")({
  head: () => ({
    meta: [
      { title: "Staff Sign Up — CantiLounge Hub" },
      { name: "description", content: "Request a CantiLounge staff account." },
    ],
  }),
  component: SignupPage,
});

function SignupPage() {
  const navigate = useNavigate();
  const register = useServerFn(registerStaff);
  const [fullName, setFullName] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pin !== confirmPin) {
      toast.error("PINs do not match.");
      return;
    }

    setBusy(true);
    try {
      await register({ data: { fullName, pin } });
      toast.success("Signup submitted. An OWNER or ADMIN must approve your account before you can sign in.");
      navigate({ to: "/" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit staff signup.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#1A120F] text-[#F5EBE0]">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: "url('/cafe-interior.jpg')" }}
      />
      <div aria-hidden="true" className="absolute inset-0 bg-[#1A120F]/75" />
      <div className="relative z-10 mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-6 sm:px-6 sm:py-10">
        <header className="mb-8 flex items-center gap-3">
          <div className="overflow-hidden rounded-xl bg-primary shadow-glow">
            <CafeLogo className="size-11 object-cover" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">CantiLounge Hub</h1>
            <p className="text-sm text-muted-foreground">Staff registration</p>
          </div>
        </header>

        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="text-2xl font-semibold">Request a staff account</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            New accounts start as inactive CASHIER profiles. An OWNER or ADMIN must approve the
            account before it can sign in.
          </p>

          <form className="mt-6 space-y-4" onSubmit={submit}>
            <div>
              <Label htmlFor="staff-full-name">Full name</Label>
              <Input
                id="staff-full-name"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="staff-pin">PIN (4–6 digits)</Label>
              <Input
                id="staff-pin"
                required
                inputMode="numeric"
                type="password"
                autoComplete="new-password"
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </div>
            <div>
              <Label htmlFor="staff-confirm-pin">Confirm PIN</Label>
              <Input
                id="staff-confirm-pin"
                required
                inputMode="numeric"
                type="password"
                autoComplete="new-password"
                value={confirmPin}
                onChange={(event) =>
                  setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
              />
            </div>
            <Button className="w-full" disabled={busy || fullName.trim().length < 2 || pin.length < 4 || pin !== confirmPin}>
              {busy && <Loader2 className="animate-spin" />}
              Submit signup request
            </Button>
          </form>

          <button
            type="button"
            className="mt-5 text-sm text-muted-foreground hover:text-foreground"
            onClick={() => navigate({ to: "/" })}
          >
            Already have an account? Sign in
          </button>
        </section>
      </div>
    </div>
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Brain,
  BedDouble,
  CalendarDays,
  ClipboardPlus,
  ClipboardList,
  CreditCard,
  FileHeart,
  FlaskConical,
  HeartPulse,
  History,
  Home,
  LogOut,
  Menu,
  Mic,
  Pill,
  QrCode,
  Stethoscope,
  TrendingUp,
  Users,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { useStore } from "@/lib/store";
import type { Role } from "@/lib/types";
import { Avatar } from "@/components/ui/primitives";
import { Button } from "@/components/ui/primitives";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Role[];
}

const NAV: NavItem[] = [
  { href: "/patient", label: "Overview", icon: Home, roles: ["patient"] },
  { href: "/patient/symptoms", label: "Symptom check", icon: Mic, roles: ["patient"] },
  { href: "/patient/appointments", label: "Appointments", icon: CalendarDays, roles: ["patient"] },
  { href: "/patient/records", label: "Health records", icon: FileHeart, roles: ["patient"] },
  { href: "/patient/recovery", label: "Recovery tracker", icon: HeartPulse, roles: ["patient"] },
  { href: "/patient/abha", label: "ABHA & ABDM", icon: QrCode, roles: ["patient"] },
  { href: "/patient/billing", label: "Billing", icon: Wallet, roles: ["patient"] },
  { href: "/patient/profile", label: "Profile", icon: UserRound, roles: ["patient"] },

  { href: "/doctor", label: "Overview", icon: Home, roles: ["doctor"] },
  { href: "/doctor/patients", label: "Patients", icon: Users, roles: ["doctor"] },
  { href: "/doctor/schedule", label: "Schedule", icon: CalendarDays, roles: ["doctor"] },
  { href: "/admin/triage", label: "Triage review", icon: ClipboardList, roles: ["admin", "doctor"] },

  { href: "/admin", label: "Overview", icon: Home, roles: ["admin"] },
  { href: "/admin/patients", label: "Patients", icon: Users, roles: ["admin"] },
  { href: "/admin/appointments", label: "Appointments", icon: CalendarDays, roles: ["admin"] },
  { href: "/admin/staff", label: "Staff & doctors", icon: Stethoscope, roles: ["admin"] },
  { href: "/admin/diseases", label: "Disease KB & ML", icon: Brain, roles: ["admin"] },
  { href: "/admin/forecasting", label: "Forecasting", icon: TrendingUp, roles: ["admin"] },
  { href: "/emergency", label: "Emergency Center", icon: AlertTriangle, roles: ["admin"] },
  { href: "/beds", label: "Bed management", icon: BedDouble, roles: ["admin"] },
  { href: "/admin/wards", label: "Wards", icon: ClipboardPlus, roles: ["admin"] },
  { href: "/admin/billing", label: "Billing", icon: CreditCard, roles: ["admin"] },
  { href: "/admin/labs", label: "Laboratory", icon: FlaskConical, roles: ["admin"] },

  { href: "/pharmacy", label: "Pharmacy", icon: Pill, roles: ["admin", "pharmacy"] },
  { href: "/lab", label: "Laboratory", icon: FlaskConical, roles: ["admin", "lab"] },
  { href: "/ai", label: "AI Insights", icon: Brain, roles: ["admin", "doctor", "patient"] },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}

function AppShell({ children }: { children: React.ReactNode }) {
  const session = useStore((s) => s.session);
  const bootState = useStore((s) => s.bootState);
  const bootError = useStore((s) => s.bootError);
  const logout = useStore((s) => s.logout);
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const pathname = usePathname();

  React.useEffect(() => {
    useStore.getState().boot();
  }, []);

  // Guard both auth and role/path mismatch; preserve the deep link across
  // the login bounce via ?next=.
  const role = session?.role;
  const pathAllowed = React.useMemo(() => {
    const allowed = NAV.filter((n) => n.roles.includes(role ?? "patient"));
    return allowed.some((n) => pathname === n.href || pathname.startsWith(n.href + "/"));
  }, [role, pathname]);

  React.useEffect(() => {
    // "signed-out" must redirect too — otherwise a dead/expired session cookie
    // (e.g. after logout or an expired login) leaves this page stuck on the
    // splash forever instead of sending the user to the login screen.
    if (bootState !== "ready" && bootState !== "error" && bootState !== "signed-out") return;
    if (!session) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    } else if (!pathAllowed) {
      router.replace(`/${session.role}`);
    }
  }, [bootState, session, pathAllowed, pathname, router]);

  React.useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  if (bootState === "error") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
          <HeartPulseMark className="size-10 text-primary" />
          <div className="space-y-1">
            <p className="font-semibold">Can&apos;t reach CarePulse</p>
            <p className="text-sm text-muted-foreground">{bootError}</p>
          </div>
          <Button variant="outline" onClick={() => { useStore.setState({ bootState: "idle" }); useStore.getState().boot(); }}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (bootState !== "ready" || !session || !pathAllowed) {
    // Splash also covers the role-mismatch case: children must never render
    // for a session whose role can't access this path (e.g. a doctor deep
    // link opened by an admin) — the effect above is redirecting right now.
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <HeartPulseMark className="size-10 animate-pulse-soft text-primary" />
          <p className="text-sm text-muted-foreground">Loading CarePulse…</p>
        </div>
      </div>
    );
  }

  const items = NAV.filter((n) => n.roles.includes(session.role));
  const isPatient = session.role === "patient";

  return (
    <div className="min-h-dvh bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-border bg-card lg:flex">
        <SidebarContent items={items} pathname={pathname} role={session.role} />
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-fade-in"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col border-r bg-card shadow-lift">
            <button
              className="absolute right-3 top-3 rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
            >
              <X className="size-5" />
            </button>
            <SidebarContent items={items} pathname={pathname} role={session.role} />
          </aside>
        </div>
      )}

      {/* Main column — offset for the fixed sidebar at lg+ for every role */}
      <div className="flex min-h-dvh flex-col lg:pl-64">
        {/* Topbar */}
        <header
          className={cn(
            "sticky top-0 z-30 flex h-16 items-center gap-3 border-b glass px-4 sm:px-6",
            isPatient && "lg:px-10"
          )}
        >
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </Button>
          <div className="lg:hidden">
            <Brand />
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <OnCallPill role={session.role} />
            <ThemeToggle />
            <div className="mx-1 hidden h-6 w-px bg-border sm:block" />
            <div className="flex items-center gap-2.5">
              <Avatar name={session.name} className="size-9" />
              <div className="hidden leading-tight sm:block">
                <p className="text-sm font-semibold">{session.name}</p>
                <p className="text-xs capitalize text-muted-foreground">{session.role}</p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => {
                logout();
                router.replace("/login");
              }}
            >
              <LogOut className="size-5" />
            </Button>
          </div>
        </header>

        {session.role === "admin" && <LegacyImportBanner />}

        <main className={cn("px-4 py-6 sm:px-6 lg:px-10", isPatient && "pb-24 lg:pb-6")}>
          <div className="mx-auto w-full max-w-6xl animate-fade-up">{children}</div>
        </main>

        <footer className="border-t border-border/60 px-6 py-4 text-[11px] text-muted-foreground sm:px-10">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-1">
            <span>© 2026 CarePulse Health Systems</span>
            <a href="/privacy" className="underline underline-offset-2 hover:text-foreground">Privacy Policy</a>
            <a href="/terms" className="underline underline-offset-2 hover:text-foreground">Terms</a>
            <span className="ml-auto">Decision-support features are not a diagnosis.</span>
          </div>
        </footer>
      </div>

      {/* Patient mobile bottom nav */}
      {isPatient && <BottomNav pathname={pathname} />}
    </div>
  );
}

function SidebarContent({
  items,
  pathname,
  role,
}: {
  items: NavItem[];
  pathname: string;
  role: Role;
}) {
  const roleTag = role === "admin" ? "Admin Console" : role === "doctor" ? "Clinician Workspace" : role === "pharmacy" ? "Pharmacy — Dispensary" : role === "lab" ? "Laboratory — Processing" : "Patient Portal";
  return (
    <>
      <div className="flex h-16 items-center px-5 border-b border-border/60">
        <Brand />
      </div>
      <div className="px-5 py-2.5 border-b border-border/60 bg-muted/30">
        <p className="uppercase text-[10px] font-semibold tracking-widest text-muted-foreground">{roleTag}</p>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3 scrollbar-thin">
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-3 rounded-xs px-3 py-2 text-xs font-semibold uppercase tracking-wider transition-colors border-l-2",
                active
                  ? "border-primary bg-secondary/80 text-primary"
                  : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              <item.icon className={cn("size-4 shrink-0 transition-transform group-hover:scale-105")} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-border px-5 py-3 text-[11px] font-serif text-muted-foreground">
        CarePulse · Hospital Operations
      </div>
    </>
  );
}

function BottomNav({ pathname }: { pathname: string }) {
  const items = NAV.filter((n) => n.roles.includes("patient")).filter((n) =>
    ["/patient", "/patient/appointments", "/patient/records", "/patient/recovery", "/patient/billing"].includes(n.href)
  );
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      {items.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex flex-1 flex-col items-center gap-1 py-2 text-[10px] font-semibold uppercase tracking-wider border-t-2",
              active ? "border-primary text-primary" : "border-transparent text-muted-foreground"
            )}
          >
            <item.icon className="size-4" />
            {item.label.split(" ")[0]}
          </Link>
        );
      })}
    </nav>
  );
}

function LegacyImportBanner() {
  const snapshot = useStore((s) => s.legacySnapshot);
  const importedOn = useStore((s) => s.legacyImportedOn);
  const importLegacy = useStore((s) => s.importLegacySnapshot);
  const dismissLegacy = useStore((s) => s.dismissLegacySnapshot);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  if (!snapshot) return null;

  const n = (key: string) => (Array.isArray((snapshot as Record<string, unknown>)[key]) ? ((snapshot as Record<string, unknown>)[key] as unknown[]).length : 0);

  return (
    <div className="border-b border-warning/30 bg-warning/10 px-4 py-2.5 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-warning">Found saved local data</p>
          <p className="text-xs text-muted-foreground">
            {err ?? (
              <>
                {n("accounts")} account(s), {n("doctors")} doctor(s), {n("patients")} patient(s),{" "}
                {n("appointments")} appointment(s) and more.
                {importedOn ? " (Previously imported.)" : ""} Import into shared database?
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="sm"
            variant="default"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              const res = await importLegacy();
              if (!res.ok) {
                setErr(res.error ?? "Import failed.");
                setBusy(false);
              }
            }}
          >
            {busy ? "Importing…" : "Import"}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={dismissLegacy}>
            Discard
          </Button>
        </div>
      </div>
    </div>
  );
}

function OnCallPill({ role }: { role: Role }) {
  const doctors = useStore((s) => s.doctors);
  if (role !== "admin") return null;
  const onCall = doctors.filter((d) => d.onCall).length;
  return (
    <span className="mr-1 hidden items-center gap-1.5 rounded-sm border border-success/30 bg-success/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-success md:inline-flex">
      <span className="size-1.5 rounded-full bg-success" />
      {onCall} on call
    </span>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="CarePulse home">
      <HeartPulseMark className="size-6 text-primary" />
      <div className="flex flex-col">
        <span className="font-serif text-xl font-normal tracking-tight leading-none text-foreground">CarePulse</span>
        <span className="text-[9px] font-semibold uppercase tracking-widest text-muted-foreground mt-0.5">Clinical Operations</span>
      </div>
    </Link>
  );
}

function HeartPulseMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path
        d="M12 21s-7.5-4.7-9.5-9.2C.9 8 2.6 4.5 6 4.1c2-.3 3.9.7 6 3 2.1-2.3 4-3.3 6-3 3.4.4 5.1 3.9 3.5 7.7C19.5 16.3 12 21 12 21z"
        fill="currentColor"
        opacity=".2"
      />
      <path
        d="M2.5 11.5h4l1.7-3.4 2.6 6.4 2.4-4.6 1.4 2.6h6.9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}


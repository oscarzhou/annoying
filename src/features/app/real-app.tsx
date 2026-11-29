"use client";

import { Bell, Home, Lightbulb, LogOut, Plus, ReceiptText, Settings, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast, Toaster } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { authClient } from "@/lib/auth-client";
import { HouseholdSelector, type HouseholdOption } from "./household-selector";

export type AppContext = {
  user: { id: string; name: string; email: string };
  active: HouseholdOption & { timezone: string };
  households: HouseholdOption[];
  members: Array<{ id: string; name: string; email: string; role: "owner" | "member" }>;
  invitations: Array<{ id: string; expiresAt: string; revokedAt: string | null; consumedAt: string | null }>;
};

const nav = [
  { href: "/", label: "Home", icon: Home },
  { href: "/activity", label: "Activity", icon: ReceiptText },
  { href: "/insights", label: "Insights", icon: Lightbulb },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function RealApp({ context }: { context: AppContext }) {
  const pathname = usePathname();
  const capture = "/capture";

  return (
    <div className="min-h-dvh overflow-x-hidden bg-background pb-24 md:pb-0 md:pl-24">
      <aside className="fixed inset-y-0 left-0 hidden w-24 flex-col items-center border-r bg-card py-5 md:flex">
        <div className="font-display mb-8 flex size-11 items-center justify-center rounded-lg border bg-background text-lg font-semibold text-primary">a.</div>
        <nav className="flex w-full flex-1 flex-col gap-2" aria-label="Primary navigation">
          {nav.map((item) => <NavItem key={item.href} {...item} active={pathname === item.href} />)}
        </nav>
        <Button size="icon" asChild className="size-12"><Link href={capture} aria-label="Capture expense"><Plus /></Link></Button>
      </aside>

      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 md:px-8">
          <p className="font-display text-xl font-semibold" translate="no">annoying<span className="text-primary">.</span></p>
          <Separator orientation="vertical" className="h-5" />
          <HouseholdSelector active={context.active} households={context.households} />
          <Button variant="ghost" size="icon" aria-label="Notifications"><Bell /></Button>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-5 md:px-8 md:py-8">
        {pathname === "/settings" ? <SettingsPage context={context} /> : <EmptyFinancePage pathname={pathname} household={context.active.name} />}
      </main>

      <nav aria-label="Primary navigation" className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/96 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        <div className="mx-auto grid h-[4.75rem] max-w-lg grid-cols-5 items-center px-2">
          {nav.slice(0, 2).map((item) => <NavItem key={item.href} {...item} active={pathname === item.href} />)}
          <div className="flex justify-center"><Button size="icon" asChild className="size-14 -translate-y-3"><Link href={capture} aria-label="Capture expense"><Plus /></Link></Button></div>
          {nav.slice(2).map((item) => <NavItem key={item.href} {...item} active={pathname === item.href} />)}
        </div>
      </nav>
      <Toaster position="top-center" richColors />
    </div>
  );
}

function NavItem({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Home; active: boolean }) {
  return <Link href={href} aria-current={active ? "page" : undefined} className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-md text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:text-primary" data-active={active}><Icon className="size-5" aria-hidden="true" /><span>{label}</span></Link>;
}

function EmptyFinancePage({ pathname, household }: { pathname: string; household: string }) {
  const title = pathname === "/activity" ? "Activity" : pathname === "/insights" ? "Insights" : pathname === "/capture" ? "Capture" : "Home";
  return <div><h1 className="font-display text-2xl font-semibold">{title}</h1><p className="mt-1 text-xs text-muted-foreground">{household} · real household</p><Empty className="mt-12"><EmptyHeader><EmptyMedia variant="icon"><ReceiptText /></EmptyMedia><EmptyTitle>{title === "Capture" ? "Persistent capture arrives in M4" : "No expenses yet"}</EmptyTitle><EmptyDescription>Prototype financial records are isolated from real accounts. Persistent expenses and totals begin in M4.</EmptyDescription></EmptyHeader>{title !== "Capture" ? <EmptyContent><Button asChild><Link href="/capture">Review capture status</Link></Button></EmptyContent> : null}</Empty></div>;
}

function SettingsPage({ context }: { context: AppContext }) {
  const router = useRouter();
  const [inviteUrl, setInviteUrl] = useState("");
  const owner = context.active.role === "owner";

  return <div>
    <div className="mb-6 flex items-start justify-between gap-4"><div><h1 className="font-display text-2xl font-semibold">Settings</h1><p className="mt-1 text-xs text-muted-foreground">{context.active.name} · {context.active.role}</p></div><Button variant="ghost" size="sm" onClick={async () => { await authClient.signOut(); sessionStorage.removeItem("annoying-expenses-v2"); router.replace("/login"); router.refresh(); }}><LogOut data-icon="inline-start" />Log out</Button></div>
    <section className="mb-7" aria-labelledby="profile"><h2 id="profile" className="mb-3 font-semibold">Profile</h2><form className="rounded-xl border bg-card p-4" onSubmit={async (event) => { event.preventDefault(); const name = String(new FormData(event.currentTarget).get("name")); const result = await authClient.updateUser({ name }); if (result.error) toast.error("Profile could not be updated"); else { toast.success("Profile updated"); router.refresh(); } }}><FieldGroup><Field><FieldLabel htmlFor="profile-name">Name</FieldLabel><Input id="profile-name" name="name" autoComplete="name" defaultValue={context.user.name} /></Field><Field><FieldLabel htmlFor="profile-email">Email</FieldLabel><Input id="profile-email" value={context.user.email} disabled /></Field><Button type="submit" className="w-fit">Save profile</Button></FieldGroup></form></section>
    <section className="mb-7 scroll-mt-20" aria-labelledby="household"><h2 id="household" className="mb-3 font-semibold">Household preferences</h2><form className="rounded-xl border bg-card p-4" onSubmit={async (event) => { event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget)); const response = await fetch("/api/households", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...data, householdId: context.active.id }) }); if (response.ok) { toast.success("Household updated"); router.refresh(); } else toast.error("Household could not be updated"); }}><FieldGroup><Field><FieldLabel htmlFor="household-name">Name</FieldLabel><Input id="household-name" name="name" defaultValue={context.active.name} disabled={!owner} /></Field><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field data-disabled><FieldLabel htmlFor="household-currency">Currency</FieldLabel><Input id="household-currency" name="currency" defaultValue={context.active.defaultCurrency} disabled aria-describedby="household-currency-help" /><p id="household-currency-help" className="text-xs text-muted-foreground">Currency changes need a confirmed effective date and will be enabled with ledger settings.</p></Field><Field><FieldLabel htmlFor="household-timezone">Timezone</FieldLabel><Input id="household-timezone" name="timezone" defaultValue={context.active.timezone} disabled={!owner} /></Field></div>{owner ? <Button type="submit" className="w-fit">Save household</Button> : <Alert><AlertTitle>Owner setting</AlertTitle><AlertDescription>Members can view these preferences but cannot change them.</AlertDescription></Alert>}</FieldGroup></form></section>
    <section className="mb-7" aria-labelledby="members"><div className="mb-2 flex items-center justify-between"><h2 id="members" className="font-semibold">Members</h2><Badge variant="outline">{context.members.length}</Badge></div><div className="rounded-xl border bg-card px-3">{context.members.map((member, index) => <div key={member.id}>{index ? <Separator /> : null}<div className="flex min-h-16 items-center gap-3"><UserRound className="size-5 text-muted-foreground" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{member.name}</p><p className="truncate text-xs text-muted-foreground">{member.email}</p></div><Badge variant="secondary">{member.role}</Badge></div></div>)}</div></section>
    <section aria-labelledby="invitations"><h2 id="invitations" className="mb-3 font-semibold">Invitations</h2>{owner ? <div className="flex flex-col gap-3"><Button className="w-fit" onClick={async () => { const response = await fetch("/api/invitations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ householdId: context.active.id }) }); const result = await response.json(); if (response.ok) setInviteUrl(result.url); else toast.error(result.error); }}><Users data-icon="inline-start" />Create invitation</Button>{inviteUrl ? <Alert><AlertTitle>Invitation created</AlertTitle><AlertDescription className="flex flex-col gap-3"><span className="break-all">{inviteUrl}</span><Button variant="outline" size="sm" className="w-fit" onClick={() => navigator.clipboard.writeText(inviteUrl)}>Copy link</Button></AlertDescription></Alert> : null}<p className="text-xs text-muted-foreground">Links are single-use, expire after 7 days, and are never stored in plaintext.</p></div> : <Alert><AlertTitle>Owner permission required</AlertTitle><AlertDescription>Only Owners can create or revoke invitations.</AlertDescription></Alert>}</section>
  </div>;
}

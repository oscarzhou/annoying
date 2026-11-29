"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LogOut, UserRound, Users } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import type { AppContext } from "@/features/app/app-context";
import { authClient } from "@/lib/auth-client";
import { CurrencySettings } from "@/features/real/currency-settings";

export function clearRealHouseholdDrafts() {
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith("annoying-real-capture-v1:") || key.startsWith("annoying-real-edit-v1:") || key.startsWith("annoying-draft-v2:")) sessionStorage.removeItem(key);
  }
  sessionStorage.removeItem("annoying-expenses-v2");
}

export function HouseholdSettings({ context, refreshKey }: { context: AppContext; refreshKey: number }) {
  const router = useRouter();
  const [inviteUrl, setInviteUrl] = useState("");
  const owner = context.active.role === "owner";

  return <div>
    <div className="mb-6 flex items-start justify-between gap-4"><div><h1 className="font-display text-2xl font-semibold">Settings</h1><p className="mt-1 text-xs text-muted-foreground">{context.active.name} · {context.active.role}</p></div><Button variant="ghost" size="sm" onClick={async () => { await authClient.signOut(); clearRealHouseholdDrafts(); router.replace("/login"); router.refresh(); }}><LogOut data-icon="inline-start" />Log out</Button></div>
    <section className="mb-7" aria-labelledby="profile"><h2 id="profile" className="mb-3 font-semibold">Profile</h2><form className="rounded-xl border bg-card p-4" onSubmit={async (event) => { event.preventDefault(); const name = String(new FormData(event.currentTarget).get("name")); const result = await authClient.updateUser({ name }); if (result.error) toast.error("Profile could not be updated"); else { toast.success("Profile updated"); router.refresh(); } }}><FieldGroup><Field><FieldLabel htmlFor="profile-name">Name</FieldLabel><Input id="profile-name" name="name" autoComplete="name" defaultValue={context.user.name} /></Field><Field><FieldLabel htmlFor="profile-email">Email</FieldLabel><Input id="profile-email" value={context.user.email} disabled /></Field><Button type="submit" className="w-fit">Save profile</Button></FieldGroup></form></section>
    <section className="mb-7 scroll-mt-20" aria-labelledby="household"><h2 id="household" className="mb-3 font-semibold">Household preferences</h2><form className="rounded-xl border bg-card p-4" onSubmit={async (event) => { event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget)); const response = await fetch("/api/households", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...data, householdId: context.active.id }) }); if (response.ok) { toast.success("Household updated"); router.refresh(); } else toast.error("Household could not be updated"); }}><FieldGroup><Field><FieldLabel htmlFor="household-name">Name</FieldLabel><Input id="household-name" name="name" defaultValue={context.active.name} disabled={!owner} /></Field><Field><FieldLabel htmlFor="household-timezone">Timezone</FieldLabel><Input id="household-timezone" name="timezone" defaultValue={context.active.timezone} disabled={!owner} /></Field>{owner ? <Button type="submit" className="w-fit">Save household</Button> : <Alert><AlertTitle>Owner setting</AlertTitle><AlertDescription>Members can view these preferences but cannot change them.</AlertDescription></Alert>}</FieldGroup></form></section>
    <CurrencySettings context={context} refreshKey={refreshKey} />
    <section className="mb-7" aria-labelledby="taxonomy-link"><h2 id="taxonomy-link" className="mb-3 font-semibold">Categories and tags</h2><Button variant="outline" asChild><Link href="/settings/categories">Manage categories and tags</Link></Button></section>
    <section className="mb-7" aria-labelledby="members"><div className="mb-2 flex items-center justify-between"><h2 id="members" className="font-semibold">Members</h2><Badge variant="outline">{context.members.length}</Badge></div><div className="rounded-xl border bg-card px-3">{context.members.map((member, index) => <div key={member.id}>{index ? <Separator /> : null}<div className="flex min-h-16 items-center gap-3"><UserRound className="size-5 text-muted-foreground" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{member.name}</p><p className="truncate text-xs text-muted-foreground">{member.email}</p></div><Badge variant="secondary">{member.role}</Badge></div></div>)}</div></section>
    <section aria-labelledby="invitations"><h2 id="invitations" className="mb-3 font-semibold">Invitations</h2>{owner ? <div className="flex flex-col gap-3"><Button className="w-fit" onClick={async () => { const response = await fetch("/api/invitations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ householdId: context.active.id }) }); const result = await response.json() as { url?: string; error?: string }; if (response.ok && result.url) setInviteUrl(result.url); else toast.error(result.error ?? "Invitation could not be created"); }}><Users data-icon="inline-start" />Create invitation</Button>{inviteUrl ? <Alert><AlertTitle>Invitation created</AlertTitle><AlertDescription className="flex flex-col gap-3"><span className="break-all">{inviteUrl}</span><Button variant="outline" size="sm" className="w-fit" onClick={() => navigator.clipboard.writeText(inviteUrl)}>Copy link</Button></AlertDescription></Alert> : null}<p className="text-xs text-muted-foreground">Links are single-use, expire after 7 days, and are never stored in plaintext.</p></div> : <Alert><AlertTitle>Owner permission required</AlertTitle><AlertDescription>Only Owners can create or revoke invitations.</AlertDescription></Alert>}</section>
  </div>;
}

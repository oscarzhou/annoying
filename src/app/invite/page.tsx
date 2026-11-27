import { Suspense } from "react";
import { AuthShell } from "@/features/auth/auth-shell";
import { InviteForm } from "@/features/auth/invite-form";
export const dynamic = "force-dynamic";
export default function InvitePage() { return <AuthShell title="Household invitation" description="Invitation links are single-use and expire after 7 days."><Suspense fallback={<p>Checking invitation…</p>}><InviteForm /></Suspense></AuthShell>; }

import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthShell } from "@/features/auth/auth-shell";
import { LoginForm } from "@/features/auth/login-form";
import { currentSession, instanceStatus } from "@/features/auth/server";
export const dynamic = "force-dynamic";
export default async function LoginPage() { const [state, session] = await Promise.all([instanceStatus(), currentSession()]); if (state?.status !== "initialized") redirect("/setup"); if (session) redirect("/"); return <AuthShell title="Sign in" description="Use your household account. Email ownership is not verified in this MVP." footer={<>Joining a household? Open its invitation link. <Link href="/setup" className="text-foreground underline">Instance setup</Link> is only available before initialization.</>}><Suspense><LoginForm /></Suspense></AuthShell>; }

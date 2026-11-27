import { redirect } from "next/navigation";
import { AuthShell } from "@/features/auth/auth-shell";
import { SetupForm } from "@/features/auth/setup-form";
import { instanceStatus } from "@/features/auth/server";
export const dynamic = "force-dynamic";
export default async function SetupPage() { const state = await instanceStatus(); if (state?.status === "initialized") redirect("/login"); return <AuthShell title="Set up this instance" description="Use the deployment operator token to create the first account and household."><SetupForm /></AuthShell>; }

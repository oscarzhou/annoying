import { redirect } from "next/navigation";
import { currentSession, instanceStatus } from "@/features/auth/server";
import { AuthShell } from "@/features/auth/auth-shell";
import { NewHouseholdForm } from "@/features/app/new-household-form";
import { listHouseholdMemberships } from "@/features/auth/membership-service";
export const dynamic = "force-dynamic";
export default async function NewHouseholdPage() { const [state, session] = await Promise.all([instanceStatus(), currentSession()]); if (state?.status !== "initialized") redirect("/setup"); if (!session) redirect("/login"); if ((await listHouseholdMemberships(session.user.id)).length === 0) redirect("/"); return <AuthShell title="Create a household" description="Create a separate household with its own membership and preferences."><NewHouseholdForm /></AuthShell>; }

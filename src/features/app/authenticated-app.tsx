import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { database } from "@/db/database";
import { invitation, membership, user } from "@/db/schema";
import { currentSession, householdContext, instanceStatus } from "@/features/auth/server";
import { householdCurrencyView } from "@/features/ledger/currency-period-service";
import type { AppContext } from "./app-context";
import { RealApp } from "./real-app";
import { listHouseholdMemberships } from "@/features/auth/membership-service";
import { RestrictedAccount } from "@/features/auth/restricted-account";
import { AuthShell } from "@/features/auth/auth-shell";

export async function AuthenticatedApp() {
  const state = await instanceStatus(); if (state?.status !== "initialized") redirect("/setup");
  const session = await currentSession(); if (!session) redirect("/login");
  const memberships = await listHouseholdMemberships(session.user.id);
  if (memberships.length === 0) return <AuthShell title="Account access restricted" description="A household membership is required to use annoying."><RestrictedAccount email={session.user.email} /></AuthShell>;
  const context = await householdContext();
  const [members, invitations] = await Promise.all([
    database.db.select({ id: user.id, name: user.name, email: user.email, role: membership.role }).from(membership).innerJoin(user, eq(membership.userId, user.id)).where(eq(membership.householdId, context.active.household.id)),
    context.active.role === "owner" ? database.db.select({ id: invitation.id, expiresAt: invitation.expiresAt, revokedAt: invitation.revokedAt, consumedAt: invitation.consumedAt }).from(invitation).where(eq(invitation.householdId, context.active.household.id)) : Promise.resolve([]),
  ]);
  const activeCurrency = householdCurrencyView(context.active.household.id);
  const households = context.memberships.map((item) => {
    const view = item.household.id === context.active.household.id ? activeCurrency : householdCurrencyView(item.household.id);
    return { id: item.household.id, name: item.household.name, defaultCurrency: view.effectiveCurrency, role: item.role };
  });
  const value: AppContext = { user: { id: session.user.id, name: session.user.name, email: session.user.email }, active: { id: context.active.household.id, name: context.active.household.name, defaultCurrency: activeCurrency.effectiveCurrency, timezone: activeCurrency.timezone, role: context.active.role, today: activeCurrency.today, nextDay: activeCurrency.nextDay, scheduledCurrency: activeCurrency.scheduled ? { currency: activeCurrency.scheduled.currency, effectiveFrom: activeCurrency.scheduled.effectiveFrom } : null }, households, members, invitations: invitations.map((item) => ({ ...item, expiresAt: item.expiresAt.toISOString(), revokedAt: item.revokedAt?.toISOString() ?? null, consumedAt: item.consumedAt?.toISOString() ?? null })) };
  return <RealApp context={value} />;
}

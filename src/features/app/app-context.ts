import type { HouseholdOption } from "./household-selector";

export type AppContext = {
  user: { id: string; name: string; email: string };
  active: HouseholdOption & { timezone: string; today: string; nextDay: string; scheduledCurrency: { currency: string; effectiveFrom: string } | null };
  households: HouseholdOption[];
  members: Array<{ id: string; name: string; email: string; role: "owner" | "member" }>;
  invitations: Array<{ id: string; expiresAt: string; revokedAt: string | null; consumedAt: string | null }>;
};

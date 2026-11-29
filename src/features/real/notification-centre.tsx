"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { AppContext } from "@/features/app/app-context";
import { ApiError, apiSend, getNotifications } from "./api";
import { formatHouseholdTimestamp } from "./format";
import { notificationPhrase } from "./history-events";
import { useHouseholdGet } from "./use-household-get";
import type { NotificationView } from "./types";

export function NotificationCentre({ context, refreshKey }: { context: AppContext; refreshKey: number }) {
  const router = useRouter();
  const load = useCallback((signal: AbortSignal) => getNotifications(context.active.id, signal), [context.active.id]);
  const notifications = useHouseholdGet(context.active.id, refreshKey, load);

  const open = async (item: NotificationView) => {
    try { await apiSend("/api/notifications", "PATCH", { householdId: context.active.id, notificationId: item.id }); } catch (reason) { if (reason instanceof ApiError && reason.status === 401) { router.push("/login"); return; } }
    if (item.requestId) router.push(`/approvals?request=${item.requestId}`);
    else if (item.expenseId) router.push(`/expenses/${item.expenseId}`);
  };

  return <div>
    <h1 className="font-display text-2xl font-semibold">Notifications</h1>
    <p className="mt-1 text-xs text-muted-foreground">{context.active.name} · reading does not resolve an approval</p>
    {notifications.loading ? <Skeleton className="mt-4 h-24 w-full" /> : null}
    {notifications.error ? <Alert className="mt-4" variant="destructive"><AlertTitle>Notifications unavailable</AlertTitle><AlertDescription className="flex flex-col gap-3">{notifications.error}<Button variant="outline" size="sm" className="w-fit" onClick={notifications.retry}>Retry</Button></AlertDescription></Alert> : null}
    {notifications.data && notifications.data.notifications.length === 0 ? <Empty className="mt-6"><EmptyHeader><EmptyTitle>No notifications</EmptyTitle><EmptyDescription>Confirmed expenses and approval events for this household show up here.</EmptyDescription></EmptyHeader></Empty> : null}
    <ul className="mt-2 flex flex-col">{notifications.data?.notifications.map((item) => <li key={item.id}><button type="button" onClick={() => void open(item)} className="flex min-h-14 w-full items-center gap-3 border-b py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{notificationPhrase(item.type)}{item.actorName ? ` · ${item.actorName}` : ""}</span><span className="block text-xs text-muted-foreground">{formatHouseholdTimestamp(item.createdAt, context.active.timezone)}{item.readAt === null ? " · Unread" : ""}</span></span></button></li>)}</ul>
  </div>;
}

"use client";

import { Suspense, useEffect, useState } from "react";
import { Bell, Home, Lightbulb, Plus, ReceiptText, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ActivityScreen } from "@/features/real/activity-screen";
import { ApprovalInbox } from "@/features/real/approval-inbox";
import { ExpenseDetailScreen } from "@/features/real/expense-detail-screen";
import { HomeScreen } from "@/features/real/home-screen";
import { NotificationCentre } from "@/features/real/notification-centre";
import { RealCaptureScreen } from "@/features/real/real-capture-screen";
import { getNotifications } from "@/features/real/api";
import { HouseholdSettings } from "@/features/settings/household-settings";
import { TaxonomySettings } from "@/features/real/taxonomy-settings";
import type { AppContext } from "./app-context";
import { HouseholdSelector } from "./household-selector";

const nav = [
  { href: "/", label: "Home", icon: Home },
  { href: "/activity", label: "Activity", icon: ReceiptText },
  { href: "/insights", label: "Insights", icon: Lightbulb },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function RealApp({ context }: { context: AppContext }) {
  const pathname = usePathname();
  const [refreshKey, setRefreshKey] = useState(0);
  const [unread, setUnread] = useState<number | null>(null);
  const expenseId = pathname.startsWith("/expenses/") ? decodeURIComponent(pathname.slice("/expenses/".length)) : "";

  useEffect(() => {
    if (pathname !== "/capture") sessionStorage.setItem("annoying-return-path", pathname);
  }, [pathname]);

  useEffect(() => {
    const bump = () => setRefreshKey((value) => value + 1);
    const onVisibility = () => { if (document.visibilityState === "visible") bump(); };
    window.addEventListener("focus", bump);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.removeEventListener("focus", bump); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    getNotifications(context.active.id, controller.signal).then((result) => { if (active) setUnread(result.unreadCount); }).catch(() => { if (active) setUnread(null); });
    return () => { active = false; controller.abort(); };
  }, [context.active.id, refreshKey, pathname]);

  if (pathname === "/capture") return <><RealCaptureScreen key={context.active.id} context={context} /><Toaster position="top-center" /></>;

  const screen = pathname === "/activity" ? <ActivityScreen context={context} refreshKey={refreshKey} />
    : pathname === "/insights" ? <InsightsNotice household={context.active.name} />
    : pathname === "/settings" ? <HouseholdSettings context={context} refreshKey={refreshKey} />
    : pathname === "/settings/categories" ? <TaxonomySettings context={context} refreshKey={refreshKey} />
    : pathname === "/approvals" ? <Suspense fallback={<Skeleton className="h-32 w-full" />}><ApprovalInbox context={context} refreshKey={refreshKey} /></Suspense>
    : pathname === "/notifications" ? <NotificationCentre context={context} refreshKey={refreshKey} />
    : expenseId ? <ExpenseDetailScreen key={expenseId} context={context} expenseId={expenseId} refreshKey={refreshKey} />
    : <HomeScreen context={context} refreshKey={refreshKey} />;

  return <div key={context.active.id} className="min-h-dvh overflow-x-hidden bg-background pb-24 md:pb-0 md:pl-24">
    <aside className="fixed inset-y-0 left-0 hidden w-24 flex-col items-center border-r bg-card py-5 md:flex">
      <div className="font-display mb-8 flex size-11 items-center justify-center rounded-lg border bg-background text-lg font-semibold text-primary">a.</div>
      <nav className="flex w-full flex-1 flex-col gap-2" aria-label="Primary navigation">{nav.map((item) => <NavItem key={item.href} {...item} active={item.href === "/" ? pathname === "/" : pathname === item.href || (item.href === "/activity" && pathname.startsWith("/expenses"))} />)}</nav>
      <Button size="icon" asChild className="size-12"><Link href="/capture" aria-label="Capture expense"><Plus /></Link></Button>
    </aside>
    <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 md:px-8">
        <p className="font-display text-xl font-semibold" translate="no">annoying<span className="text-primary">.</span></p>
        <Separator orientation="vertical" className="h-5" />
        <HouseholdSelector active={context.active} households={context.households} />
        <Button variant="ghost" asChild className="min-w-11 px-2"><Link href="/notifications" aria-label={unread === null ? "Notifications, count unavailable" : unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}><Bell />{unread ? <span className="font-financial text-xs">{unread}</span> : null}</Link></Button>
      </div>
    </header>
    <main id="main-content" className="mx-auto max-w-6xl px-4 py-5 md:px-8 md:py-8">{screen}</main>
    <nav aria-label="Primary navigation" className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/96 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      <div className="mx-auto grid h-[4.75rem] max-w-lg grid-cols-5 items-center px-2">
        {nav.slice(0, 2).map((item) => <NavItem key={item.href} {...item} active={item.href === "/" ? pathname === "/" : pathname === item.href} />)}
        <div className="flex justify-center"><Button size="icon" asChild className="size-14 -translate-y-3"><Link href="/capture" aria-label="Capture expense"><Plus /></Link></Button></div>
        {nav.slice(2).map((item) => <NavItem key={item.href} {...item} active={item.href === "/settings" ? pathname.startsWith("/settings") : pathname === item.href} />)}
      </div>
    </nav>
    <Toaster position="top-center" />
  </div>;
}

function NavItem({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Home; active: boolean }) {
  return <Link href={href} aria-current={active ? "page" : undefined} className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-md text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:text-primary" data-active={active}><Icon className="size-5" aria-hidden="true" /><span>{label}</span></Link>;
}

function InsightsNotice({ household }: { household: string }) {
  return <div><h1 className="font-display text-2xl font-semibold">Insights</h1><p className="mt-1 text-xs text-muted-foreground">{household} · real household</p><p className="mt-8 max-w-md text-sm text-muted-foreground">Category trends, member breakdowns, and charts use confirmed ledger totals and arrive in a later update. Home and Activity already show confirmed spending for one currency at a time.</p></div>;
}

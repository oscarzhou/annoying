"use client";

import { useCallback } from "react";
import Link from "next/link";
import { Plus, ReceiptText } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { AppContext } from "@/features/app/app-context";
import { getApprovalInbox, getExpenseList } from "./api";
import { ExpenseRow } from "./expense-row";
import { formatLocalDate, formatStoredMinor, monthRange } from "./format";
import { useHouseholdGet } from "./use-household-get";

export function HomeScreen({ context, refreshKey }: { context: AppContext; refreshKey: number }) {
  const householdId = context.active.id;
  const range = monthRange(context.active.today);
  const loadExpenses = useCallback((signal: AbortSignal) => getExpenseList(householdId, { currency: context.active.defaultCurrency, dateFrom: range.dateFrom, dateTo: range.dateTo, limit: 5 }, signal), [householdId, context.active.defaultCurrency, range.dateFrom, range.dateTo]);
  const loadApprovals = useCallback((signal: AbortSignal) => getApprovalInbox(householdId, signal), [householdId]);
  const expenses = useHouseholdGet(householdId, refreshKey, loadExpenses);
  const approvals = useHouseholdGet(householdId, refreshKey, loadApprovals);
  const attention = approvals.data?.needsMyApproval.length;

  return <div>
    <h1 className="font-display text-2xl font-semibold">Home</h1>
    <p className="mt-1 text-xs text-muted-foreground">{context.active.name} · real household · {context.active.defaultCurrency}</p>
    <div className="mt-5 flex flex-col gap-4">
      {approvals.loading ? <Skeleton className="h-14 w-full" /> : approvals.error ? <Alert variant="destructive"><AlertTitle>Approvals unavailable</AlertTitle><AlertDescription>{approvals.error}</AlertDescription></Alert> : attention ? <Button variant="outline" className="h-14 justify-between" asChild><Link href="/approvals">Needs your attention<span>{attention}</span></Link></Button> : null}
      <section aria-labelledby="confirmed-total" className="border-y py-4">
        <p className="text-xs text-muted-foreground">Confirmed {context.active.defaultCurrency} spending · {formatLocalDate(range.dateFrom)} – {formatLocalDate(range.dateTo)}</p>
        {expenses.loading ? <Skeleton className="mt-3 h-10 w-40" /> : expenses.error ? <Alert className="mt-3" variant="destructive"><AlertTitle>Spending total unavailable</AlertTitle><AlertDescription>{expenses.error} <Button variant="outline" size="sm" onClick={expenses.retry}>Retry</Button></AlertDescription></Alert> : <h2 id="confirmed-total" className="mt-2 font-financial text-4xl font-medium tracking-tight">{formatStoredMinor(expenses.data?.summary?.householdTotalMinor ?? "0", context.active.defaultCurrency)}</h2>}
        <p className="mt-2 text-xs text-muted-foreground">Pending, rejected, withdrawn, cancelled, and removed expenses are not included.</p>
      </section>
      <section aria-labelledby="recent-expenses">
        <div className="mb-2 flex items-center justify-between"><h2 id="recent-expenses" className="font-semibold">Recent confirmed expenses</h2><Button variant="ghost" size="sm" asChild><Link href="/activity">Activity</Link></Button></div>
        {expenses.loading ? <Skeleton className="h-24 w-full" /> : expenses.error ? null : expenses.data && expenses.data.expenses.length === 0 ? <Empty><EmptyHeader><EmptyMedia variant="icon"><ReceiptText /></EmptyMedia><EmptyTitle>No expenses yet</EmptyTitle><EmptyDescription>Prototype financial records are isolated from real accounts.</EmptyDescription></EmptyHeader><EmptyContent><Button asChild><Link href="/capture"><Plus data-icon="inline-start" />Quick add</Link></Button></EmptyContent></Empty> : <div className="flex flex-col">{expenses.data?.expenses.map((expense) => <ExpenseRow key={expense.id} expense={expense} />)}</div>}
      </section>
      <Button className="h-12" asChild><Link href="/capture"><Plus data-icon="inline-start" />Quick add</Link></Button>
    </div>
  </div>;
}

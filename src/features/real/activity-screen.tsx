"use client";

import { useCallback, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { AppContext } from "@/features/app/app-context";
import { getExpenseList } from "./api";
import { ExpenseRow } from "./expense-row";
import { activityRange, formatLocalDate, formatStoredMinor, type ActivityPreset } from "./format";
import { RequestCard } from "./request-card";
import { useHouseholdGet } from "./use-household-get";

const pageSize = 20;
const presets: Array<{ id: ActivityPreset; label: string }> = [
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "three-months", label: "Last 3 months" },
  { id: "all", label: "All time" },
  { id: "custom", label: "Custom" },
];

export function ActivityScreen({ context, refreshKey }: { context: AppContext; refreshKey: number }) {
  const householdId = context.active.id;
  const [preset, setPreset] = useState<ActivityPreset>("month");
  const [customFrom, setCustomFrom] = useState(context.active.today.slice(0, 8) + "01");
  const [customTo, setCustomTo] = useState(context.active.today);
  const [offset, setOffset] = useState(0);
  const range = preset === "custom" ? { dateFrom: customFrom, dateTo: customTo } : activityRange(preset, context.active.today);
  const loadExpenses = useCallback((signal: AbortSignal) => getExpenseList(householdId, { dateFrom: range.dateFrom, dateTo: range.dateTo, limit: pageSize, offset, pending: offset === 0 }, signal), [householdId, range.dateFrom, range.dateTo, offset]);
  const expenses = useHouseholdGet(`${householdId}:${range.dateFrom ?? ""}:${range.dateTo ?? ""}:${offset}`, refreshKey, loadExpenses);
  const visible = expenses.data?.expenses ?? [];
  const grouped = new Map<string, typeof visible>();
  for (const expense of visible) {
    const items = grouped.get(expense.expenseDate) ?? [];
    items.push(expense);
    grouped.set(expense.expenseDate, items);
  }
  const pending = expenses.data?.pending ?? [];
  const rangeLabel = range.dateFrom && range.dateTo ? `${formatLocalDate(range.dateFrom)} – ${formatLocalDate(range.dateTo)}` : "All time";

  return <div>
    <h1 className="font-display text-2xl font-semibold">Activity</h1>
    <p className="mt-1 text-xs text-muted-foreground">{context.active.name}</p>
    <div className="mt-4 flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Date range">
        {presets.map((item) => <Button key={item.id} type="button" size="sm" variant={preset === item.id ? "default" : "outline"} aria-pressed={preset === item.id} onClick={() => { setPreset(item.id); setOffset(0); }}>{item.label}</Button>)}
      </div>
      {preset === "custom" ? <div className="grid grid-cols-2 gap-2"><Input aria-label="From" type="date" max={context.active.today} value={customFrom} onChange={(event) => { setCustomFrom(event.target.value); setOffset(0); }} /><Input aria-label="To" type="date" max={context.active.today} value={customTo} onChange={(event) => { setCustomTo(event.target.value); setOffset(0); }} /></div> : null}
      <p className="text-xs text-muted-foreground">{rangeLabel}</p>
      {expenses.loading ? <Skeleton className="h-24 w-full" /> : null}
      {expenses.error ? <Alert variant="destructive"><AlertTitle>Activity unavailable</AlertTitle><AlertDescription className="flex flex-col gap-3">{expenses.error}<Button variant="outline" size="sm" className="w-fit" onClick={expenses.retry}>Retry</Button></AlertDescription></Alert> : null}
      {expenses.data ? <div className="flex flex-col gap-1">{expenses.data.totals.length ? expenses.data.totals.map((total) => <p key={total.currency} className="text-sm">Total spending <span className="font-financial text-foreground">{formatStoredMinor(total.totalMinor, total.currency)}</span></p>) : <p className="text-sm text-muted-foreground">Total spending · nothing confirmed in this range</p>}<p className="text-xs text-muted-foreground">{expenses.data.totalCount} confirmed expenses</p></div> : null}
      {offset === 0 && pending.length ? <section aria-labelledby="pending-requests"><h2 id="pending-requests" className="font-semibold">Pending</h2>{pending.map((request) => <RequestCard key={request.id} request={request} compact />)}</section> : null}
      {expenses.data && visible.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No confirmed expenses</EmptyTitle><EmptyDescription>Nothing confirmed in this date range.</EmptyDescription></EmptyHeader></Empty> : null}
      {[...grouped.entries()].map(([date, items]) => <section key={date} aria-labelledby={`date-${date}`}><h2 id={`date-${date}`} className="text-sm font-semibold">{formatLocalDate(date)}</h2><div className="flex flex-col">{items.map((expense) => <ExpenseRow key={expense.id} expense={expense} />)}</div></section>)}
      {expenses.data && expenses.data.totalCount > pageSize ? <div className="flex gap-2"><Button variant="outline" disabled={offset === 0} onClick={() => setOffset((value) => Math.max(0, value - pageSize))}>Previous page</Button><Button variant="outline" disabled={offset + visible.length >= expenses.data.totalCount} onClick={() => setOffset((value) => value + pageSize)}>Next page</Button></div> : null}
    </div>
  </div>;
}

"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { AppContext } from "@/features/app/app-context";
import { ApiError, getExpenseDetail, submitExpense } from "./api";
import { createIdempotencyKey, describeClassification, describeForeign, describeTime, nextIdempotency, revisionDiff } from "./expense-form";
import { formatLedger, formatLocalDate, formatHouseholdTimestamp } from "./format";
import { buildHistoryEvents } from "./history-events";
import { RealCaptureScreen, seedFromRevision } from "./real-capture-screen";
import { useHouseholdGet } from "./use-household-get";

export function ExpenseDetailScreen({ context, expenseId, refreshKey }: { context: AppContext; expenseId: string; refreshKey: number }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState("");
  const [conflict, setConflict] = useState("");
  const idempotency = useRef<{ key: string; fingerprint: string } | null>(null);
  const load = useCallback((signal: AbortSignal) => getExpenseDetail(context.active.id, expenseId, signal), [context.active.id, expenseId]);
  const detail = useHouseholdGet(context.active.id, refreshKey, load);
  const current = detail.data?.revisions.find((revision) => revision.id === detail.data?.expense.currentRevisionId) ?? null;
  const pending = detail.data?.requests.find((request) => request.status === "pending") ?? null;

  const mutate = async (operation: "delete" | "restore") => {
    if (!current) return;
    setActionError("");
    setConflict("");
    try {
      const submission = nextIdempotency(idempotency.current, `${operation}:${current.id}`, createIdempotencyKey);
      idempotency.current = submission;
      const result = await submitExpense({ householdId: context.active.id, operation, expenseId, expectedRevisionId: current.id, idempotencyKey: submission.key });
      toast.success(result.status === "approved" ? (operation === "delete" ? "Expense removed from spending" : "Expense restored") : "Submitted for approval");
      setConfirmDelete(false);
      detail.retry();
    } catch (reason) {
      const message = reason instanceof ApiError ? reason.message : "The change was not saved.";
      if (reason instanceof ApiError && reason.status === 409) setConflict(message);
      else setActionError(message);
      if (reason instanceof ApiError && reason.status === 401) router.push("/login");
    }
  };

  if (editing && current) return <RealCaptureScreen context={context} expenseId={expenseId} expectedRevisionId={current.id} latestRevisionId={current.id} initialPeriodId={current.currencyPeriodId} initial={seedFromRevision(current)} onComplete={() => { setEditing(false); detail.retry(); }} onCancel={() => setEditing(false)} />;

  return <div>
    <Button variant="ghost" size="sm" asChild><Link href="/activity">Back to activity</Link></Button>
    {detail.loading ? <Skeleton className="mt-4 h-40 w-full" /> : null}
    {detail.error ? <Alert className="mt-4" variant="destructive"><AlertTitle>Expense unavailable</AlertTitle><AlertDescription className="flex flex-col gap-3">{detail.error}<Button variant="outline" size="sm" className="w-fit" onClick={detail.retry}>Retry</Button></AlertDescription></Alert> : null}
    {conflict ? <Alert className="mt-4"><AlertTitle>This expense has changed</AlertTitle><AlertDescription className="flex flex-col gap-3">{conflict} The latest revision was not overwritten.<Button variant="outline" size="sm" className="w-fit" onClick={() => { setConflict(""); detail.retry(); }}>Refresh and review</Button></AlertDescription></Alert> : null}
    {actionError ? <Alert className="mt-4" variant="destructive"><AlertTitle>Change not saved</AlertTitle><AlertDescription>{actionError}</AlertDescription></Alert> : null}
    {detail.data && current ? <div className="mt-4 flex flex-col gap-5">
      <header><p className="text-xs text-muted-foreground">{current.deleted ? "Removed from spending" : "Confirmed expense"} · {current.ledgerCurrency}</p><h1 className="font-display text-2xl font-semibold">{current.description}</h1><p className="mt-2 font-financial text-3xl">{formatLedger(current.ledgerAmountMinor, current.ledgerCurrency)}</p>{current.foreign ? <p className="mt-1 text-sm text-muted-foreground">Foreign purchase {describeForeign(current)}</p> : null}</header>
      {pending ? <Alert><AlertTitle>Change waiting for approval</AlertTitle><AlertDescription>The confirmed expense below stays as it is until the request is approved. {pending.operation === "update" ? "The proposal is compared underneath." : null}</AlertDescription></Alert> : null}
      <dl className="grid gap-3 text-sm">
        {current.originalText.trim() !== current.description.trim() ? <div><dt className="text-muted-foreground">Original wording</dt><dd>{current.originalText}</dd></div> : null}
        <div><dt className="text-muted-foreground">When</dt><dd>{formatLocalDate(current.expenseDate)}{describeTime(current) ? ` · ${describeTime(current)}` : ""}</dd></div>
        <div><dt className="text-muted-foreground">Category</dt><dd>{current.category?.label ?? "Unclassified"}</dd></div>
        {describeClassification(current.frequency, current.expectation) ? <div><dt className="text-muted-foreground">Frequency and expectation</dt><dd>{describeClassification(current.frequency, current.expectation)}</dd></div> : null}
        <div><dt className="text-muted-foreground">Tags</dt><dd>{current.tags.map((tag) => tag.name).join(", ") || "None"}</dd></div>
        <div><dt className="text-muted-foreground">Participants</dt><dd>{current.participants.map((person) => person.name).join(", ")}</dd></div>
        <div><dt className="text-muted-foreground">Recorded by</dt><dd>{detail.data.expense.createdByName}</dd></div>
      </dl>
      {pending?.operation === "update" && pending.base ? <section aria-labelledby="pending-diff"><h2 id="pending-diff" className="font-semibold">Proposed change</h2><ul className="mt-2 flex flex-col gap-2 text-sm">{revisionDiff(pending.base, pending.proposed).map((row) => <li key={row.label}><span className="text-muted-foreground">{row.label}</span><span className="grid sm:grid-cols-2"><span>Now: {row.before}</span><span>Proposed: {row.after}</span></span></li>)}</ul></section> : null}
      <div className="flex flex-wrap gap-2">{!pending && !current.deleted ? <Button onClick={() => setEditing(true)}>Edit</Button> : null}{!pending && !current.deleted ? <Button variant="destructive" onClick={() => setConfirmDelete(true)}>Delete</Button> : null}{!pending && current.deleted ? <Button onClick={() => void mutate("restore")}>Restore to spending</Button> : null}</div>
      <section aria-labelledby="history-heading"><h2 id="history-heading" className="font-semibold">History</h2><ol className="mt-3 flex flex-col">{buildHistoryEvents(detail.data.requests).map((event, index, events) => <li key={event.id} className="relative flex gap-3 pb-4"><span className="mt-1 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />{index < events.length - 1 ? <span className="absolute top-3 left-[3px] h-[calc(100%-4px)] w-px bg-border" aria-hidden="true" /> : null}<span className="min-w-0"><span className="block text-sm">{event.text}</span><span className="block text-xs text-muted-foreground">{formatHouseholdTimestamp(event.at, context.active.timezone)}</span>{event.detail ? <span className="mt-1 block text-sm text-muted-foreground">{event.detail}</span> : null}</span></li>)}</ol></section>
    </div> : detail.data ? <Alert className="mt-4"><AlertTitle>Not on the confirmed ledger</AlertTitle><AlertDescription>This expense has no confirmed revision yet. Open Approvals to review the request.</AlertDescription></Alert> : null}
    <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}><DialogContent><DialogHeader><DialogTitle>Remove this expense?</DialogTitle><DialogDescription>Deletion asks to take it out of actual spending. If someone else must approve, the current expense stays until that approval. History is kept.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button><Button variant="destructive" onClick={() => void mutate("delete")}>Submit deletion</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatLedger, formatLocalDate, formatTimestamp } from "./format";
import { revisionDiff } from "./expense-form";
import type { RequestView } from "./types";

const operationLabel = { create: "New expense", update: "Change", delete: "Removal", restore: "Restore" } as const;

export function policyText(request: RequestView) {
  if (request.policy === "all_required") return `Needs approval from ${request.candidates.map((person) => person.name).join(", ") || "the listed people"}`;
  if (request.policy === "any_one") return "Any one other member can approve";
  return "Applied immediately";
}

export function RequestCard({ request, compact = false, children }: { request: RequestView; compact?: boolean; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const proposed = request.proposed;
  const rows = request.operation === "update" && request.base ? revisionDiff(request.base, proposed) : [];
  const summary = request.operation === "delete" ? "Remove this expense from spending." : request.operation === "restore" ? "Put this expense back into spending." : null;
  return <article className="flex flex-col gap-2 border-b py-3" aria-labelledby={`request-${request.id}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 id={`request-${request.id}`} className="text-sm font-medium">{operationLabel[request.operation]} · {proposed.description}</h3>
        <p className="text-xs text-muted-foreground">{request.requester.name} · {formatLocalDate(proposed.expenseDate)} · {proposed.participants.map((person) => person.name).join(", ")}</p>
      </div>
      <Badge variant="outline">{request.status}</Badge>
    </div>
    <p className="font-financial text-sm">{formatLedger(proposed.ledgerAmountMinor, proposed.ledgerCurrency)}</p>
    {summary ? <p className="text-sm">{summary}</p> : null}
    {rows.length ? <ul className="flex flex-col gap-1 text-sm">{rows.map((row) => <li key={row.label}><span className="text-muted-foreground">{row.label}: </span>{row.before} → {row.after}</li>)}</ul> : null}
    <p className="text-xs text-muted-foreground">{policyText(request)}</p>
    {compact ? null : <Button type="button" variant="ghost" size="sm" className="w-fit px-0" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? "Hide details" : "Details"}</Button>}
    {open ? <div className="flex flex-col gap-2 text-sm">
      <p>Original wording: {proposed.originalText}</p>
      <p>Category: {proposed.category?.label ?? "Unclassified"} · Frequency: {proposed.frequency} · Expectation: {proposed.expectation}</p>
      <p>Time: {proposed.exactTime ?? proposed.coarseTime ?? "Not set"}</p>
      <p>Foreign: {proposed.foreign ? `${formatLedger(proposed.foreign.amountMinor, proposed.foreign.currency)} · ${proposed.foreign.rateNumerator}/${proposed.foreign.rateDenominator} · ${proposed.foreign.source}` : "None"}</p>
      <p>Tags: {proposed.tags.map((tag) => tag.name).join(", ") || "None"}</p>
      <p>Recorded {formatTimestamp(request.createdAt)}{request.resolutionCause ? ` · ${request.resolutionCause}` : ""}</p>
      {request.decisions.map((decision) => <p key={`${decision.userId}-${decision.decidedAt}`}>{decision.userName} {decision.decision === "approve" ? "approved" : "rejected"}{decision.comment ? `: ${decision.comment}` : ""}</p>)}
      {request.resolutionReason ? <p>Note: {request.resolutionReason}</p> : null}
    </div> : null}
    {children}
  </article>;
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import type { AppContext } from "@/features/app/app-context";
import { ApiError, apiSend, getApprovalInbox, getExpenseRequest } from "./api";
import { createIdempotencyKey } from "./expense-form";
import { approvalViewForRequest } from "./history-events";
import { RequestCard } from "./request-card";
import { useHouseholdGet } from "./use-household-get";
import type { RequestView } from "./types";

type View = "needs" | "waiting" | "resolved";

const views: Array<{ id: View; label: string }> = [
  { id: "needs", label: "Needs my approval" },
  { id: "waiting", label: "Waiting for others" },
  { id: "resolved", label: "Resolved history" },
];

export function ApprovalInbox({ context, refreshKey }: { context: AppContext; refreshKey: number }) {
  const params = useSearchParams();
  const focus = params.get("request");
  const load = useCallback((signal: AbortSignal) => getApprovalInbox(context.active.id, signal), [context.active.id]);
  const inbox = useHouseholdGet(context.active.id, refreshKey, load);
  const [view, setView] = useState<View>("needs");
  const [focused, setFocused] = useState<RequestView | null>(null);
  const [focusError, setFocusError] = useState("");
  const [rejecting, setRejecting] = useState("");
  const [comments, setComments] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState("");
  const decisionKeys = useRef(new Map<string, string>());
  const openedFocus = useRef("");

  useEffect(() => {
    if (!focus) return;
    const controller = new AbortController();
    let active = true;
    getExpenseRequest(context.active.id, focus, controller.signal).then((request) => {
      if (!active) return;
      setFocused(request);
      setFocusError("");
      if (openedFocus.current !== request.id) {
        openedFocus.current = request.id;
        setView(approvalViewForRequest(request, context.user.id));
      }
    }).catch((reason: unknown) => {
      if (!active || reason instanceof DOMException) return;
      setFocused(null);
      setFocusError(reason instanceof ApiError ? reason.message : "That request is unavailable.");
    });
    return () => { active = false; controller.abort(); };
  }, [context.active.id, context.user.id, focus, refreshKey, inbox.data]);

  const decide = async (request: RequestView, decision: "approve" | "reject") => {
    setError("");
    setPendingId(request.id);
    const keyId = `${request.id}:${decision}`;
    const idempotencyKey = decisionKeys.current.get(keyId) ?? createIdempotencyKey();
    decisionKeys.current.set(keyId, idempotencyKey);
    try {
      await apiSend("/api/expense-requests/decision", "POST", { householdId: context.active.id, requestId: request.id, decision, comment: (comments[request.id] ?? "").trim() || undefined, idempotencyKey });
      decisionKeys.current.delete(keyId);
      toast.success(decision === "approve" ? "Approval recorded" : "Rejection recorded");
      setRejecting("");
      setFocused((current) => current && current.id === request.id ? { ...current, decisions: [...current.decisions, { userId: context.user.id, userName: context.user.name, decision, comment: (comments[request.id] ?? "").trim() || null, decidedAt: Date.now() }] } : current);
      inbox.retry();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) decisionKeys.current.delete(keyId);
      setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : "The decision was not recorded.");
    } finally { setPendingId(""); }
  };

  const withdraw = async (request: RequestView) => {
    setError("");
    setPendingId(request.id);
    try {
      await apiSend("/api/expense-requests/withdraw", "POST", { householdId: context.active.id, requestId: request.id });
      toast.success("Request withdrawn");
      inbox.retry();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "The request was not withdrawn.");
    } finally { setPendingId(""); }
  };

  const source = view === "needs" ? inbox.data?.needsMyApproval ?? [] : view === "waiting" ? inbox.data?.waitingForOthers ?? [] : inbox.data?.resolved ?? [];
  const linked = focus && focused?.id === focus ? focused : null;
  const requests = linked && !source.some((request) => request.id === linked.id) && approvalViewForRequest(linked, context.user.id) === view ? [linked, ...source] : source;

  return <div>
    <h1 className="font-display text-2xl font-semibold">Approvals</h1>
    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Approval filter">
      {views.map((item) => <Button key={item.id} type="button" size="sm" variant={view === item.id ? "default" : "outline"} aria-pressed={view === item.id} onClick={() => setView(item.id)}>{item.label}</Button>)}
    </div>
    {error ? <Alert className="mt-4" variant="destructive"><AlertTitle>Approval not recorded</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
    {focus && focusError ? <Alert className="mt-4"><AlertTitle>Request unavailable</AlertTitle><AlertDescription>{focusError}</AlertDescription></Alert> : null}
    {inbox.loading ? <Skeleton className="mt-4 h-32 w-full" /> : null}
    {inbox.error ? <Alert className="mt-4" variant="destructive"><AlertTitle>Inbox unavailable</AlertTitle><AlertDescription className="flex flex-col gap-3">{inbox.error}<Button variant="outline" size="sm" className="w-fit" onClick={inbox.retry}>Retry</Button></AlertDescription></Alert> : null}
    {inbox.data ? <div className="mt-2">{requests.length ? requests.map((request) => <div key={request.id} className={focus === request.id ? "rounded-lg bg-muted px-2" : undefined}><RequestCard request={request}>
      {view === "needs" ? <div className="flex flex-col gap-2">{rejecting === request.id ? <Field className="gap-2"><FieldLabel htmlFor={`comment-${request.id}`}>Rejection comment</FieldLabel><Textarea id={`comment-${request.id}`} value={comments[request.id] ?? ""} maxLength={500} onChange={(event) => setComments((current) => ({ ...current, [request.id]: event.target.value }))} /></Field> : null}<div className="flex flex-wrap gap-2"><Button disabled={pendingId === request.id} onClick={() => void decide(request, "approve")}>Approve</Button>{rejecting === request.id ? <Button variant="outline" disabled={pendingId === request.id} onClick={() => void decide(request, "reject")}>Reject</Button> : <Button variant="outline" onClick={() => setRejecting(request.id)}>Reject</Button>}</div></div> : null}
      {view === "waiting" && request.requester.id === context.user.id ? <Button variant="outline" disabled={pendingId === request.id} onClick={() => void withdraw(request)}>Withdraw request</Button> : null}
    </RequestCard></div>) : <p className="py-6 text-sm text-muted-foreground">Nothing in this view.</p>}</div> : null}
  </div>;
}

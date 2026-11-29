"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CURRENCY_MINOR_UNITS, parseDecimalToMinor } from "@/domain/money";
import type { AppContext } from "@/features/app/app-context";
import { ApiError, apiSend, getCurrencyForDate, getTaxonomy, submitExpense } from "./api";
import { draftStorageKey, legacyDraftKey, parseDraftEnvelope } from "./draft-storage";
import { contentFingerprint, createIdempotencyKey, foreignDetailForSubmit, nextIdempotency, preservedTime, SecureRandomUnavailableError } from "./expense-form";
import { formatLedger, minorToInput, previousLocalDate } from "./format";
import { inferCategoryLabel } from "./infer-category";
import type { CategoryView, CoarseTime, Expectation, ExpenseContentInput, Frequency, RevisionView, TagView } from "./types";

type Draft = {
  amount: string;
  description: string;
  originalText: string;
  date: string;
  currency: string;
  periodId: string;
  coarseTime: "" | CoarseTime;
  exactTime: string;
  storedRateNumerator: string;
  storedRateDenominator: string;
  storedRateDate: string;
  categoryId: string;
  categoryManual: boolean;
  frequency: Frequency;
  expectation: Expectation;
  tagIds: string[];
  participantIds: string[];
  foreignOpen: boolean;
  foreignRemoved: boolean;
  foreignAmount: string;
  foreignCurrency: string;
  foreignMode: "derived" | "manual";
  manualRate: string;
  idempotency: { key: string; fingerprint: string } | null;
};

const frequencies: Array<{ value: Exclude<Frequency, "unknown">; label: string }> = [
  { value: "recurring", label: "Recurring" },
  { value: "one_off", label: "One-off" },
];
const expectations: Array<{ value: Exclude<Expectation, "unknown">; label: string }> = [
  { value: "expected", label: "Expected" },
  { value: "unexpected", label: "Unexpected" },
];
const choiceClass = "h-12 w-full rounded-lg border bg-background px-3 text-base";

function storageKey(userId: string, householdId: string, expenseId?: string) {
  return draftStorageKey(userId, householdId, expenseId);
}

function activeCategory(categories: CategoryView[], label: string) {
  return categories.find((category) => category.archivedAt === null && category.label.localeCompare(label, undefined, { sensitivity: "accent" }) === 0);
}

export function seedFromRevision(revision: RevisionView): Partial<Draft> {
  return {
    amount: minorToInput(revision.ledgerAmountMinor, revision.ledgerCurrency), description: revision.description, originalText: revision.originalText, date: revision.expenseDate, currency: revision.ledgerCurrency, periodId: revision.currencyPeriodId,
    coarseTime: revision.coarseTime ?? "", exactTime: revision.exactTime ?? "", storedRateNumerator: revision.foreign?.rateNumerator ?? "", storedRateDenominator: revision.foreign?.rateDenominator ?? "", storedRateDate: revision.foreign?.rateDate ?? "", categoryId: revision.category?.id ?? "", categoryManual: true, frequency: revision.frequency, expectation: revision.expectation, tagIds: revision.tags.map((tag) => tag.id), participantIds: revision.participantUserIds,
    foreignOpen: false, foreignRemoved: false, foreignAmount: revision.foreign ? minorToInput(revision.foreign.amountMinor, revision.foreign.currency) : "", foreignCurrency: revision.foreign?.currency ?? "USD", foreignMode: revision.foreign?.source === "manual_rate" ? "manual" : "derived", manualRate: "",
  };
}

function blankDraft(context: AppContext, initial?: Partial<Draft>): Draft {
  return {
    amount: "", description: "", originalText: "", date: context.active.today, currency: context.active.defaultCurrency, periodId: "",
    coarseTime: "", exactTime: "", storedRateNumerator: "", storedRateDenominator: "", storedRateDate: "", categoryId: "", categoryManual: false, frequency: "unknown", expectation: "unknown", tagIds: [], participantIds: [context.user.id],
    foreignOpen: false, foreignRemoved: false, foreignAmount: "", foreignCurrency: "USD", foreignMode: "derived", manualRate: "", idempotency: null, ...initial,
  };
}

function classificationValue<T extends Frequency | Expectation>(value: string): T {
  if (value === "recurring" || value === "one_off" || value === "expected" || value === "unexpected") return value as T;
  return "unknown" as T;
}

export function RealCaptureScreen({ context, expenseId, expectedRevisionId, latestRevisionId, initialPeriodId, initial, onComplete, onCancel }: {
  context: AppContext;
  expenseId?: string;
  expectedRevisionId?: string;
  latestRevisionId?: string;
  initialPeriodId?: string;
  initial?: Partial<Draft>;
  onComplete?: (expenseId: string) => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const householdId = context.active.id;
  const key = storageKey(context.user.id, householdId, expenseId);
  const restored = typeof window === "undefined" ? null : readScopedDraft(key, { userId: context.user.id, householdId, expenseId: expenseId ?? null });
  const [frozenRevisionId] = useState<string | null>(restored?.expectedRevisionId ?? expectedRevisionId ?? null);
  const [baseline] = useState<Partial<Draft>>(initial ?? {});
  const [draft, setDraft] = useState<Draft>(() => {
    const base = blankDraft(context, initial);
    if (!restored) return expenseId ? { ...base, categoryManual: true } : base;
    const parsed = restored.draft;
    const participantIds = Array.isArray(parsed.participantIds) ? parsed.participantIds.filter((id) => typeof id === "string" && id.length > 0) : base.participantIds;
    return { ...base, ...parsed, participantIds, exactTime: typeof parsed.exactTime === "string" ? parsed.exactTime : base.exactTime, categoryManual: expenseId ? parsed.categoryManual ?? true : Boolean(parsed.categoryManual) };
  });
  const [categories, setCategories] = useState<CategoryView[]>([]);
  const [tags, setTags] = useState<TagView[]>([]);
  const [tagName, setTagName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDate, setPendingDate] = useState<{ date: string; currency: string; periodId: string } | null>(null);
  const [periodConfirmed, setPeriodConfirmed] = useState(false);
  const savingRef = useRef(false);
  const [moreOpen, setMoreOpen] = useState(draft.tagIds.length > 0 || draft.frequency !== "unknown" || draft.expectation !== "unknown" || Boolean(draft.foreignAmount));
  const currencyRequest = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const requestHousehold = householdId;
    getTaxonomy(requestHousehold, controller.signal).then((taxonomy) => {
      if (requestHousehold !== householdId) return;
      setCategories(taxonomy.categories);
      setTags(taxonomy.tags);
    }).catch((reason: unknown) => { if (!(reason instanceof DOMException)) setError("Categories could not be loaded."); });
    return () => controller.abort();
  }, [householdId]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = currencyRequest.current + 1;
    currencyRequest.current = requestId;
    const requestHousehold = householdId;
    const requestDate = draft.date;
    getCurrencyForDate(requestHousehold, requestDate, controller.signal).then((resolved) => {
      if (currencyRequest.current !== requestId) return;
      let confirmation: { date: string; currency: string; periodId: string } | null = null;
      setDraft((current) => {
        if (current.date !== requestDate) return current;
        if (!current.periodId) return { ...current, currency: resolved.currency, periodId: resolved.period.id };
        if (current.currency === resolved.currency && current.periodId === resolved.period.id) return current;
        if (current.amount.trim()) {
          confirmation = { date: current.date, currency: resolved.currency, periodId: resolved.period.id };
          return current;
        }
        return { ...current, currency: resolved.currency, periodId: resolved.period.id };
      });
      if (confirmation) setPendingDate(confirmation);
    }).catch((reason: unknown) => { if (!(reason instanceof DOMException) && currencyRequest.current === requestId) setError("The currency period for this date could not be loaded."); });
    return () => controller.abort();
  }, [householdId, draft.date]);

  useEffect(() => {
    for (const storedKey of Object.keys(sessionStorage)) if (legacyDraftKey(storedKey)) sessionStorage.removeItem(storedKey);
    sessionStorage.setItem(key, JSON.stringify({ schemaVersion: 2, userId: context.user.id, householdId, expenseId: expenseId ?? null, expectedRevisionId: frozenRevisionId, draft }));
  }, [context.user.id, draft, expenseId, frozenRevisionId, householdId, key]);

  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const others = context.members.filter((member) => draft.participantIds.includes(member.id) && member.id !== context.user.id);
  const selectableCategories = categories.filter((category) => category.archivedAt === null || category.id === draft.categoryId);
  const activeTags = tags.filter((tag) => tag.archivedAt === null || draft.tagIds.includes(tag.id));
  const foreignCurrencies = useMemo(() => Object.keys(CURRENCY_MINOR_UNITS).filter((code) => code !== draft.currency), [draft.currency]);
  const targetPeriodChanged = Boolean(expenseId && initialPeriodId && draft.periodId && draft.periodId !== initialPeriodId);
  const suggestion = !draft.categoryManual && !draft.categoryId ? inferCategoryLabel(draft.description) ?? "" : "";
  const inferredCategoryId = suggestion ? activeCategory(categories, suggestion)?.id ?? "" : "";
  const selectedCategoryId = draft.categoryId || inferredCategoryId;
  const revisionConflict = Boolean(expenseId && latestRevisionId && frozenRevisionId && latestRevisionId !== frozenRevisionId);
  const optionalCount = [draft.frequency !== "unknown", draft.expectation !== "unknown", draft.tagIds.length > 0, !draft.foreignRemoved && Boolean(draft.foreignAmount)].filter(Boolean).length;
  const seeded = baseline;
  const sameFinancial = Boolean(seeded && draft.amount === (seeded.amount ?? "") && draft.date === (seeded.date ?? draft.date) && draft.currency === (seeded.currency ?? draft.currency) && draft.categoryId === (seeded.categoryId ?? "") && draft.frequency === (seeded.frequency ?? draft.frequency) && draft.expectation === (seeded.expectation ?? draft.expectation) && draft.foreignAmount === (seeded.foreignAmount ?? "") && !draft.foreignRemoved && [...draft.participantIds].sort().join() === [...(seeded.participantIds ?? draft.participantIds)].sort().join() && [...draft.tagIds].sort().join() === [...(seeded.tagIds ?? [])].sort().join());
  const directMetadata = Boolean(expenseId && sameFinancial && draft.participantIds.includes(context.user.id));
  const saveLabel = saving ? "Saving…" : others.length && !directMetadata ? "Submit for approval" : "Save expense";

  const leave = (discard = false) => {
    if (discard) sessionStorage.removeItem(key);
    if (onCancel) { onCancel(); return; }
    const destination = sessionStorage.getItem("annoying-return-path") || "/";
    router.push(destination.startsWith("/") ? destination : "/");
  };

  const changeDate = async (date: string) => {
    if (!date || date > context.active.today) { setError("Choose today or an earlier household date."); return; }
    try {
      const resolved = await getCurrencyForDate(householdId, date);
      if (draft.amount.trim() && (resolved.currency !== draft.currency || (initialPeriodId && resolved.period.id !== draft.periodId && expenseId))) {
        setPendingDate({ date, currency: resolved.currency, periodId: resolved.period.id });
        return;
      }
      update({ date, currency: resolved.currency, periodId: resolved.period.id });
      setPeriodConfirmed(false);
      setError("");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "That date could not be checked.");
    }
  };

  const confirmDate = () => {
    if (!pendingDate) return;
    update({ date: pendingDate.date, currency: pendingDate.currency, periodId: pendingDate.periodId });
    setPendingDate(null);
    setPeriodConfirmed(false);
  };

  const toggleParticipant = (id: string) => {
    setDraft((current) => {
      const selected = current.participantIds.includes(id) ? current.participantIds.filter((item) => item !== id) : [...current.participantIds, id];
      return { ...current, participantIds: selected.length ? selected : current.participantIds };
    });
  };

  const confirmSuggestedCategory = async (label: string) => {
    try {
      const category = await apiCreateCategory(householdId, label);
      setCategories((current) => current.some((item) => item.id === category.id) ? current : [...current, category]);
      update({ categoryId: category.id, categoryManual: true });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Category was not created.");
    }
  };

  const addTag = async () => {
    const name = tagName.trim();
    if (!name) return;
    try {
      const payload = await apiCreateTag(householdId, name);
      setTags((current) => current.some((tag) => tag.id === payload.id) ? current : [...current, payload]);
      setDraft((current) => ({ ...current, tagIds: current.tagIds.includes(payload.id) ? current.tagIds : [...current.tagIds, payload.id] }));
      setTagName("");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Tag could not be saved.");
    }
  };

  const submit = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const description = draft.description.trim();
      if (!description) throw new Error("Add a description.");
      const ledgerAmountMinor = parseDecimalToMinor(draft.amount, draft.currency);
      if (!draft.date || draft.date > context.active.today) throw new Error("Choose today or an earlier household date.");
      if (targetPeriodChanged && !periodConfirmed) throw new Error("Confirm the target amount and currency before moving this expense to another currency period.");
      if (revisionConflict) throw new Error("This expense changed while you were editing. Review the latest version or discard this draft.");
      const categoryId = selectedCategoryId;
      const seeded = baseline;
      const time = preservedTime({ coarseTime: seeded?.coarseTime, exactTime: seeded?.exactTime || draft.exactTime }, draft.coarseTime);
      const foreign = foreignDetailForSubmit({
        removed: draft.foreignRemoved,
        original: seeded?.storedRateNumerator && seeded.foreignAmount ? {
          amountMinor: parseDecimalToMinor(seeded.foreignAmount, seeded.foreignCurrency || draft.foreignCurrency),
          currency: seeded.foreignCurrency || draft.foreignCurrency,
          rateNumerator: seeded.storedRateNumerator,
          rateDenominator: seeded.storedRateDenominator || "1",
          source: seeded.foreignMode === "manual" ? "manual_rate" : "derived_from_payment",
          rateDate: seeded.storedRateDate || null,
        } : null,
        ledgerAmount: draft.amount,
        ledgerCurrency: draft.currency,
        foreignAmount: draft.foreignAmount,
        foreignCurrency: draft.foreignCurrency,
        mode: draft.foreignMode,
        manualRate: draft.manualRate,
        originalLedgerAmount: seeded?.amount ?? draft.amount,
        originalLedgerCurrency: seeded?.currency ?? draft.currency,
        originalForeignAmount: seeded?.foreignAmount ?? "",
        originalForeignCurrency: seeded?.foreignCurrency ?? draft.foreignCurrency,
        originalMode: seeded?.foreignMode ?? draft.foreignMode,
        ledgerAmountMinor,
        rateDate: draft.date,
      });
      const originalText = (expenseId ? draft.originalText : description).trim() || description;
      const content: ExpenseContentInput = {
        ledgerAmountMinor, ledgerCurrency: draft.currency, expenseDate: draft.date, originalText, description,
        coarseTime: time.coarseTime, exactTime: time.exactTime, categoryId: categoryId || undefined, frequency: draft.frequency, expectation: draft.expectation,
        foreign, tagIds: [...draft.tagIds].sort(), participantUserIds: [...draft.participantIds].sort(),
      };
      const idempotency = nextIdempotency(draft.idempotency, contentFingerprint(content), createIdempotencyKey);
      update({ idempotency, categoryId, originalText });
      const result = await submitExpense({
        householdId, operation: expenseId ? "update" : "create", expenseId, expectedRevisionId: frozenRevisionId ?? undefined, idempotencyKey: idempotency.key, content,
        crossPeriodConfirmation: targetPeriodChanged ? { ledgerAmountMinor: content.ledgerAmountMinor, ledgerCurrency: content.ledgerCurrency } : undefined,
      });
      sessionStorage.removeItem(key);
      toast.success(result.status === "approved" ? "Expense saved" : "Submitted for approval");
      if (onComplete) onComplete(result.expenseId);
      else router.push("/activity");
    } catch (reason) {
      const message = reason instanceof ApiError ? reason.message : reason instanceof SecureRandomUnavailableError ? reason.message : "The expense was not saved. Your draft is still here.";
      setError(message);
      if (reason instanceof ApiError && reason.status === 409 && message.includes("already used")) update({ idempotency: null });
      if (reason instanceof ApiError && reason.status === 401) router.push("/login");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return <div className="min-h-svh bg-background text-foreground">
    <header className="sticky top-0 z-20 border-b bg-background/96 backdrop-blur-xl">
      <div className="mx-auto flex min-h-16 max-w-2xl items-center gap-3 px-4">
        <Button variant="ghost" size="icon" aria-label="Cancel expense" onClick={() => leave()}><ArrowLeft /></Button>
        <div className="min-w-0 flex-1"><h1 className="font-display text-xl font-semibold">{expenseId ? "Edit expense" : "New expense"}</h1><p className="truncate text-xs text-muted-foreground">{context.active.name} · {draft.currency}</p></div>
      </div>
    </header>
    <main className="mx-auto flex w-full max-w-2xl flex-col px-4 py-5 pb-36">
      <FieldGroup className="gap-6">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <Field className="min-w-0 gap-2"><FieldLabel htmlFor="capture-amount">Amount</FieldLabel><Input id="capture-amount" inputMode="decimal" autoComplete="off" value={draft.amount} onChange={(event) => { update({ amount: event.target.value }); setPeriodConfirmed(false); setError(""); }} placeholder="0.00" className="h-14 font-financial text-2xl" /></Field>
          <p className="pb-3 text-sm text-muted-foreground">Currency <span className="font-financial font-medium text-foreground">{draft.currency || "…"}</span></p>
        </div>
        <Field className="gap-2"><FieldLabel htmlFor="capture-description">Description</FieldLabel><Input id="capture-description" autoComplete="off" value={draft.description} onChange={(event) => update(expenseId ? { description: event.target.value } : { description: event.target.value, originalText: event.target.value })} placeholder="What was this expense?" className="h-12 text-base" /></Field>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <Field className="min-w-0 gap-2"><FieldLabel htmlFor="capture-date">Expense date</FieldLabel><Input id="capture-date" type="date" max={context.active.today} value={draft.date} onChange={(event) => void changeDate(event.target.value)} className="h-12 min-w-0 text-base" /><div className="flex gap-2"><Button type="button" variant="outline" size="sm" onClick={() => void changeDate(context.active.today)}>Today</Button><Button type="button" variant="outline" size="sm" onClick={() => void changeDate(previousLocalDate(context.active.today))}>Yesterday</Button></div></Field>
          <Field className="min-w-0 gap-2"><FieldLabel htmlFor="capture-time">Time of day</FieldLabel><select id="capture-time" value={draft.coarseTime} onChange={(event) => update({ coarseTime: event.target.value as Draft["coarseTime"] })} className={choiceClass}><option value="">{"\u00a0"}</option><option value="morning">Morning</option><option value="afternoon">Afternoon</option><option value="evening">Evening</option></select></Field>
        </div>
        <section aria-labelledby="participants-heading" className="flex flex-col gap-2"><h2 id="participants-heading" className="text-sm font-medium">Participants</h2><div className="flex flex-col gap-2">{context.members.map((member) => <Button key={member.id} type="button" variant={draft.participantIds.includes(member.id) ? "default" : "outline"} aria-pressed={draft.participantIds.includes(member.id)} className="h-12 justify-start" onClick={() => toggleParticipant(member.id)}>{member.name}</Button>)}</div></section>
        <Field className="gap-2"><FieldLabel htmlFor="capture-category">Category</FieldLabel><select id="capture-category" value={selectedCategoryId} onChange={(event) => update({ categoryId: event.target.value, categoryManual: true })} className={choiceClass}><option value="">Unclassified</option>{selectableCategories.map((category) => <option key={category.id} value={category.id} disabled={category.archivedAt !== null}>{category.label}{category.archivedAt !== null ? " (archived)" : ""}</option>)}</select>{suggestion && !inferredCategoryId ? <p className="text-sm">Suggested: {suggestion}. <Button type="button" variant="outline" size="sm" onClick={() => void confirmSuggestedCategory(suggestion)}>Create {suggestion}</Button></p> : null}</Field>
        <div className="flex flex-col gap-3">
          <Button type="button" variant="outline" aria-expanded={moreOpen} onClick={() => setMoreOpen((value) => !value)}>More details{optionalCount ? ` · ${optionalCount}` : ""}</Button>
          {moreOpen ? <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field className="gap-2"><FieldLabel>Frequency</FieldLabel><ToggleGroup type="single" value={draft.frequency === "unknown" ? "" : draft.frequency} onValueChange={(value) => update({ frequency: classificationValue(value) })} variant="outline" aria-label="Frequency" className="grid grid-cols-2">{frequencies.map((option) => <ToggleGroupItem key={option.value} value={option.value} className="min-h-11 px-1">{option.label}</ToggleGroupItem>)}</ToggleGroup></Field>
              <Field className="gap-2"><FieldLabel>Expectation</FieldLabel><ToggleGroup type="single" value={draft.expectation === "unknown" ? "" : draft.expectation} onValueChange={(value) => update({ expectation: classificationValue(value) })} variant="outline" aria-label="Expectation" className="grid grid-cols-2">{expectations.map((option) => <ToggleGroupItem key={option.value} value={option.value} className="min-h-11 px-1">{option.label}</ToggleGroupItem>)}</ToggleGroup></Field>
            </div>
            <section aria-labelledby="tags-heading" className="flex flex-col gap-3"><h2 id="tags-heading" className="text-sm font-medium">Tags</h2><div className="flex flex-wrap gap-2">{activeTags.map((tag) => <Button key={tag.id} type="button" size="sm" variant={draft.tagIds.includes(tag.id) ? "default" : "outline"} aria-pressed={draft.tagIds.includes(tag.id)} disabled={tag.archivedAt !== null && !draft.tagIds.includes(tag.id)} onClick={() => update({ tagIds: draft.tagIds.includes(tag.id) ? draft.tagIds.filter((id) => id !== tag.id) : [...draft.tagIds, tag.id] })}>{tag.name}{tag.archivedAt !== null ? " archived" : ""}</Button>)}</div><div className="flex gap-2"><Input aria-label="New tag" value={tagName} onChange={(event) => setTagName(event.target.value)} className="h-11 text-base" placeholder="Add a tag" /><Button type="button" variant="outline" onClick={() => void addTag()} disabled={!tagName.trim()}>Add</Button></div></section>
            <section aria-labelledby="foreign-heading" className="flex flex-col gap-3"><div className="flex items-center justify-between gap-3"><h2 id="foreign-heading" className="text-sm font-medium">Foreign purchase</h2><Button type="button" variant="outline" size="sm" aria-expanded={draft.foreignOpen} onClick={() => update({ foreignOpen: !draft.foreignOpen })}>{draft.foreignOpen ? "Hide foreign details" : draft.foreignAmount && !draft.foreignRemoved ? "Edit foreign details" : "Add foreign details"}</Button>{draft.foreignAmount && !draft.foreignRemoved ? <Button type="button" variant="ghost" size="sm" onClick={() => update({ foreignRemoved: true, foreignOpen: false, foreignAmount: "" })}>Remove</Button> : null}</div>{draft.foreignOpen ? <div className="flex flex-col gap-3"><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field className="gap-2"><FieldLabel htmlFor="foreign-amount">Foreign amount</FieldLabel><Input id="foreign-amount" inputMode="decimal" value={draft.foreignAmount} onChange={(event) => update({ foreignAmount: event.target.value, foreignRemoved: false })} className="h-12 text-base" /></Field><Field className="gap-2"><FieldLabel htmlFor="foreign-currency">Foreign currency</FieldLabel><select id="foreign-currency" value={draft.foreignCurrency} onChange={(event) => update({ foreignCurrency: event.target.value, foreignRemoved: false })} className={choiceClass}>{foreignCurrencies.map((code) => <option key={code} value={code}>{code}</option>)}</select></Field></div><ToggleGroup type="single" value={draft.foreignMode} onValueChange={(value) => value && update({ foreignMode: value as Draft["foreignMode"] })} variant="outline" aria-label="Exchange rate source"><ToggleGroupItem value="derived" className="min-h-11">From both amounts</ToggleGroupItem><ToggleGroupItem value="manual" className="min-h-11">Exact rate</ToggleGroupItem></ToggleGroup>{draft.foreignMode === "manual" ? <Field className="gap-2"><FieldLabel htmlFor="manual-rate">Exact rate</FieldLabel><Input id="manual-rate" inputMode="decimal" value={draft.manualRate} onChange={(event) => update({ manualRate: event.target.value })} className="h-12 text-base" /></Field> : null}</div> : null}</section>
          </div> : null}
        </div>
        {revisionConflict ? <Alert><AlertTitle>This expense changed</AlertTitle><AlertDescription className="flex flex-col gap-3">Your edits are still here. They were not applied to the newer version.<span className="flex gap-2"><Button type="button" variant="outline" size="sm" onClick={() => leave(true)}>Discard draft</Button><Button type="button" variant="outline" size="sm" onClick={() => leave()}>Review latest</Button></span></AlertDescription></Alert> : null}
        {targetPeriodChanged ? <Alert><AlertTitle>Currency period change</AlertTitle><AlertDescription className="flex flex-col gap-3"><span>Previous confirmed currency period stays unchanged until you confirm this target: {draft.amount ? formatLedger(safeMinor(draft.amount, draft.currency), draft.currency) : draft.currency}.</span><Button type="button" variant={periodConfirmed ? "default" : "outline"} aria-pressed={periodConfirmed} onClick={() => setPeriodConfirmed((value) => !value)}>{periodConfirmed ? "Target amount and currency confirmed" : "Confirm target amount and currency"}</Button></AlertDescription></Alert> : null}
      </FieldGroup>
    </main>
    <footer className="sticky bottom-0 z-20 border-t bg-background px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        {error ? <Alert variant="destructive"><AlertTitle>Expense needs attention</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
        <Button type="button" className="h-12 w-full text-base" onClick={() => void submit()} disabled={saving}>{saveLabel}</Button>
      </div>
    </footer>
    <Dialog open={pendingDate !== null} onOpenChange={(open) => { if (!open) setPendingDate(null); }}>
      <DialogContent><DialogHeader><DialogTitle>Confirm amount and currency</DialogTitle><DialogDescription>This date uses {pendingDate?.currency}. The amount you typed stays as entered and is not converted from {draft.currency}.</DialogDescription></DialogHeader><p className="text-sm">Record {draft.amount || "the amount"} as {pendingDate?.currency}?</p><DialogFooter><Button variant="outline" onClick={() => setPendingDate(null)}>Keep {draft.date}</Button><Button onClick={confirmDate}>Use {pendingDate?.currency}</Button></DialogFooter></DialogContent>
    </Dialog>
  </div>;
}

function readScopedDraft(key: string, scope: { userId: string; householdId: string; expenseId: string | null }) {
  if (typeof sessionStorage === "undefined") return null;
  for (const storedKey of Object.keys(sessionStorage)) if (legacyDraftKey(storedKey)) sessionStorage.removeItem(storedKey);
  const stored = sessionStorage.getItem(key);
  return stored ? parseDraftEnvelope<Draft>(stored, scope) : null;
}

function safeMinor(amount: string, currency: string) {
  try { return parseDecimalToMinor(amount, currency); } catch { return 0; }
}

async function apiCreateTag(householdId: string, name: string) {
  const payload = await apiSend("/api/taxonomy", "POST", { householdId, kind: "tag", name });
  if (!payload || typeof payload !== "object" || !("tag" in payload)) throw new ApiError("Tag was incomplete.", 500);
  const tag = payload.tag;
  if (!tag || typeof tag !== "object" || !("id" in tag) || !("name" in tag)) throw new ApiError("Tag was incomplete.", 500);
  return { id: String(tag.id), name: String(tag.name), archivedAt: null };
}

async function apiCreateCategory(householdId: string, label: string): Promise<CategoryView> {
  const payload = await apiSend("/api/taxonomy", "POST", { householdId, kind: "category", label });
  if (!payload || typeof payload !== "object" || !("category" in payload)) throw new ApiError("Category was incomplete.", 500);
  const category = payload.category;
  if (!category || typeof category !== "object" || !("id" in category) || !("label" in category)) throw new ApiError("Category was incomplete.", 500);
  const record = category as Record<string, unknown>;
  return { id: String(record.id), key: typeof record.key === "string" ? record.key : String(record.id), label: String(record.label), iconKey: typeof record.iconKey === "string" ? record.iconKey : "book-open", colorKey: typeof record.colorKey === "string" ? record.colorKey : "chart-7", sortOrder: typeof record.sortOrder === "number" ? record.sortOrder : 0, archivedAt: null };
}

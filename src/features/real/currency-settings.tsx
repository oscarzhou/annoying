"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import type { AppContext } from "@/features/app/app-context";
import { CURRENCY_MINOR_UNITS } from "@/domain/money";
import { ApiError, apiSend, getCurrencyView } from "./api";
import { formatLocalDate, previousLocalDate } from "./format";
import { useHouseholdGet } from "./use-household-get";

export function CurrencySettings({ context, refreshKey }: { context: AppContext; refreshKey: number }) {
  const router = useRouter();
  const owner = context.active.role === "owner";
  const load = useCallback((signal: AbortSignal) => getCurrencyView(context.active.id, signal), [context.active.id]);
  const currency = useHouseholdGet(context.active.id, refreshKey, load);
  const [nextCurrency, setNextCurrency] = useState("AUD");
  const [sameDay, setSameDay] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const view = currency.data;
  const effectiveFrom = view ? (sameDay ? view.today : view.nextDay) : context.active.nextDay;

  const save = async () => {
    if (!view) return;
    setSaving(true);
    setError("");
    try {
      await apiSend("/api/currency-periods", "POST", { householdId: context.active.id, currency: nextCurrency, effectiveFrom });
      toast.success("Currency change scheduled");
      router.refresh();
      currency.retry();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Currency could not be changed.");
    } finally { setSaving(false); }
  };

  return <section className="mb-7" aria-labelledby="currency-period"><h2 id="currency-period" className="mb-3 font-semibold">Currency period</h2>
    {currency.error ? <Alert variant="destructive"><AlertTitle>Currency unavailable</AlertTitle><AlertDescription>{currency.error}</AlertDescription></Alert> : null}
    {view ? <div className="flex flex-col gap-4 rounded-xl border bg-card p-4"><p className="text-sm">Effective today, {formatLocalDate(view.today)}: <span className="font-financial">{view.effectiveCurrency}</span></p>{view.scheduled ? <p className="text-sm">Scheduled: {view.scheduled.currency} from {formatLocalDate(view.scheduled.effectiveFrom)}. No further change is needed for it to take effect.</p> : null}
      {owner && !view.scheduled ? <FieldGroup><Field className="gap-2"><FieldLabel htmlFor="next-currency">New currency</FieldLabel><select id="next-currency" value={nextCurrency} onChange={(event) => setNextCurrency(event.target.value)} className="h-12 rounded-lg border bg-background px-3 text-base">{Object.keys(CURRENCY_MINOR_UNITS).map((code) => <option key={code} value={code}>{code}</option>)}</select></Field><Field className="gap-2"><FieldLabel>Effective date</FieldLabel><div className="flex flex-col gap-2"><Button type="button" variant={sameDay ? "outline" : "default"} aria-pressed={!sameDay} onClick={() => setSameDay(false)}>Next household day · {formatLocalDate(view.nextDay)}</Button><Button type="button" variant={sameDay ? "default" : "outline"} aria-pressed={sameDay} onClick={() => setSameDay(true)}>Today, only if no affected expense exists</Button></div></Field><Alert><AlertTitle>Confirm this currency change</AlertTitle><AlertDescription><span className="block">The {view.effectiveCurrency} period includes dates through {formatLocalDate(previousLocalDate(effectiveFrom))}.</span><span className="block">{nextCurrency} starts on {formatLocalDate(effectiveFrom)}.</span><span className="block">Historical amounts stay as recorded. Nothing is reconverted.</span><span className="block">Reports keep a separate total for each currency.</span></AlertDescription></Alert>{error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}<Button className="w-fit" disabled={saving || nextCurrency === view.effectiveCurrency} onClick={() => void save()}>{saving ? "Saving…" : "Schedule currency change"}</Button></FieldGroup> : null}
      {!owner ? <Alert><AlertTitle>Owner setting</AlertTitle><AlertDescription>Members can see the effective currency. Only a current Owner can change it.</AlertDescription></Alert> : null}
    </div> : null}
  </section>;
}

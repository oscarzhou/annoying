"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { CurrencyPicker } from "@/features/capture/capture-pickers";

export function NewHouseholdForm() {
  const router = useRouter();
  const [currency, setCurrency] = useState("NZD");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <form onSubmit={async (event) => {
      event.preventDefault();
      if (pending) return;
      setPending(true);
      setError("");
      const data = Object.fromEntries(new FormData(event.currentTarget));
      const response = await fetch("/api/households", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Household could not be created.");
        setPending(false);
        return;
      }
      router.replace("/");
      router.refresh();
    }}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="name">Household name</FieldLabel>
          <Input id="name" name="name" autoComplete="organization" minLength={2} maxLength={80} required />
        </Field>
        <input type="hidden" name="currency" value={currency} />
        <CurrencyPicker value={currency} onChange={setCurrency} recent={[]} />
        <Field>
          <FieldLabel htmlFor="timezone">Timezone</FieldLabel>
          <Input id="timezone" name="timezone" autoComplete="off" defaultValue="Pacific/Auckland" required />
        </Field>
        {error ? <Alert variant="destructive" aria-live="polite"><AlertTitle>Could not create household</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create household"}</Button>
      </FieldGroup>
    </form>
  );
}

"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordField } from "./password-field";

async function setupError(response: Response) {
  const payload = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof payload?.error === "string" ? payload.error : "Setup failed.";
}

export function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return <form onSubmit={async (event) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));
      const response = await fetch("/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      if (!response.ok) { setError(await setupError(response)); setPending(false); return; }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Setup failed.");
      setPending(false);
    }
  }}><FieldGroup><Field><FieldLabel htmlFor="setup-token">Operator setup token</FieldLabel><Input id="setup-token" name="setupToken" type="password" autoComplete="off" required /></Field><Field><FieldLabel htmlFor="name">Your name</FieldLabel><Input id="name" name="name" autoComplete="name" required /></Field><Field><FieldLabel htmlFor="email">Email</FieldLabel><Input id="email" name="email" type="email" inputMode="email" autoComplete="email" spellCheck={false} required /></Field><PasswordField description="At least 12 characters. Account recovery is operator-assisted in M3." /><Field><FieldLabel htmlFor="household-name">Household name</FieldLabel><Input id="household-name" name="householdName" autoComplete="organization" defaultValue="Our Household" required /></Field><div className="grid grid-cols-2 gap-3"><Field><FieldLabel htmlFor="currency">Currency</FieldLabel><Input id="currency" name="currency" defaultValue="NZD" maxLength={3} required /></Field><Field><FieldLabel htmlFor="timezone">Timezone</FieldLabel><Input id="timezone" name="timezone" defaultValue="Pacific/Auckland" required /></Field></div>{error ? <Alert variant="destructive" aria-live="polite"><AlertTitle>Setup did not complete</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}<Button type="submit" disabled={pending}>{pending ? "Creating household…" : "Create first household"}</Button></FieldGroup></form>;
}

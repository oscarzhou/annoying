"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

function invitationToken(value: string) {
  const clean = value.trim();
  if (!clean) return "";
  try { return new URL(clean, window.location.origin).searchParams.get("token") ?? clean; }
  catch { return clean; }
}

export function RestrictedAccount({ email }: { email: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  return (
    <FieldGroup>
      <Alert>
        <AlertTitle>Household invitation required</AlertTitle>
        <AlertDescription>{email} is signed in but does not currently belong to a household. Use a valid invitation link to continue.</AlertDescription>
      </Alert>
      <form className="flex flex-col gap-4" onSubmit={(event) => {
        event.preventDefault();
        const token = invitationToken(new FormData(event.currentTarget).get("invitation")?.toString() ?? "");
        if (token.length < 32) { setError("Enter a valid invitation link or token."); return; }
        router.push(`/invite?token=${encodeURIComponent(token)}`);
      }}>
        <Field data-invalid={Boolean(error)}>
          <FieldLabel htmlFor="invitation">Invitation link</FieldLabel>
          <Input id="invitation" name="invitation" autoComplete="off" aria-invalid={Boolean(error)} placeholder="Paste invitation link" />
          {error ? <p className="text-sm text-destructive" aria-live="polite">{error}</p> : null}
        </Field>
        <Button type="submit">Continue with invitation</Button>
      </form>
      <Button variant="outline" onClick={async () => { await authClient.signOut(); router.replace("/login"); router.refresh(); }}>
        <LogOut data-icon="inline-start" />Log out
      </Button>
    </FieldGroup>
  );
}

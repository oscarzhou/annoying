"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { PasswordField } from "./password-field";
export function LoginForm() { const router = useRouter(); const search = useSearchParams(); const [error, setError] = useState(""); const [pending, setPending] = useState(false); return <form onSubmit={async (event) => { event.preventDefault(); if (pending) return; setPending(true); setError(""); const data = new FormData(event.currentTarget); const result = await authClient.signIn.email({ email: String(data.get("email")), password: String(data.get("password")), rememberMe: true }); if (result.error) { setError("Email or password is incorrect."); setPending(false); return; } const target = search.get("returnTo"); router.replace(target?.startsWith("/") && !target.startsWith("//") ? target : "/"); router.refresh(); }}><FieldGroup><Field><FieldLabel htmlFor="email">Email</FieldLabel><Input id="email" name="email" type="email" inputMode="email" autoComplete="email" spellCheck={false} required /></Field><PasswordField />{error ? <Alert variant="destructive" aria-live="polite"><AlertTitle>Sign in failed</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}<Button type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button></FieldGroup></form>; }

"use client";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
export function PasswordField({ id = "password", description }: { id?: string; description?: string }) { const [visible, setVisible] = useState(false); return <Field><FieldLabel htmlFor={id}>Password</FieldLabel><InputGroup><InputGroupInput id={id} name="password" type={visible ? "text" : "password"} autoComplete={description ? "new-password" : "current-password"} minLength={12} required /><InputGroupAddon align="inline-end"><InputGroupButton type="button" variant="ghost" size="icon-xs" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible((value) => !value)}>{visible ? <EyeOff /> : <Eye />}</InputGroupButton></InputGroupAddon></InputGroup>{description ? <FieldDescription>{description}</FieldDescription> : null}</Field>; }

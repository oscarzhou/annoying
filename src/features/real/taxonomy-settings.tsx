"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { AppContext } from "@/features/app/app-context";
import { ApiError, apiSend, getTaxonomy } from "./api";
import { CategoryMark } from "./category-mark";
import { useHouseholdGet } from "./use-household-get";

export function TaxonomySettings({ context, refreshKey }: { context: AppContext; refreshKey: number }) {
  const load = useCallback((signal: AbortSignal) => getTaxonomy(context.active.id, signal), [context.active.id]);
  const taxonomy = useHouseholdGet(context.active.id, refreshKey, load);
  const [categoryLabel, setCategoryLabel] = useState("");
  const [renameId, setRenameId] = useState("");
  const [renameLabel, setRenameLabel] = useState("");
  const [tagName, setTagName] = useState("");
  const [error, setError] = useState("");

  const change = async (body: Record<string, unknown>) => {
    setError("");
    try {
      await apiSend("/api/taxonomy", body.id ? "PATCH" : "POST", { householdId: context.active.id, ...body });
      toast.success("Categories updated");
      setCategoryLabel("");
      setTagName("");
      taxonomy.retry();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "That change was not saved.");
    }
  };

  return <section className="mb-7" aria-labelledby="taxonomy"><div className="mb-3 flex items-center justify-between gap-3"><h2 id="taxonomy" className="font-semibold">Categories and tags</h2><Button variant="outline" size="sm" asChild><Link href="/settings">Back to settings</Link></Button></div>
    <p className="mb-3 text-xs text-muted-foreground">Archived items stay on historical expenses and cannot be newly assigned.</p>
    {error ? <Alert className="mb-3" variant="destructive"><AlertTitle>Not saved</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
    {taxonomy.error ? <Alert variant="destructive"><AlertDescription>{taxonomy.error}</AlertDescription></Alert> : null}
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <ul className="flex flex-col">{taxonomy.data?.categories.map((category) => <li key={category.id} className="flex min-h-14 items-center gap-3 border-b py-2"><CategoryMark label={category.label} iconKey={category.iconKey} colorKey={category.colorKey} /><span className="min-w-0 flex-1 truncate text-sm">{category.label}{category.archivedAt !== null ? " · archived" : ""}</span>{category.archivedAt === null ? <Button variant="outline" size="sm" onClick={() => void change({ kind: "category", id: category.id, archived: true })}>Archive</Button> : null}</li>)}</ul>
      <Field className="gap-2"><FieldLabel htmlFor="new-category">New category</FieldLabel><div className="flex gap-2"><Input id="new-category" value={categoryLabel} onChange={(event) => setCategoryLabel(event.target.value)} className="h-11 text-base" /><Button type="button" variant="outline" disabled={!categoryLabel.trim()} onClick={() => void change({ kind: "category", label: categoryLabel })}>Add category</Button></div></Field>
      <Field className="gap-2"><FieldLabel htmlFor="rename-category">Rename category</FieldLabel><div className="flex flex-col gap-2 sm:flex-row"><select id="rename-category-id" aria-label="Category to rename" value={renameId} onChange={(event) => setRenameId(event.target.value)} className="h-11 rounded-lg border bg-background px-3 text-base"><option value="">Choose</option>{taxonomy.data?.categories.filter((category) => category.archivedAt === null).map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}</select><Input id="rename-category" value={renameLabel} onChange={(event) => setRenameLabel(event.target.value)} className="h-11 text-base" /><Button type="button" variant="outline" disabled={!renameId || !renameLabel.trim()} onClick={() => void change({ kind: "category", id: renameId, label: renameLabel })}>Rename</Button></div></Field>
      <ul className="flex flex-col">{taxonomy.data?.tags.map((tag) => <li key={tag.id} className="flex min-h-12 items-center gap-3 border-b py-2"><span className="min-w-0 flex-1 truncate text-sm">{tag.name}{tag.archivedAt !== null ? " · archived" : ""}</span>{tag.archivedAt === null ? <Button variant="outline" size="sm" onClick={() => void change({ kind: "tag", id: tag.id, archived: true })}>Archive</Button> : null}</li>)}</ul>
      <Field className="gap-2"><FieldLabel htmlFor="new-tag">New tag</FieldLabel><div className="flex gap-2"><Input id="new-tag" value={tagName} onChange={(event) => setTagName(event.target.value)} className="h-11 text-base" /><Button type="button" variant="outline" disabled={!tagName.trim()} onClick={() => void change({ kind: "tag", name: tagName })}>Add tag</Button></div></Field>
    </div>
  </section>;
}

import Link from "next/link";
import { CategoryMark } from "./category-mark";
import { formatLedger, formatLocalDate } from "./format";
import type { ActualExpense } from "./types";

export function ExpenseRow({ expense }: { expense: ActualExpense }) {
  return <Link href={`/expenses/${expense.id}`} className="flex min-h-14 w-full items-center gap-3 rounded-md py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
    <CategoryMark label={expense.category?.label ?? "Unclassified"} iconKey={expense.category?.iconKey} colorKey={expense.category?.colorKey} />
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{expense.description}</span><span className="block truncate text-xs text-muted-foreground">{expense.participants.map((person) => person.name).join(", ")} · {formatLocalDate(expense.expenseDate)}</span></span>
    <span className="shrink-0 font-financial text-sm">{formatLedger(expense.amountMinor, expense.currency)}</span>
  </Link>;
}

"use client";

import { Plus, Settings } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const CREATE_HOUSEHOLD = "__create_household__";
const MANAGE_HOUSEHOLDS = "__manage_households__";

export type HouseholdOption = {
  id: string;
  name: string;
  role: "owner" | "member";
  defaultCurrency: string;
};

export function HouseholdSelector({ active, households }: { active: HouseholdOption; households: HouseholdOption[] }) {
  const router = useRouter();

  async function selectHousehold(value: string) {
    if (value === CREATE_HOUSEHOLD) {
      router.push("/households/new");
      return;
    }
    if (value === MANAGE_HOUSEHOLDS) {
      router.push("/settings#household");
      return;
    }

    const response = await fetch("/api/households/select", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ householdId: value }),
    });
    if (!response.ok) {
      toast.error("Household could not be selected");
      return;
    }
    router.refresh();
  }

  return (
    <Select value={active.id} onValueChange={selectHousehold}>
      <SelectTrigger aria-label="Current household" className="min-w-0 flex-1 border-0 bg-transparent sm:max-w-72">
        <SelectValue>{active.name}</SelectValue>
      </SelectTrigger>
      <SelectContent className="w-[min(22rem,calc(100vw-2rem))]">
        <SelectGroup>
          <SelectLabel>Your households</SelectLabel>
          {households.map((item) => (
            <SelectItem key={item.id} value={item.id} textValue={item.name} className="min-h-14">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.name}</span>
                <span className="block text-xs capitalize text-muted-foreground">{item.role} · {item.defaultCurrency}</span>
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectItem value={CREATE_HOUSEHOLD} className="min-h-12 text-primary">
            <Plus aria-hidden="true" />
            Create household
          </SelectItem>
          <SelectItem value={MANAGE_HOUSEHOLDS} className="min-h-12">
            <Settings aria-hidden="true" />
            Manage current household
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

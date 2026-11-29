import { BookOpen, Car, CircleHelp, Clapperboard, Gift, GraduationCap, HeartPulse, House, Luggage, Receipt, ShieldCheck, ShoppingBag, ShoppingBasket, Soup, Sparkles, Users, UtilityPole } from "lucide-react";
import { cn } from "@/lib/utils";

const icons = {
  house: House,
  "shopping-basket": ShoppingBasket,
  car: Car,
  soup: Soup,
  users: Users,
  "utility-pole": UtilityPole,
  "heart-pulse": HeartPulse,
  "shopping-bag": ShoppingBag,
  clapperboard: Clapperboard,
  receipt: Receipt,
  luggage: Luggage,
  "graduation-cap": GraduationCap,
  "shield-check": ShieldCheck,
  gift: Gift,
  sparkles: Sparkles,
  "book-open": BookOpen,
} as const;

const colors: Record<string, string> = {
  "chart-2": "bg-chart-2/10 text-chart-2",
  "chart-3": "bg-chart-3/10 text-chart-3",
  "chart-4": "bg-chart-4/10 text-chart-4",
  "chart-5": "bg-chart-5/10 text-chart-5",
  "chart-6": "bg-chart-6/10 text-chart-6",
  "chart-7": "bg-chart-7/10 text-chart-7",
  "chart-8": "bg-chart-8/10 text-chart-8",
};

export function CategoryMark({ iconKey, colorKey, label }: { iconKey?: string; colorKey?: string; label: string }) {
  const Icon = (iconKey && iconKey in icons ? icons[iconKey as keyof typeof icons] : CircleHelp);
  return <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", colorKey ? colors[colorKey] ?? "bg-muted text-muted-foreground" : "bg-muted text-muted-foreground")}><Icon className="size-4" aria-hidden="true" /><span className="sr-only">{label}</span></span>;
}

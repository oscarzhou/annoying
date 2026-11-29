import { notFound } from "next/navigation";
import { env } from "@/lib/env";
import { PrototypeApp } from "@/features/prototype/prototype-app";
export const dynamic = "force-dynamic";
export default function DemoPage() { if (!env.allowDemoMode) notFound(); return <PrototypeApp />; }

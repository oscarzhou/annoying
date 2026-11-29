import { notFound } from "next/navigation";
import { env } from "@/lib/env";
import { PrototypeApp } from "@/features/prototype/prototype-app";
export const dynamic = "force-dynamic";
export default async function DemoScreenPage({ params }: { params: Promise<{ screen: string }> }) { const { screen } = await params; if (!env.allowDemoMode || !["activity", "insights", "settings", "capture"].includes(screen)) notFound(); return <PrototypeApp />; }

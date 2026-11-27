import { instanceStatus } from "@/features/auth/server";
export async function GET() { const state = await instanceStatus(); return Response.json({ initialized: state?.status === "initialized", status: state?.status ?? "missing" }); }

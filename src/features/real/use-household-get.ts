"use client";

import { useEffect, useState } from "react";
import { ApiError } from "./api";

export function useHouseholdGet<T>(householdId: string, refreshKey: number, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${householdId}:${refreshKey}:${attempt}`;
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key: "", data: null, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    load(controller.signal).then((value) => {
      if (active) setState({ key: requestKey, data: value, error: "" });
    }).catch((reason: unknown) => {
      if (!active || (reason instanceof DOMException && reason.name === "AbortError")) return;
      setState({ key: requestKey, data: null, error: reason instanceof ApiError ? reason.message : "Could not load this household." });
    });
    return () => { active = false; controller.abort(); };
  }, [requestKey, load]);
  const current = state.key === requestKey;
  return { data: current ? state.data : null, error: current ? state.error : "", loading: !current, retry: () => setAttempt((value) => value + 1) };
}

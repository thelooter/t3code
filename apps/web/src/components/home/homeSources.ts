// Frontier (review queue) and thb-dashboard (classes, deadlines, loans) read straight from the
// browser. Both servers allow the t3code://app origin. The thb token is a read-only API token
// kept in this device's local storage.
import * as Schema from "effect/Schema";
import { useEffect, useState } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import type { FrontierSubject, ThbClass, ThbDeadline, ThbLoan } from "./homeTimeline.logic";

const HomeSources = Schema.Struct({
  frontierUrl: Schema.String,
  thbUrl: Schema.String,
  thbToken: Schema.String,
});
export type HomeSources = typeof HomeSources.Type;

const DEFAULT_SOURCES: HomeSources = {
  frontierUrl: "http://127.0.0.1:4870",
  thbUrl: "http://192.168.178.148",
  thbToken: "",
};

export function useHomeSources() {
  return useLocalStorage("t3code.home.sources", DEFAULT_SOURCES, HomeSources);
}

const REFRESH_MS = 5 * 60_000;

export type Loaded<A> =
  | { readonly status: "off" }
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "ready"; readonly data: A; readonly at: Date };

/**
 * Runs `load(params)` now, every five minutes and when `params` change; keeps the last answer
 * while refreshing. `load` must be a module-level function so the effect never restarts for it.
 */
function usePolled<P, A>(
  params: P | null,
  load: (params: P, signal: AbortSignal) => Promise<A>,
): Loaded<A> {
  const key = params === null ? null : JSON.stringify(params);
  const [state, setState] = useState<{ key: string | null; value: Loaded<A> }>({
    key: null,
    value: { status: "off" },
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls an external HTTP service and stores its answer
  useEffect(() => {
    if (key === null) return;
    const input = JSON.parse(key) as P;
    const controller = new AbortController();
    const run = () =>
      load(input, controller.signal).then(
        (data) => setState({ key, value: { status: "ready", data, at: new Date() } }),
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setState((prev) =>
            prev.key === key && prev.value.status === "ready"
              ? prev
              : { key, value: { status: "error", message: describe(error) } },
          );
        },
      );
    void run();
    const timer = setInterval(run, REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [key, load]);
  if (key === null) return { status: "off" };
  return state.key === key ? state.value : { status: "loading" };
}

function describe(error: unknown): string {
  if (error instanceof TypeError) return "unreachable (offline, blocked or no CORS)";
  return error instanceof Error ? error.message : String(error);
}

async function getJson<A>(url: string, signal: AbortSignal, token?: string): Promise<A> {
  const res = await fetch(url, {
    signal,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim());
  return (await res.json()) as A;
}

const base = (url: string) => url.trim().replace(/\/+$/, "");

interface FrontierQueue {
  readonly date: string;
  readonly due: ReadonlyArray<string>;
  readonly next: ReadonlyArray<{ readonly kind: string }>;
  readonly states: Readonly<Record<string, { readonly due?: boolean; readonly next?: string }>>;
}

async function loadFrontier(url: string, signal: AbortSignal): Promise<FrontierSubject[]> {
  const subjects = await getJson<Array<{ id: string; name: string }>>(
    `${url}/api/subjects`,
    signal,
  );
  return Promise.all(
    subjects.map(async (s) => {
      const q = await getJson<FrontierQueue>(
        `${url}/api/subjects/${encodeURIComponent(s.id)}/queue`,
        signal,
      );
      const tasks: Record<string, number> = {};
      for (const t of q.next) tasks[t.kind] = (tasks[t.kind] ?? 0) + 1;
      const upcoming = Object.values(q.states).flatMap((st) =>
        !st.due && st.next !== undefined && st.next > q.date ? [st.next] : [],
      );
      return { id: s.id, name: s.name, due: q.due.length, tasks, upcoming };
    }),
  );
}

export function useFrontier(sources: HomeSources): Loaded<ReadonlyArray<FrontierSubject>> {
  const url = base(sources.frontierUrl);
  return usePolled(url || null, loadFrontier);
}

export interface ThbData {
  readonly classes: ReadonlyArray<ThbClass>;
  readonly deadlines: ReadonlyArray<ThbDeadline>;
  readonly loans: ReadonlyArray<ThbLoan>;
  readonly sync: ReadonlyArray<{
    readonly label: string;
    readonly last_success: string | null;
    readonly error: string | null;
  }>;
}

async function loadThb(
  { url, token }: { url: string; token: string },
  signal: AbortSignal,
): Promise<ThbData> {
  const [schedule, deadlines, loans, sync] = await Promise.all([
    getJson<{ classes: ThbClass[] }>(`${url}/api/v1/schedule`, signal, token),
    getJson<{ deadlines: ThbDeadline[] }>(`${url}/api/v1/deadlines`, signal, token),
    getJson<{ loans: ThbLoan[] }>(`${url}/api/v1/library/loans`, signal, token),
    getJson<{ sources: ThbData["sync"] }>(`${url}/api/v1/sync-status`, signal, token),
  ]);
  return {
    classes: schedule.classes,
    deadlines: deadlines.deadlines,
    loans: loans.loans,
    sync: sync.sources,
  };
}

export function useThb(sources: HomeSources): Loaded<ThbData> {
  const url = base(sources.thbUrl);
  const token = sources.thbToken.trim();
  return usePolled(url && token ? { url, token } : null, loadThb);
}

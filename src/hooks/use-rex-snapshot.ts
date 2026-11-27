import { useCachedPromise } from "@raycast/utils";
import { useEffect, useRef } from "react";
import { getRefreshIntervalMs } from "../lib/preferences";
import { dataOfServer, pinServer, resolveStoredServer, type ServerScoped } from "../lib/server-selection";
import { getSnapshot } from "../lib/snapshot";
import type { RexSnapshot } from "../lib/types";
import { detectWorktree } from "../lib/worktrees";

export function useSelectedServer() {
  return useCachedPromise(() => resolveStoredServer(), [], { keepPreviousData: true });
}

export function useRexSnapshot(options: { interval?: number } = {}) {
  const selected = useSelectedServer();
  const server = selected.data;
  const abortable = useRef<AbortController>(null);
  const result = useCachedPromise(
    async (target: string | undefined): Promise<ServerScoped<RexSnapshot>> => ({
      server: target ?? "",
      snapshot: await getSnapshot({ server: target, signal: abortable.current?.signal, detectWorktree }),
    }),
    [server],
    { keepPreviousData: true, abortable, execute: server !== undefined },
  );
  const interval = options.interval ?? getRefreshIntervalMs();

  useEffect(() => {
    const timer = setInterval(() => {
      void selected.revalidate();
      void result.revalidate();
    }, interval);
    return () => clearInterval(timer);
  }, [interval, result.revalidate, selected.revalidate]);

  useEffect(() => {
    if (server === undefined) return;
    return pinServer(server);
  }, [server]);

  const data = dataOfServer(result.data, server);
  return {
    ...result,
    data,
    server,
    isLoading: selected.isLoading || result.isLoading || (server !== undefined && data === undefined && !result.error),
    error: result.error ?? selected.error,
  };
}

import { LocalStorage } from "@raycast/api";
import { getRexPreferences } from "./preferences";

export const SELECTED_SERVER_KEY = "selectedServer";
export const LOCAL_SERVER = "";

export function isLocalServer(server?: string): boolean {
  return !server;
}

export function serverDisplayName(server?: string): string {
  return isLocalServer(server) ? "This Mac" : (server as string);
}

export async function getSelectedServer(): Promise<string | undefined> {
  const stored = await LocalStorage.getItem<string>(SELECTED_SERVER_KEY);
  if (typeof stored !== "string") return undefined;
  return stored.trim();
}

export async function setSelectedServer(server: string): Promise<void> {
  await LocalStorage.setItem(SELECTED_SERVER_KEY, server);
  if (pinnedServer !== undefined) pinnedServer = server;
}

export async function clearSelectedServerIf(server: string): Promise<void> {
  const selected = await getSelectedServer();
  if (selected !== undefined && selected.toLowerCase() === server.toLowerCase()) {
    await LocalStorage.removeItem(SELECTED_SERVER_KEY);
  }
}

export function getPreferredServer(): string {
  return getRexPreferences().defaultServer?.trim() || LOCAL_SERVER;
}

let pinnedServer: string | undefined;
let pinToken = 0;

export function pinServer(server: string): () => void {
  pinnedServer = server;
  const token = ++pinToken;
  return () => {
    if (pinToken === token) pinnedServer = undefined;
  };
}

export function releaseServerPin(): void {
  pinnedServer = undefined;
}

export async function resolveServer(explicit?: string): Promise<string> {
  if (explicit !== undefined) return explicit;
  return pinnedServer ?? (await resolveStoredServer());
}

export async function resolveStoredServer(): Promise<string> {
  return (await getSelectedServer()) ?? getPreferredServer();
}

export interface ServerScoped<T> {
  server: string;
  snapshot: T;
}

export function dataOfServer<T>(data: ServerScoped<T> | undefined, server?: string): T | undefined {
  return data && server !== undefined && data.server === server ? data.snapshot : undefined;
}

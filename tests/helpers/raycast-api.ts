import { vi } from "vitest";

export const storage = new Map<string, string | number | boolean>();
export const preferences: Record<string, unknown> = {};

export function resetRaycast() {
  storage.clear();
  for (const key of Object.keys(preferences)) delete preferences[key];
}

export const LocalStorage = {
  getItem: vi.fn(async (key: string) => storage.get(key)),
  setItem: vi.fn(async (key: string, value: string | number | boolean) => {
    storage.set(key, value);
  }),
  removeItem: vi.fn(async (key: string) => {
    storage.delete(key);
  }),
};

export const getPreferenceValues = vi.fn(() => preferences);

const named = new Proxy({}, { get: (_target, key) => String(key) });
export const Color = named;
export const Icon = named;

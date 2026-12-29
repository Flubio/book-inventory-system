/** Scans made without a connection wait in localStorage. requestId makes replaying them safe. */
import type { ScanRequest } from '@books/shared';
import { ApiError, api } from './api.ts';

const KEY = 'pending-scans';

export const pendingScans = (): ScanRequest[] => JSON.parse(localStorage.getItem(KEY) ?? '[]');
const save = (queue: ScanRequest[]) => {
  localStorage.setItem(KEY, JSON.stringify(queue));
  window.dispatchEvent(new Event(KEY));
};
export const queueScan = (scan: ScanRequest) => save([...pendingScans(), scan]);

export function subscribePending(listener: () => void) {
  window.addEventListener(KEY, listener);
  return () => window.removeEventListener(KEY, listener);
}

/** A request the server never answered. It may or may not have been applied. */
export const isOffline = (error: unknown) =>
  !(error instanceof ApiError) || [429, 502, 504].includes(error.status);

let running = false;
/** Returns messages for scans the server refused, so they are not lost silently. */
export async function flushScans(): Promise<string[]> {
  if (running) return [];
  running = true;
  const refused: string[] = [];
  try {
    for (let [next] = pendingScans(); next; [next] = pendingScans()) {
      try {
        await api.scan(next);
      } catch (error) {
        // Keep it queued if we are offline or signed out; drop it only when the server said no.
        if (isOffline(error) || (error as ApiError).status === 401) break;
        refused.push(`${next.code}: ${(error as Error).message}`);
      }
      save(pendingScans().filter((s) => s.requestId !== next?.requestId));
    }
  } finally {
    running = false;
  }
  return refused;
}

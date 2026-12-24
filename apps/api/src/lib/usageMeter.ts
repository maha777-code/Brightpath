import { AsyncLocalStorage } from 'node:async_hooks';

export interface UsageMeterStore {
  modelTokens: number;
}

const storage = new AsyncLocalStorage<UsageMeterStore>();

export function runWithUsageMeter<T>(fn: () => T): T {
  return storage.run({ modelTokens: 0 }, fn);
}

export function recordModelUsage(inputTokens: number, outputTokens: number): void {
  const store = storage.getStore();
  if (!store) return;
  const total = Math.max(0, Math.round(inputTokens) + Math.round(outputTokens));
  store.modelTokens += total;
}

export function currentModelTokens(): number {
  return storage.getStore()?.modelTokens ?? 0;
}

export function estimateModelTokens(parts: Array<string | undefined | null>): number {
  const chars = parts.reduce((sum, part) => sum + (part?.length ?? 0), 0);
  return Math.max(1, Math.ceil(chars / 4));
}

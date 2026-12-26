/**
 * Persona-scoped cache for operations UI.
 * Switching the demo persona aborts tracked controllers and drops site data.
 * This is not Studio sign-in. SessionGate remains the account gate.
 */

const PREFIX = "kriyant-ops:";

let generation = 0;
const controllers = new Set<AbortController>();
const clearers = new Set<() => void>();

export function opsGeneration(): number {
  return generation;
}

export function trackAbort(controller: AbortController): () => void {
  controllers.add(controller);
  return () => controllers.delete(controller);
}

export function registerOpsClear(clear: () => void): () => void {
  clearers.add(clear);
  return () => clearers.delete(clear);
}

export function discardOpsScope(): number {
  generation += 1;
  for (const controller of controllers) controller.abort();
  controllers.clear();
  for (const clear of clearers) clear();
  if (typeof sessionStorage !== "undefined") {
    const keys: string[] = [];
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) sessionStorage.removeItem(key);
  }
  return generation;
}

export function opsStorageKey(name: string): string {
  return `${PREFIX}${name}`;
}

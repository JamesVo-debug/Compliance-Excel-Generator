/**
 * Keeps raw error details out of the main screens. Messages land here (memory only, never sent
 * anywhere) and are shown in the collapsed "Chi tiết kỹ thuật" panel.
 */
export interface TechLogEntry {
  id: number;
  at: number;
  source: string;
  message: string;
}

const MAX_ENTRIES = 60;
let entries: TechLogEntry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

export function logTechnical(source: string, err: unknown, context?: string): void {
  const message =
    err instanceof Error ? `${err.name}: ${err.message}` : typeof err === 'string' ? err : String(err);
  entries = [
    {
      id: nextId++,
      at: Date.now(),
      source,
      message: (context ? `${message} [${context}]` : message).slice(0, 600),
    },
    ...entries,
  ].slice(0, MAX_ENTRIES);
  listeners.forEach((fn) => fn());
}

export function getTechLog(): TechLogEntry[] {
  return entries;
}

export function subscribeTechLog(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const JARGON =
  /json|indexeddb|blob|canvas|clipboard|dataurl|html|http|oauth|token|undefined|null|\(\d{3}\)|error/i;

/**
 * Logs the real error and returns a sentence that is fit to show. Our own plain Vietnamese
 * messages pass through; library and browser errors are replaced by `fallback`.
 */
export function friendlyError(source: string, err: unknown, fallback: string): string {
  logTechnical(source, err);
  const msg = err instanceof Error ? err.message : '';
  return /[À-ỹĐđ]/.test(msg) && !JARGON.test(msg) ? msg : fallback;
}

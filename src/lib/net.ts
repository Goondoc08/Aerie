/** How long to wait for a source before calling it failed. */
export const TIMEOUT_MS = 20000;

/** fetch that gives up after TIMEOUT_MS and explains a lost connection in plain words. */
export async function ask(url: string, init: RequestInit = {}, who = 'The server'): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const slow = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new Error(slow ? `${who} took too long to answer` : `Could not reach ${who}`);
  }
}

/**
 * Keeps only the newest answer per source. Two refreshes of one source can overlap (a place change, or the app
 * coming back while a refresh is still running); an older, slower one must not replace the newer.
 */
export function latestOnly() {
  const seq = new Map<string, number>();
  return (key: string) => {
    const n = (seq.get(key) ?? 0) + 1;
    seq.set(key, n);
    return () => seq.get(key) === n;
  };
}

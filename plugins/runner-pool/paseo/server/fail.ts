/**
 * A read that failed, for a view: its last useful line, and whether it ran out of time. The client words a timeout in
 * the user's language and shows the raw message only otherwise.
 */
export function failure(e: unknown): { error: string; timedOut: boolean } {
  const err = e as Error & { killed?: boolean }
  return { error: (err.message ?? String(e)).slice(0, 200), timedOut: !!err.killed }
}

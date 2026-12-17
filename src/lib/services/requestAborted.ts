/**
 * A read its caller called off (an AbortSignal fired), for instance a typeahead read for text the
 * diner has since typed past. It is not a failure: nothing is reported, no fallback copy is shown
 * and nothing is cached. Named "AbortError" like the platform's own, so code that already treats
 * that name as "cancelled" (catalogReadOutcome) reads it the same way.
 */
export class RequestAbortedError extends Error {
  constructor(message = "The request was cancelled.") {
    super(message);
    this.name = "AbortError";
  }
}

export function isRequestAbortedError(error: unknown): error is RequestAbortedError {
  return error instanceof RequestAbortedError;
}

/** Throws RequestAbortedError when the signal has already fired. */
export function throwIfRequestAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new RequestAbortedError();
}

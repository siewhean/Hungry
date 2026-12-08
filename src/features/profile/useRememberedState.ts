import { useCallback, useRef, useState } from "react";

import { peekCachedRead, rememberCachedRead } from "@/store/useReadCacheStore";

/**
 * State that starts from the last answer this account saw for `key` (null when there is none),
 * so a screen can draw real content on its first frame and refresh in the background.
 * `remember` stores a server answer for the next visit; plain `setValue` never writes to the
 * phone, so a failed refresh or a seeded value is not re-dated as fresh.
 * A new `key` (another account or person) starts again from that key's remembered answer.
 */
export function useRememberedState<T>(key: string | null) {
  const [state, setState] = useState<{ key: string | null; value: T | null }>(() => ({
    key,
    value: key ? (peekCachedRead<T>(key)?.value ?? null) : null,
  }));
  let current = state;
  if (state.key !== key) {
    current = { key, value: key ? (peekCachedRead<T>(key)?.value ?? null) : null };
    setState(current);
  }
  const valueRef = useRef(current.value);
  valueRef.current = current.value;

  const setValue = useCallback(
    (next: T | null | ((previous: T | null) => T | null)) => {
      const resolved =
        typeof next === "function" ? (next as (p: T | null) => T | null)(valueRef.current) : next;
      valueRef.current = resolved;
      setState({ key, value: resolved });
    },
    [key],
  );

  const remember = useCallback(
    (value: T) => {
      if (key) rememberCachedRead(key, value);
    },
    [key],
  );

  return [current.value, setValue, remember] as const;
}

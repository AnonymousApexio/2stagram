import { useCallback, useEffect, useState } from 'react';

/**
 * Keeps a button disabled for a number of seconds, for example the
 * `Retry-After` of a 429, then re-enables it on its own.
 * @returns Whether the cooldown runs, and a function starting it.
 */
export function useCooldown() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return undefined;
    const timer = setTimeout(() => setSeconds(0), seconds * 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  const start = useCallback((value: number) => setSeconds(value), []);
  return { coolingDown: seconds > 0, start };
}

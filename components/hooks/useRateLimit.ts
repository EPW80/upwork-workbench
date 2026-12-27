import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/components/shared/api";

export type RateLimitState = { remaining: number; auto: boolean };

export function useRateLimit() {
  const [rateLimit, setRateLimit] = useState<RateLimitState | null>(null);
  const cancel = useRef<(() => void) | null>(null);

  function clearRateLimitRetry() {
    cancel.current?.();
    cancel.current = null;
    setRateLimit(null);
  }

  useEffect(() => () => cancel.current?.(), []);

  // Resolve only the original read. No recursive call to its view loader.
  function waitForRetry(error: ApiError, read: boolean): Promise<boolean> {
    const seconds = error.retryAfterSeconds || 30;
    const auto = read && seconds <= 60;
    const deadline = Date.now() + seconds * 1000;
    clearRateLimitRetry();
    setRateLimit({ remaining: seconds, auto });
    return new Promise((resolve) => {
      const timer = setInterval(() => {
        const remaining = Math.ceil((deadline - Date.now()) / 1000);
        if (remaining > 0) {
          setRateLimit({ remaining, auto });
          return;
        }
        clearInterval(timer);
        cancel.current = null;
        setRateLimit(null);
        resolve(auto);
      }, 1000);
      cancel.current = () => {
        clearInterval(timer);
        resolve(false);
      };
      if (!auto) resolve(false);
    });
  }

  return { rateLimit, waitForRetry, clearRateLimitRetry };
}

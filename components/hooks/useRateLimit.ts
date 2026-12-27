import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/components/shared/api";

export type RateLimitState = {
  remaining: number;
  auto: boolean;
};

// Show a countdown after a 429 and, for reads only, retry the same request
// exactly once when the wait is short. Writes always wait for a human.
export function useRateLimit(clearError: () => void) {
  const [rateLimit, setRateLimit] = useState<RateLimitState | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearRateLimitRetry() {
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    setRateLimit(null);
  }

  function scheduleRateLimitRecovery(error: unknown, retry?: () => void): boolean {
    if (!(error instanceof ApiError) || error.status !== 429) return false;
    const seconds =
      error.retryAfterSeconds && error.retryAfterSeconds > 0
        ? error.retryAfterSeconds
        : 30;
    const auto = Boolean(retry) && seconds <= 60;
    clearRateLimitRetry();
    setRateLimit({ remaining: seconds, auto });
    clearError();
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      setRateLimit(null);
      retry?.();
    }, seconds * 1000);
    return true;
  }

  // Drive the countdown text while a rate limit is showing.
  const rateLimited = rateLimit !== null;
  useEffect(() => {
    if (!rateLimited) return;
    const id = setInterval(() => {
      setRateLimit((current) =>
        current && current.remaining > 1
          ? { ...current, remaining: current.remaining - 1 }
          : current,
      );
    }, 1000);
    return () => clearInterval(id);
  }, [rateLimited]);

  return { rateLimit, scheduleRateLimitRecovery, clearRateLimitRetry };
}

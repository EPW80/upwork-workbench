import type { RateLimitState } from "@/components/hooks/useRateLimit";

export function RateLimitNotice({ rateLimit }: { rateLimit: RateLimitState }) {
  return (
    <div className="notice" role="status">
      Upwork rate limit reached.{" "}
      {rateLimit.auto
        ? `Retrying in ${rateLimit.remaining}s…`
        : `Wait about ${rateLimit.remaining}s, then try again.`}
    </div>
  );
}

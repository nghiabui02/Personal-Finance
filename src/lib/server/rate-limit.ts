import { NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'

type Bucket = { count: number; resetAt: number }

// In-memory fixed-window limiter for the signed-out auth routes — a first line
// of defense in front of Supabase Auth's own rate limits. State is per server
// instance and resets on cold start, so treat this as best-effort under
// serverless autoscaling, not a hard guarantee.
export const ONE_MINUTE_MS = 60_000

const buckets = new Map<string, Bucket>()
const MAX_BUCKETS = 5000

function pruneExpired(now: number) {
  if (buckets.size < MAX_BUCKETS) return
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key)
  }
}

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')
  return forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown'
}

// Returns true when the caller has exceeded `limit` requests to `key`
// within the trailing `windowMs`, keyed per client IP.
export function isRateLimited(
  request: NextRequest,
  opts: { key: string; limit: number; windowMs: number },
): boolean {
  const now = Date.now()
  pruneExpired(now)

  const bucketKey = `${opts.key}:${clientIp(request)}`
  const bucket = buckets.get(bucketKey)

  if (!bucket || now >= bucket.resetAt) {
    buckets.set(bucketKey, { count: 1, resetAt: now + opts.windowMs })
    return false
  }

  bucket.count += 1
  return bucket.count > opts.limit
}

/**
 * Per-user limit kept in the database (hit_rate_limit), so it holds across
 * restarts and every server instance. For signed-in routes that spend money
 * per call. Fails closed: if the count cannot be taken, the call is refused.
 */
export async function isUserRateLimited(
  supabase: SupabaseClient,
  opts: { bucket: 'ai-parse' | 'ai-analysis'; limit: number; windowMs: number },
): Promise<boolean> {
  const { data: allowed, error } = await supabase.rpc('hit_rate_limit', {
    p_bucket: opts.bucket,
    p_limit: opts.limit,
    p_window_seconds: Math.round(opts.windowMs / 1000),
  })
  if (error) throw new Error(`hit_rate_limit(${opts.bucket}) failed: ${error.message}`)
  return allowed !== true
}

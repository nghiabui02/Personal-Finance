import { getLocale } from 'next-intl/server'
import { normalizeLocale } from '@/i18n/locale'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getMonthlyExpenses } from '@/lib/server/transaction-reporting'
import { NextResponse } from 'next/server'
import { withAuth, jsonError, readJsonBody, tooManyRequests } from '@/lib/server/route'
import { isUserRateLimited, ONE_MINUTE_MS } from '@/lib/server/rate-limit'
import { askForJson, createGroqClient } from '@/lib/server/groq'
import { localYMD, shiftLocalDate } from '@/lib/utils/date'
import { sumAmounts } from '@/lib/utils/totals'
import { summarizeBalanceSheet } from '@/lib/server/spending-analysis'
import type { PeriodType } from '@/lib/utils/period'
import { buildAnalysisPrompt } from '@/lib/server/spending-analysis-prompt'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// Every uncached call is a paid model request, retried up to three times.
// Browsing periods stays well under this; a stuck client does not.
const ANALYSES_PER_MINUTE = 20

// A year of daily timeline points plus the category, budget and transaction
// lists the reports screen sends comes to a few tens of KB.
const MAX_BODY_BYTES = 128 * 1024

/** Operating expense of the week before the one starting at `weekStart`. The
 *  score always compares with that week, never with the comparison period the
 *  user picked, so it does not jump around as they browse comparisons. */
async function getPreviousWeekExpense(
  supabase: SupabaseClient,
  weekStart: string,
): Promise<number> {
  return sumAmounts(await getMonthlyExpenses(supabase, shiftLocalDate(weekStart, -7), weekStart))
}

export const POST = withAuth(async (request, { supabase, user }) => {
  if (await isUserRateLimited(supabase, { bucket: 'ai-analysis', limit: ANALYSES_PER_MINUTE, windowMs: ONE_MINUTE_MS })) {
    return tooManyRequests('tooManyRequestsTryAgainInAMinute')
  }

  const locale = normalizeLocale(await getLocale()) ?? 'vi'
  const groq = createGroqClient()
  if (!groq) return jsonError(500, 'groqIsNotConfigured')

  const { periodLabel, period, start, totalIncome, totalExpense, categories, budgets, previous, topTransactions, timeline, netWorthInfo, force } = await readJsonBody(request, MAX_BODY_BYTES)
  const periodType: PeriodType = period ?? 'month'

  // Balance-sheet snapshot fetched server-side — the client only knows the
  // period's in/out flows, but sound advice needs the current position too
  const [{ data: walletRows }, { data: debtRows }, { data: goalRows }, recentExpenseRows] = await Promise.all([
    supabase.from('wallets')
      .select('name, type, balance, credit_limit')
      .eq('user_id', user.id),
    supabase.from('debts')
      .select('type, remaining_amount, due_date')
      .eq('user_id', user.id).eq('status', 'active'),
    supabase.from('saving_goals')
      .select('name, target_amount, current_amount')
      .eq('user_id', user.id).eq('status', 'active'),
    // Last 90 days of real spending — the emergency-fund run rate must come
    // from a stable trailing average, NOT from extrapolating the viewed period
    // (one heavy shopping week × 4.33 would fake a run rate and wreck the score).
    getMonthlyExpenses(supabase, shiftLocalDate(localYMD(), -90), localYMD()),
  ])

  const sheet = summarizeBalanceSheet(walletRows, debtRows)
  const { netWorth } = sheet

  // Check DB cache (skip if force-refresh). Version prefix invalidates old
  // cached results whenever the prompt changes materially. Comparison period
  // (dates + totals) is part of the key — switching "compare with" must miss
  // the cache, not silently return an analysis written for a different one.
  const prevForKey = previous as { period?: string; start?: string; totalIncome?: number; totalExpense?: number } | undefined
  const compareKeyPart = prevForKey ? `${prevForKey.period ?? periodType}::${prevForKey.start ?? ''}::${prevForKey.totalIncome ?? 0}::${prevForKey.totalExpense ?? 0}` : 'none'
  const cacheKey = `v12::${locale}::${periodType}::${start}::${totalIncome}::${totalExpense}::${netWorth}::${compareKeyPart}`
  if (!force) {
    const { data: cached } = await supabase
      .from('ai_insights_cache')
      .select('result')
      .eq('user_id', user.id)
      .eq('cache_key', cacheKey)
      .single()
    if (cached?.result) return NextResponse.json(cached.result)
  }

  const prevWeekExpense = periodType === 'week'
    ? await getPreviousWeekExpense(supabase, typeof start === 'string' ? start : localYMD())
    : 0

  const { system, user: userMsg } = buildAnalysisPrompt({
    locale, periodType, periodLabel, start, totalIncome, totalExpense, categories, budgets, previous,
    topTransactions, timeline, netWorthInfo, sheet, debtRows, goalRows, recentExpenseRows, prevWeekExpense,
  })

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const data = await askForJson(groq, { system, user: userMsg, temperature: 0.4 })

      await supabase.from('ai_insights_cache').upsert({
        user_id: user.id,
        cache_key: cacheKey,
        result: data,
        created_at: new Date().toISOString(),
      }, { onConflict: 'user_id,cache_key' })

      return NextResponse.json(data)
    } catch (err: unknown) {
      const e = err as { status?: number }
      if (e?.status === 429 && attempt < 2) {
        await sleep((attempt + 1) * 4000)
        continue
      }
      console.error('[AI spending analysis]', err)
      if (e?.status === 429) {
        return jsonError(429, 'rate_limit')
      }
      return jsonError(500, 'analysisFailed')
    }
  }

  return jsonError(500, 'analysisFailed')
})

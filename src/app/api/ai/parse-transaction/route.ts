import { getCategoryName } from '@/i18n/category'
import { NextResponse } from 'next/server'
import { withAuth, badRequest, jsonError, readJsonBody, tooManyRequests } from '@/lib/server/route'
import { isUserRateLimited, ONE_MINUTE_MS } from '@/lib/server/rate-limit'
import { askForJson, createGroqClient } from '@/lib/server/groq'
import { getCategories } from '@/lib/server/queries'
import { isDebtCategoryKey } from '@/lib/constants'
import { localYMD } from '@/lib/utils/date'
import { isYMD } from '@/lib/utils/validation'

/**
 * Turns one line of everyday text into a draft transaction:
 *
 *   "cà phê 35k vcb"                      → expense · Food · 35.000 · VCB
 *   "lương tháng 9 25tr"                  → income  · Salary · 25.000.000
 *   "SO DU TK ...123 -82,000VND GRAB"     → expense · Transport · 82.000
 *
 * Returns a draft only. Nothing is written — the modal opens pre-filled so the
 * user confirms before anything lands in their ledger.
 */

const MAX_INPUT_CHARS = 600
// MAX_INPUT_CHARS of 4-byte characters plus the JSON around them.
const MAX_BODY_BYTES = 4 * 1024

// Every call is a paid model request. Far above what typing one line at a time
// reaches; low enough that a stuck client cannot drain the quota.
const PARSES_PER_MINUTE = 30

const SYSTEM_PROMPT = `You extract a single financial transaction from a short piece of text.

The text may be in Vietnamese or English, independently of the UI language, and may be:
- shorthand they typed ("cà phê 35k vcb", "grab 82k tiền mặt")
- a pasted bank SMS or app notification (Vietnamese banks: VCB, Techcombank, MB, ACB, BIDV, TPBank, VPBank)

Rules:
- Amounts use Vietnamese shorthand: 'k'/'ng' = thousand, 'tr'/'m' = million, "tỷ" = billion.
  "35k" = 35000. "1tr2" = 1200000. "25tr" = 25000000. Dots and commas are digit
  separators, never decimals: "82,000" = 82000, "1.500.000" = 1500000.
- type is 'expense' unless the text clearly describes money coming in
  (lương, thưởng, nhận, hoàn tiền, bán, GHI CO, salary, bonus, received, refund, sold, +).
- Pick user_category_id from the provided list. Match on meaning, not spelling.
  Use null when nothing fits — never invent an id.
- Pick wallet_id from the provided list when the text names or abbreviates one
  (vcb, techcom, tcb, mb, tiền mặt, tm, cash, momo). Use null otherwise.
- note: a short human label for the row, in the user's own words and language. Never translate user text. Strip bank
  boilerplate (account numbers, balances, reference codes). Omit if the category
  already says everything.
- date: only set it when the text states one; otherwise null (today is used).
- confidence: 0-1. Below 0.5 means you are guessing at the amount or type.

Respond with JSON only:
{'type':"expense|income",'amount':number,"user_category_id":string|null,"wallet_id":string|null,'note':string|null,'date':"YYYY-MM-DD"|null,'confidence':number}`

export const POST = withAuth(async (request, { supabase, user }) => {
  if (await isUserRateLimited(supabase, { bucket: 'ai-parse', limit: PARSES_PER_MINUTE, windowMs: ONE_MINUTE_MS })) {
    return tooManyRequests('tooManyRequestsWaitAMinuteOrFillTheFormInBy')
  }

  const groq = createGroqClient()
  if (!groq) return jsonError(500, 'groqIsNotConfigured')

  const { text } = await readJsonBody(request, MAX_BODY_BYTES)
  const input = typeof text === 'string' ? text.trim() : ''
  if (!input) return badRequest('typeWhatYouSpentOrPasteABankMessage')
  if (input.length > MAX_INPUT_CHARS) return badRequest('thatTextIsTooLongToReadAsOneTransaction')

  const [categories, { data: wallets }] = await Promise.all([
    getCategories(supabase),
    supabase.from('wallets').select('id, name, type').eq('user_id', user.id).order('name'),
  ])

  // Only ids the model may choose from — anything else is rejected below.
  // A debt category needs a debt, which one line of text cannot name.
  const categoryList = categories
    .filter(c => c.is_active && !isDebtCategoryKey(c.system_key))
    .map(c => ({ id: c.id, name: c.name, aliases: [getCategoryName(c, 'vi'), getCategoryName(c, 'en')], type: c.type }))
  const walletList = (wallets ?? []).map(w => ({ id: w.id, name: w.name, type: w.type }))

  let draft: Record<string, unknown>
  try {
    draft = await askForJson(groq, {
      system: SYSTEM_PROMPT,
      user: JSON.stringify({
        text: input,
        today: localYMD(),
        categories: categoryList,
        wallets: walletList,
      }),
      temperature: 0.1,
    })
  } catch (err) {
    console.error('[api] parse-transaction: groq failed:', err)
    return jsonError(502, 'couldNotReadThatTryRewordingItOrEnterTheTransactionManually')
  }

  const amount = Number(draft.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return badRequest('noAmountFoundInThatText')
  }

  // The model is told to pick from the lists, but never trusted to have done so.
  const categoryId = categoryList.some(c => c.id === draft.user_category_id) ? String(draft.user_category_id) : null
  const walletId = walletList.some(w => w.id === draft.wallet_id) ? String(draft.wallet_id) : null
  const date = isYMD(draft.date) ? draft.date : null

  return NextResponse.json({
    type: draft.type === 'income' ? 'income' : 'expense',
    amount: Math.round(amount),
    user_category_id: categoryId,
    wallet_id: walletId,
    note: typeof draft.note === 'string' && draft.note.trim() ? draft.note.trim().slice(0, 120) : null,
    date,
    confidence: typeof draft.confidence === 'number' ? draft.confidence : null,
  })
})

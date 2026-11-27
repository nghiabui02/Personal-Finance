import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { withRoute, badRequest, tooManyRequests, authError } from '@/lib/server/route'
import { isRateLimited } from '@/lib/server/rate-limit'

export const POST = withRoute(async (request) => {
  if (isRateLimited(request, { key: 'forgot-password', limit: 5, windowMs: 60 * 60 * 1000 })) {
    return tooManyRequests()
  }

  const { email } = await request.json()

  if (!email) {
    return badRequest('emailIsRequired')
  }

  const origin = new URL(request.url).origin
  const supabase = await createClient()

  // Supabase answers an unknown address with success too, so an error here is
  // a real failure (rate limit, mail server) and never reveals who has an account.
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  })
  if (error) return authError(error)

  return NextResponse.json({ success: true })
})

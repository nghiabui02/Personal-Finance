import { NextIntlClientProvider } from 'next-intl'
import { getMessages } from 'next-intl/server'

/** Read by client components on every screen: the app shell and src/components/ui. */
const SHARED_NAMESPACES = ['common', 'navigation']

/**
 * Hands client components only the message namespaces their screen reads, so
 * the browser is not sent every screen's text on each page. A nested provider
 * replaces its parent's messages rather than adding to them, which is why the
 * shared namespaces are always included.
 */
export async function ClientMessages({ namespaces = [], children }: { namespaces?: string[]; children: React.ReactNode }) {
  const messages = await getMessages()
  const picked = Object.fromEntries([...SHARED_NAMESPACES, ...namespaces].map(ns => [ns, messages[ns]]))
  return <NextIntlClientProvider messages={picked}>{children}</NextIntlClientProvider>
}

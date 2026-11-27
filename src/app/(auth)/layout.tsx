import { ClientMessages } from '@/i18n/client-messages'
import { LanguageSelector } from '@/i18n/language-selector'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-gray-50 dark:bg-gray-950 px-4 pt-safe pb-safe">
      <ClientMessages namespaces={['auth', 'errors']}>
        <div className="w-full max-w-sm">{children}<div className="mt-4"><LanguageSelector /></div></div>
      </ClientMessages>
    </div>
  )
}

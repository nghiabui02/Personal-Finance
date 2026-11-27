'use client'
import { useLocale, useTranslations } from 'next-intl'

import Link from '@/components/ui/navigation-link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { formatSignedVND, formatVND } from '@/lib/utils/currency'
import { type Debt, type DebtPayment } from '@/lib/api/debts'
import type { WalletChoice } from '@/lib/api/wallets'
import { AdditionModal } from '../../_components/addition-modal'
import { PaymentModal } from '../../_components/payment-modal'
import { DebtAvatar, DebtBadges, DebtDueDate, describeDebt } from '../../_components/debt-presentation'
import { formatMonthDayYear } from '@/lib/utils/date'

type DebtWithPayments = Debt & {
  debt_payments: DebtPayment[]
  wallets: { id: string; name: string } | null
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function DebtDetailClient({
  debt,
  wallets,
}: {
  debt: DebtWithPayments
  wallets: WalletChoice[]
}) {
  const locale = useLocale()
  const t = useTranslations('debts')
  const [payOpen, setPayOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)

  const { isLend, isCompleted, isOverdue, paidAmount, pct, barColor } = describeDebt(debt)

  const events = [...debt.debt_payments].sort(
    (a, b) => new Date(a.paid_at).getTime() - new Date(b.paid_at).getTime()
  )

  return (
    <>
      {/* Back */}
      <Link
        href="/debts"
        className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 mb-4 transition-colors"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5"/>
        </svg>
        {t('debts')}</Link>

      {/* Hero */}
      <div className="bg-white dark:bg-gray-900 rounded-2xl border border-hairline p-5 mb-5">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <DebtAvatar name={debt.person_name} isLend={isLend} size="lg" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-base font-semibold text-gray-900 dark:text-gray-100">{debt.person_name}</p>
                <DebtBadges isLend={isLend} isCompleted={isCompleted} />
              </div>
              <div className="flex items-center gap-3 mt-0.5">
                {debt.due_date && <DebtDueDate dueDate={debt.due_date} isOverdue={isOverdue} />}
                {debt.wallets && <p className="text-xs text-gray-400">{debt.wallets.name}</p>}
              </div>
            </div>
          </div>

          {/* Actions */}
          {!isCompleted && (
            <div className="flex gap-2 shrink-0">
              <button
                onClick={() => setAddOpen(true)}
                className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors font-medium"
              >
                {t('add')}</button>
              <Button onClick={() => setPayOpen(true)}>{t('recordPayment')}</Button>
            </div>
          )}
        </div>

        {/* Amounts */}
        <div className="flex justify-between text-sm mb-2 tabular-nums">
          <span className="text-gray-400">{t('sentencePaid', { value0: formatVND(paidAmount) })}</span>
          <span className="font-semibold text-gray-900 dark:text-gray-100">{t('sentenceLeft', { value0: formatVND(debt.remaining_amount) })}</span>
        </div>
        <div className="h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: barColor }} />
        </div>
        <div className="flex justify-between text-xs text-gray-400 mt-1.5 tabular-nums">
          <span>{t('sentencePaid', { value0: Math.round(pct) })}</span>
          <span>{t('sentenceOf', { value0: formatVND(debt.amount) })}</span>
        </div>

        {debt.note && (
          <p className="mt-3 pt-3 border-t border-hairline text-sm text-gray-500 dark:text-gray-400">{debt.note}</p>
        )}
        {debt.person_contact && (
          <p className="text-xs text-gray-400 mt-1">{debt.person_contact}</p>
        )}
      </div>

      {/* Timeline */}
      <p className="eyebrow text-gray-400 dark:text-gray-500 mb-3">{t('history')}</p>

      {events.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm text-gray-400">{t('noActivityYet')}</p>
        </div>
      ) : (
        <div className="relative">
          {/* Vertical line */}
          <div className="absolute left-[15px] top-2 bottom-2 w-px bg-gray-100 dark:bg-gray-800" />

          <div className="space-y-1">
            {events.map(ev => {
              const isAddition = ev.type === 'addition'
              return (
                <div key={ev.id} className="flex items-start gap-3 pl-1">
                  {/* Dot */}
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 z-10 mt-0.5 ${
                    isAddition
                      ? (isLend ? 'bg-brand-soft text-brand' : 'bg-orange-100 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400')
                      : 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                  }`}>
                    {isAddition ? (
                      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15"/>
                      </svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5"/>
                      </svg>
                    )}
                  </div>

                  {/* Content */}
                  <div className="flex-1 pb-4">
                    <div className="bg-white dark:bg-gray-900 rounded-xl border border-hairline px-3 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
                          {isAddition ? t('addedToDebt') : t('paymentRecorded')}
                        </p>
                        {ev.note && <p className="text-xs text-gray-400 truncate mt-0.5">{ev.note}</p>}
                        <p className="text-[10px] text-gray-400 mt-0.5">
                          {/* paid_at is a timestamp written as midnight of the chosen day */}
                          {formatMonthDayYear(new Date(ev.paid_at.slice(0, 10) + 'T00:00:00'), locale)}
                        </p>
                      </div>
                      <p className={`text-sm font-semibold tabular-nums shrink-0 ${
                        isAddition
                          ? (isLend ? 'text-brand' : 'text-orange-600 dark:text-orange-400')
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}>
                        {formatSignedVND(ev.amount, isAddition)}
                      </p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {payOpen && <PaymentModal debt={debt} wallets={wallets} onClose={() => setPayOpen(false)} />}
      {addOpen && <AdditionModal debt={debt} wallets={wallets} onClose={() => setAddOpen(false)} />}
    </>
  )
}

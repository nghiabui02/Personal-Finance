/**
 * Readers for the money functions' results: one envelope that says what
 * changed, so a native client can update its own copy of the data.
 */

type Envelope = Record<string, unknown>

function isEnvelope(value: unknown): value is Envelope {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The first transaction row the call created or changed, with its category and wallet embedded. */
export function firstTransaction(result: unknown): Envelope | null {
  if (!isEnvelope(result) || !Array.isArray(result.transactions)) return null
  const first = result.transactions[0]
  return isEnvelope(first) ? first : null
}

/** A value the envelope carries under `key`. */
export function scalarResult<T>(result: unknown, key: string): T | null {
  return isEnvelope(result) && key in result ? (result[key] as T) : null
}

/** The debts row a call touched, if any. */
export function debtResult(result: unknown): Envelope | null {
  return isEnvelope(result) && isEnvelope(result.debt) ? result.debt : null
}

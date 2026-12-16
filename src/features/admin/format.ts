export function formatYen(amount: number): string {
  return `${amount.toLocaleString('ja-JP')}円`
}

export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

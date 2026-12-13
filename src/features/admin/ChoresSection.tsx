import type { Snapshot } from '../../repository'

// T-011 がこのファイルだけを触って実装する枠
export function ChoresSection(_props: { snapshot: Snapshot }) {
  return <p className="text-sm text-neutral-500">家事と金額（準備中）</p>
}

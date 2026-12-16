import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { MonthScreen } from '../month'

/** 月の切り替えと内訳は毎日は見ないので、開いたときだけ出す */
export function RankingDetails() {
  const [isExpanded, setIsExpanded] = useState(false)
  return (
    <div>
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex w-full items-center justify-center gap-1 text-xs text-neutral-500"
        style={{ minHeight: 32 }}
      >
        {isExpanded ? <ChevronUp aria-hidden size={14} /> : <ChevronDown aria-hidden size={14} />}
        {isExpanded ? '閉じる' : 'くわしく'}
      </button>
      {isExpanded && (
        <div className="pb-3">
          <MonthScreen />
        </div>
      )}
    </div>
  )
}

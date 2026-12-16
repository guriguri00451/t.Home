import { WEEKDAYS, WEEKDAY_LABELS } from '../../domain/duties'
import type { ChoreSchedule, Weekday } from '../../domain/types'

export type ScheduleKind = 'none' | ChoreSchedule['kind']

/** 画面の入力状態。種類を切り替えても曜日・日付の入力は残す（誤タップで消えないように） */
export interface ScheduleDraft {
  kind: ScheduleKind
  weekdays: Weekday[]
  day: string
  /** 'YYYY-MM-DD'（<input type="date"> の値）。未入力は空文字 */
  date: string
}

const KIND_OPTIONS: { value: ScheduleKind; label: string }[] = [
  { value: 'none', label: 'いつでも' },
  { value: 'daily', label: '毎日' },
  { value: 'weekly', label: '毎週' },
  { value: 'monthly', label: '毎月' },
  { value: 'once', label: '1回だけ' },
]

export function toScheduleDraft(schedule: ChoreSchedule | null | undefined): ScheduleDraft {
  return {
    kind: schedule?.kind ?? 'none',
    weekdays: schedule?.kind === 'weekly' ? schedule.weekdays : [],
    day: schedule?.kind === 'monthly' ? String(schedule.day) : '',
    date: schedule?.kind === 'once' ? schedule.date : '',
  }
}

/** 入力が未完成でも domain の検証（isValidSchedule）が弾けるよう、そのまま変換する */
export function toSchedule(draft: ScheduleDraft): ChoreSchedule | null {
  switch (draft.kind) {
    case 'none':
      return null
    case 'daily':
      return { kind: 'daily' }
    case 'weekly':
      return { kind: 'weekly', weekdays: draft.weekdays }
    case 'monthly':
      return { kind: 'monthly', day: draft.day.trim() === '' ? Number.NaN : Number(draft.day) }
    case 'once':
      return { kind: 'once', date: draft.date }
  }
}

interface Props {
  draft: ScheduleDraft
  onChange: (draft: ScheduleDraft) => void
}

export function ScheduleFields({ draft, onChange }: Props) {
  const toggleWeekday = (weekday: Weekday) =>
    onChange({
      ...draft,
      weekdays: draft.weekdays.includes(weekday) ? draft.weekdays.filter((item) => item !== weekday) : [...draft.weekdays, weekday],
    })

  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm">やる頻度（予定表に出ます）</legend>
      <div className="flex flex-wrap gap-1">
        {KIND_OPTIONS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={draft.kind === value}
            onClick={() => onChange({ ...draft, kind: value })}
            className="btn-glass px-3 text-sm"
            style={{ minHeight: 'var(--tap-height)' }}
          >
            {label}
          </button>
        ))}
      </div>
      {draft.kind === 'weekly' && (
        <div role="group" aria-label="曜日" className="flex gap-1">
          {WEEKDAYS.map((weekday) => (
            <button
              key={weekday}
              type="button"
              aria-pressed={draft.weekdays.includes(weekday)}
              onClick={() => toggleWeekday(weekday)}
              className="flex-1 btn-glass text-sm"
              style={{ minHeight: 'var(--tap-height)' }}
            >
              {WEEKDAY_LABELS[weekday]}
            </button>
          ))}
        </div>
      )}
      {draft.kind === 'monthly' && (
        <label className="flex items-center gap-2 text-sm">
          毎月
          <input
            aria-label="毎月の日付"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            value={draft.day}
            onChange={(event) => onChange({ ...draft, day: event.target.value })}
            className="w-20 min-w-0 rounded border border-neutral-300 px-2"
            style={{ minHeight: 'var(--tap-height)' }}
          />
          日
          <span className="text-xs text-neutral-500">（31日は月末に寄せます）</span>
        </label>
      )}
      {draft.kind === 'once' && (
        <label className="flex items-center gap-2 text-sm">
          日付
          <input
            aria-label="1回だけの日付"
            type="date"
            value={draft.date}
            onChange={(event) => onChange({ ...draft, date: event.target.value })}
            className="min-w-0 rounded border border-neutral-300 px-2"
            style={{ minHeight: 'var(--tap-height)' }}
          />
          <span className="text-xs text-neutral-500">誰かがやったら終わります</span>
        </label>
      )}
    </fieldset>
  )
}

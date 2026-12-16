import { Check } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '../../components/IconButton'
import type { AmountSettings } from '../../domain/amounts'

const FIELD_HEIGHT = { minHeight: 'var(--tap-height)' }

interface Props {
  settings: AmountSettings
  isBusy: boolean
  onSave: (settings: AmountSettings) => void
}

function parseAmount(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text)
}

export function AmountSettingsForm({ settings, isBusy, onSave }: Props) {
  const [ownDutyText, setOwnDutyText] = useState(String(settings.own_duty_amount_yen))
  const [otherText, setOtherText] = useState(String(settings.other_amount_yen))

  return (
    <section aria-label="金額" className="grid gap-2 panel p-3">
      <h3 className="text-sm font-bold">金額</h3>
      <p className="text-xs text-neutral-500">
        やった日の当番表で決まるよ。変えても、すでに記録した分の金額は変わらないよ。
      </p>
      <div className="flex flex-wrap gap-3">
        <label className="flex items-center gap-2 text-sm">
          自分の当番（円）
          <input aria-label="自分の当番の金額（円）" type="number" inputMode="numeric" min={0} value={ownDutyText} onChange={(event) => setOwnDutyText(event.target.value)} className="w-24 min-w-0 rounded border border-neutral-300 px-2" style={FIELD_HEIGHT} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          他の人の当番・当番なし（円）
          <input aria-label="他の人の当番の金額（円）" type="number" inputMode="numeric" min={0} value={otherText} onChange={(event) => setOtherText(event.target.value)} className="w-24 min-w-0 rounded border border-neutral-300 px-2" style={FIELD_HEIGHT} />
        </label>
      </div>
      <IconButton
        icon={Check}
        label="金額を保存"
        disabled={isBusy}
        onClick={() => onSave({ own_duty_amount_yen: parseAmount(ownDutyText), other_amount_yen: parseAmount(otherText) })}
        className="btn-primary px-4 font-bold text-white disabled:opacity-50"
        style={FIELD_HEIGHT}
      />
    </section>
  )
}

import type { ReactNode } from 'react'

interface Props {
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  isBusy?: boolean
}

export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel, isBusy = false }: Props) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="panel panel-dialog w-full max-w-sm p-4">
        <h2 className="text-base font-bold">{title}</h2>
        <div className="mt-2 text-sm">{children}</div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-glass px-3" style={{ minHeight: 'var(--tap-height)' }}>
            キャンセル
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className="btn-primary px-3 font-bold text-white disabled:opacity-50"
            style={{ minHeight: 'var(--tap-height)' }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

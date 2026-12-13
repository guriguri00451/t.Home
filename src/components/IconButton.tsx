import type { ButtonHTMLAttributes } from 'react'
import type { LucideIcon } from 'lucide-react'

const DEFAULT_ICON_SIZE = 20

/**
 * アイコンだけを見せ、文言は sr-only で残す。
 * aria-label ではなく sr-only にするのは、バッジなど子要素の文言も読み上げ名に含めたいから。
 */
export function IconLabel({ icon: Icon, label, size = DEFAULT_ICON_SIZE }: { icon: LucideIcon; label: string; size?: number }) {
  return (
    <>
      <Icon aria-hidden size={size} className="shrink-0" />
      <span className="sr-only">{label}</span>
    </>
  )
}

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title'> & {
  icon: LucideIcon
  /** 読み上げ名とホバー時のツールチップ */
  label: string
  iconSize?: number
}

export function IconButton({ icon: Icon, label, iconSize, className = '', type = 'button', ...rest }: Props) {
  return (
    // 子に文言を持たないので aria-label で足りる（sr-only だと findByText などで本文として拾われてしまう）
    <button type={type} title={label} aria-label={label} className={`inline-flex items-center justify-center ${className}`} {...rest}>
      <Icon aria-hidden size={iconSize ?? DEFAULT_ICON_SIZE} className="shrink-0" />
    </button>
  )
}

/** 見出し用。ボタンと違って文字も見せる（見出しは構造なので文言を消さない） */
export function IconHeading({ icon: Icon, children, className = 'text-base font-bold' }: { icon: LucideIcon; children: React.ReactNode; className?: string }) {
  return (
    <h2 className={`flex items-center gap-1.5 ${className}`}>
      <Icon aria-hidden size={18} className="shrink-0 text-[var(--accent)]" />
      {children}
    </h2>
  )
}

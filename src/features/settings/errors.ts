import { MemberRuleError } from '../../domain/memberRules'

/** ルールの判定は domain / Repository が行う。ここでは結果のエラーを画面向けの文に直すだけ。 */
export function toMessage(cause: unknown): string {
  if (cause instanceof MemberRuleError && cause.code === 'last_parent') {
    return '最後の親は子にも無効にもできないよ。先に別の人を親にしてね'
  }
  return cause instanceof Error ? cause.message : String(cause)
}

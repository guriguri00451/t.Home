import { TodayScreen } from '../today'
import { MonthTotal } from './MonthTotal'
import { Podium } from './Podium'
import { RankingDetails } from './RankingDetails'

/** ホームは自分の今月の合計、今月の表彰台と「今日やること」。当番と履歴は履歴タブのカレンダーで見る（当番表の編集は管理タブの「家事と金額」）。 */
export function HomeScreen() {
  return (
    <div className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
      {/* 自分の合計とランキングは「今月のお金」の話なので1枚のパネルにまとめる */}
      <div className="passbook flex flex-col gap-4 px-4 pt-5">
        <MonthTotal />
        <Podium />
        <RankingDetails />
      </div>
      <section aria-label="今日">
        <TodayScreen />
      </section>
    </div>
  )
}

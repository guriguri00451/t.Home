import { useId } from 'react'

const JAR_BODY_TOP = 22
const JAR_BODY_BOTTOM = 92
const COIN_ROW_HEIGHT = 7
/** 一番上の段のコインの膨らみ。0円のときにびんの底から覗かないよう、その分も下げる */
const COIN_BULGE = 4

/** 貯金びんの絵。ratio（0〜1）の高さまでコインが積もる。 */
export function CoinJar({ ratio }: { ratio: number }) {
  const clipId = useId()
  const bodyHeight = JAR_BODY_BOTTOM - JAR_BODY_TOP
  // コインの塊を下にずらして水位を表す。transform にしているのは CSS transition で動かせるから
  const offsetY = (1 - ratio) * (bodyHeight + COIN_BULGE)
  const rowCount = Math.ceil(bodyHeight / COIN_ROW_HEIGHT)
  return (
    <svg aria-hidden viewBox="0 0 72 100" width="64" height="88" className="shrink-0">
      <defs>
        <clipPath id={clipId}>
          <path d="M14 22 Q8 26 8 36 V84 Q8 92 16 92 H56 Q64 92 64 84 V36 Q64 26 58 22 Z" />
        </clipPath>
      </defs>
      <rect x="22" y="6" width="28" height="10" rx="3" fill="var(--accent)" />
      <rect x="18" y="14" width="36" height="8" rx="3" fill="color-mix(in srgb, var(--accent) 70%, black)" />
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="72" height="100" fill="color-mix(in srgb, var(--accent) 8%, white)" />
        <g className="coin-jar-fill" style={{ transform: `translateY(${offsetY}px)` }}>
          <rect x="0" y={JAR_BODY_TOP} width="72" height={bodyHeight} fill="var(--coin)" />
          {Array.from({ length: rowCount }, (_, row) => (
            <g key={row}>
              {/* 段ごとに半個ずらして、積んだコインのでこぼこを出す */}
              {[0, 1, 2, 3].map((column) => (
                <ellipse
                  key={column}
                  cx={6 + column * 18 + (row % 2) * 9}
                  cy={JAR_BODY_TOP + row * COIN_ROW_HEIGHT}
                  rx="9"
                  ry="3.5"
                  fill="#fbd877"
                  stroke="var(--coin-deep)"
                  strokeWidth="1"
                />
              ))}
            </g>
          ))}
        </g>
      </g>
      <path
        d="M14 22 Q8 26 8 36 V84 Q8 92 16 92 H56 Q64 92 64 84 V36 Q64 26 58 22 Z"
        fill="none"
        stroke="var(--ink)"
        strokeWidth="2.5"
      />
      {/* ガラスの照り */}
      <path d="M15 40 V76" stroke="white" strokeOpacity="0.7" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

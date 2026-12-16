#!/bin/sh
# アイコン生成: assets/icon-source.jpg（1108x1477 の写真）から PWA / iOS 用 PNG を切り出す。
# macOS 標準の sips だけを使う。使い方: sh scripts/generate-icons.sh
# 切り出し位置は元写真の猫の顔に合わせた値なので、元画像を差し替えたら調整すること。
set -eu
cd "$(dirname "$0")/.."

SRC=assets/icon-source.jpg
OUT=public
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# any: 顔をアップにする（耳の先は少し切れる。これ以上寄せると拡大で画質が粗くなる）
sips -s format png -c 500 500 --cropOffset 440 280 "$SRC" --out "$WORK/any.png" >/dev/null
# maskable: 円形に切り抜かれても耳が中心 80% の安全領域に入るよう広めに取る
sips -s format png -c 700 700 --cropOffset 330 160 "$SRC" --out "$WORK/maskable.png" >/dev/null

sips -z 512 512 "$WORK/any.png" --out "$OUT/icon-512.png" >/dev/null
sips -z 192 192 "$WORK/any.png" --out "$OUT/icon-192.png" >/dev/null
# iOS はホーム画面アイコンに manifest を使わず apple-touch-icon を見る
sips -z 180 180 "$WORK/any.png" --out "$OUT/apple-touch-icon.png" >/dev/null
sips -z 512 512 "$WORK/maskable.png" --out "$OUT/icon-maskable-512.png" >/dev/null

echo "generated: icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon.png"

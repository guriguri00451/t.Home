import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// dist の有無に依存しないよう、テスト内で一時ディレクトリへビルドする（dist は汚さない）
const BUILD_TIMEOUT_MS = 120_000
let outDir = ''

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'kaji-pwa-'))
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], { stdio: 'pipe' })
}, BUILD_TIMEOUT_MS)

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true })
})

describe('PWA ビルド成果物', () => {
  it('manifest.webmanifest と sw.js が出力される', () => {
    expect(existsSync(join(outDir, 'manifest.webmanifest'))).toBe(true)
    expect(existsSync(join(outDir, 'sw.js'))).toBe(true)
  })

  it('manifest が standalone で、アイコン3つ（192 / 512 / maskable）のファイルが存在する', () => {
    const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.webmanifest'), 'utf8'))
    expect(manifest.display).toBe('standalone')
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i)

    const icons: { src: string; sizes: string; purpose?: string }[] = manifest.icons
    expect(icons.map((icon) => `${icon.sizes}:${icon.purpose}`).sort()).toEqual([
      '192x192:any',
      '512x512:any',
      '512x512:maskable',
    ])
    for (const icon of icons) {
      expect(existsSync(join(outDir, icon.src)), icon.src).toBe(true)
    }
  })

  it('sw.js がアプリシェル（index.html とアイコン）を precache する', () => {
    const sw = readFileSync(join(outDir, 'sw.js'), 'utf8')
    expect(sw).toContain('index.html')
    expect(sw).toContain('icon-192.png')
  })
})

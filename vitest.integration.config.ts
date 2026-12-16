import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vitest/config'

// ローカル Supabase 専用。リモートには絶対につながないので、URL はローカル（127.0.0.1 / localhost）に限る。
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost'])
const HEALTH_TIMEOUT_MS = 3000

function readCliEnv(): Record<string, string> {
  try {
    const output = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const entries = output.split('\n').flatMap((line) => {
      const match = /^([A-Z_]+)="?([^"]*)"?$/.exec(line.trim())
      return match ? [[match[1], match[2]] as const] : []
    })
    return Object.fromEntries(entries)
  } catch {
    return {}
  }
}

async function resolveLocalSupabase(): Promise<{ url: string; anonKey: string }> {
  const cli = process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY ? {} : readCliEnv()
  const url = process.env.SUPABASE_URL ?? cli.API_URL
  const anonKey = process.env.SUPABASE_ANON_KEY ?? cli.ANON_KEY
  const startHint = 'ローカル Supabase に接続できません。`supabase start` を実行してください。'
  if (!url || !anonKey) throw new Error(`${startHint}（URL / anon key を取得できませんでした）`)
  if (!LOCAL_HOSTS.has(new URL(url).hostname)) {
    throw new Error(`結合テストはローカル Supabase 専用です。SUPABASE_URL が localhost 以外を指しています: ${url}`)
  }
  try {
    await fetch(`${url}/auth/v1/health`, { headers: { apikey: anonKey }, signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
  } catch {
    throw new Error(`${startHint}（${url} に届きません）`)
  }
  return { url, anonKey }
}

const { url, anonKey } = await resolveLocalSupabase()

export default defineConfig({
  test: {
    // jsdom の Event と Node 標準 WebSocket（Realtime）が噛み合わないので node で動かし、document はテスト側で最小スタブにする
    environment: 'node',
    globals: true,
    include: ['src/repository/supabase/*.integration.test.ts'],
    env: { SUPABASE_URL: url, SUPABASE_ANON_KEY: anonKey },
    // 同じ DB・同じ世帯を触るのでファイルもテストも直列にする
    fileParallelism: false,
    testTimeout: 30_000,
    // beforeAll のサインインのリトライ上限（60秒）より長くする。どれも超えたら必ず失敗で終わる
    hookTimeout: 90_000,
    teardownTimeout: 10_000,
  },
})

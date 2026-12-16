const STORAGE_KEY = 'kaji.lastUsername'
// Supabase Auth は email 形式を要求するので、ユーザー名を予約済みの架空ドメインに載せる
const LOGIN_EMAIL_DOMAIN = 'kaji.invalid'

export function toLoginEmail(username: string): string {
  return `${username}@${LOGIN_EMAIL_DOMAIN}`
}

// localStorage はプライベートモード等で例外になりうる。覚えられなくてもログイン自体は続行できるので握りつぶす
export function readLastUsername(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeLastUsername(username: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, username)
  } catch {
    // 記憶は便宜機能なので失敗しても無視する
  }
}

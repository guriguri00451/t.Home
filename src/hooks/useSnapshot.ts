import { useCallback, useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../repository'
import { useRepository } from './RepositoryContext'

export interface SnapshotState {
  snapshot: Snapshot | null
  error: Error | null
}

/**
 * Snapshot を取得し、subscribe の通知（＝「再取得してね」の合図）のたびに取り直す。
 * 通知のペイロードで状態を組み立てない（architecture.md 1）。
 */
export function useSnapshot(): SnapshotState {
  const repository = useRepository()
  const [state, setState] = useState<SnapshotState>({ snapshot: null, error: null })
  // 古い取得が新しい取得を追い越して上書きしないように、最後に始めた取得だけ反映する
  const latestRequestId = useRef(0)

  const refetch = useCallback(async () => {
    const requestId = ++latestRequestId.current
    try {
      const snapshot = await repository.getSnapshot()
      if (requestId === latestRequestId.current) setState({ snapshot, error: null })
    } catch (cause) {
      if (requestId !== latestRequestId.current) return
      const error = cause instanceof Error ? cause : new Error(String(cause))
      setState((previous) => ({ snapshot: previous.snapshot, error }))
    }
  }, [repository])

  useEffect(() => {
    void refetch()
    const unsubscribe = repository.subscribe(() => void refetch())
    return () => {
      // アンマウント・Repository 差し替え後に届く取得結果を捨てる
      latestRequestId.current++
      unsubscribe()
    }
  }, [repository, refetch])

  return state
}

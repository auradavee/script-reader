import { useEffect, useRef } from 'react'

interface WakeLockSentinelLike {
  released: boolean
  release: () => Promise<void>
  addEventListener: (type: 'release', listener: () => void) => void
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>
}

function getWakeLock(): WakeLockLike | null {
  const nav = navigator as Navigator & { wakeLock?: WakeLockLike }
  return nav.wakeLock ?? null
}

/**
 * Hold the screen awake while a scene is running. Supported on iOS 16.4+.
 * The lock is dropped by the OS whenever the tab is hidden, so it is
 * re-requested on visibility change.
 */
export function useWakeLock(active: boolean): void {
  const sentinel = useRef<WakeLockSentinelLike | null>(null)

  useEffect(() => {
    const wakeLock = getWakeLock()
    if (!wakeLock) return

    let cancelled = false

    const acquire = async () => {
      if (cancelled || !active || document.visibilityState !== 'visible') return
      if (sentinel.current && !sentinel.current.released) return
      try {
        sentinel.current = await wakeLock.request('screen')
      } catch {
        // Denied or unsupported; the screen will just dim as usual.
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire()
    }

    void acquire()
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      const held = sentinel.current
      sentinel.current = null
      if (held && !held.released) void held.release().catch(() => {})
    }
  }, [active])
}

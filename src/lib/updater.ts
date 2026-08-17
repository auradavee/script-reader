import { registerSW } from 'virtual:pwa-register'

/**
 * Keep the installed app on the latest build.
 *
 * The default registration only installs the new worker; the running page keeps
 * the JavaScript it started with. On iOS a Home Screen app is usually *resumed*
 * rather than reloaded, so that stale copy can survive for days — new code ships
 * and the phone never runs it. Hence: poll for updates, and reload once the new
 * worker actually takes control.
 */
export function startUpdater(): void {
  if (!('serviceWorker' in navigator)) return

  // clientsClaim fires this on the very first install too, where there is
  // nothing stale to replace and a reload would be pointless.
  const hadController = Boolean(navigator.serviceWorker.controller)
  let reloading = false

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return
    reloading = true
    window.location.reload()
  })

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return
      const check = () => void registration.update().catch(() => {})
      // Check on launch, when brought back to the foreground, and hourly.
      check()
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
      setInterval(check, 60 * 60 * 1000)
    },
  })
}

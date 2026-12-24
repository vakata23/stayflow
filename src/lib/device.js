import { useSyncExternalStore } from 'react'

/** Инсталирано приложение (PWA на телефона, Capacitor): там е собственикът, а не нов посетител. */
export function isInstalledApp() {
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true ||
      Boolean(window.Capacitor?.isNativePlatform?.())
    )
  } catch {
    return false
  }
}

function subscribeOnline(cb) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}
/** Има ли мрежа според телефона (false е сигурно „няма“; true значи само, че има връзка с мрежа). */
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine)

/* Chrome на Android праща „beforeinstallprompt“ веднъж, често преди екранът да е готов — пазим го за бутона „Инсталирай“. */
let promptEvent = null
const promptListeners = new Set()
const setPromptEvent = (e) => {
  promptEvent = e
  promptListeners.forEach((l) => l())
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  setPromptEvent(e)
})
window.addEventListener('appinstalled', () => setPromptEvent(null))
export const useInstallEvent = () =>
  useSyncExternalStore(
    (cb) => {
      promptListeners.add(cb)
      return () => promptListeners.delete(cb)
    },
    () => promptEvent
  )
/** Показва прозореца на Android за инсталиране; събитието важи само за един опит. */
export function askInstall() {
  promptEvent?.prompt()
  setPromptEvent(null)
}

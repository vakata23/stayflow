/** Само в апликацията за телефон (vite build --mode native): „Назад“, връзки към сайта и файлове. */
import { App } from '@capacitor/app'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { appOrigin } from './appUrl'

export function setupNative() {
  App.addListener('backButton', ({ canGoBack }) => (canGoBack ? window.history.back() : App.minimizeApp()))

  // „Отвори в нов раздел“ към наша страница: в браузъра на телефона тя е на сайта, не на https://localhost
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest?.('a[target="_blank"]')
      if (a && a.origin === window.location.origin) a.href = appOrigin() + a.pathname + a.search + a.hash
    },
    true
  )
}

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result.slice(r.result.indexOf(',') + 1))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })

/** Файлът отива в прозореца „Сподели“ на телефона: запис, Viber, имейл, печат. */
export async function shareFile(blob, filename) {
  const { uri } = await Filesystem.writeFile({
    path: filename.replace(/[\\/:*?"<>|]/g, '-'),
    data: await toBase64(blob),
    directory: Directory.Cache,
  })
  await Share.share({ files: [uri] }).catch((e) => {
    if (!/cancel/i.test(e?.message ?? '')) throw e
  })
}

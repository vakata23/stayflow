import { useState } from 'react'
import { Smartphone, X } from 'lucide-react'
import { Button } from './ui'
import { askInstall, isInstalledApp, useInstallEvent } from '../lib/device'

const HIDE_KEY = 'stayflow.installHidden'
const wasHidden = () => {
  try {
    return localStorage.getItem(HIDE_KEY) === '1'
  } catch {
    return false
  }
}

/** Подкана „Сложи StayFlow на телефона си“: само на телефон, само в браузъра (не в инсталираното), докато не се затвори. */
export default function InstallPrompt({ className = '' }) {
  const [hidden, setHidden] = useState(wasHidden)
  const canAsk = useInstallEvent()
  if (hidden || isInstalledApp()) return null

  const hide = () => {
    setHidden(true)
    try {
      localStorage.setItem(HIDE_KEY, '1')
    } catch {
      /* без запис — ще се покаже пак следващия път */
    }
  }

  return (
    <section aria-labelledby="install-title" className={`card p-4 lg:hidden ${className}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <Smartphone className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="install-title" className="text-base font-semibold text-ink">Сложи StayFlow на телефона си</h2>
          <p className="mt-0.5 text-sm text-ink-soft">Отваря се от иконка, на цял екран. Не се тегли от магазин.</p>
        </div>
        <button type="button" onClick={hide} className="icon-btn -mr-2 -mt-2 shrink-0" aria-label="Скрий подканата">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      {canAsk && (
        <Button onClick={askInstall} className="mt-3 w-full">
          Инсталирай
        </Button>
      )}
      <details className="mt-2 border-t border-line">
        <summary className="flex min-h-11 items-center font-semibold text-accent-ink">На iPhone</summary>
        <ol className="list-decimal space-y-1 pb-3 pl-5 text-sm text-ink-soft">
          <li>Отворете тази страница в Safari.</li>
          <li>Натиснете „Сподели“ (квадратче със стрелка нагоре). Ако не го виждате, първо натиснете трите точки.</li>
          <li>Изберете „Добави към началния екран“ и потвърдете.</li>
        </ol>
      </details>
      <details className="border-t border-line">
        <summary className="flex min-h-11 items-center font-semibold text-accent-ink">На Android</summary>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
          <li>Отворете тази страница в Chrome.</li>
          <li>Натиснете трите точки горе вдясно.</li>
          <li>Изберете „Добавяне към началния екран“ или „Инсталиране“ и потвърдете.</li>
        </ol>
      </details>
    </section>
  )
}

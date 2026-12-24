import { useEffect, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Ellipsis } from 'lucide-react'
import { slideIndicator } from '../lib/motion'

/**
 * Плаваща долна лента на телефон: 5 места, светла, заоблена, малко над долния ръб
 * (място за жеста). Всяко място е икона с име под нея; активното е върху „хапче“ в мек теракот.
 * Хапчето се плъзга с transform (≤ 180 ms, без пружина); при намалено движение се сменя веднага.
 * Всеки бутон е ≥ 44 px и има aria-label с името.
 */
export default function BottomNav({ tabs, activeKey, pending = 0, moreOpen, onMore }) {
  const hostRef = useRef(null)
  const pillRef = useRef(null)
  const tabRefs = useRef({})
  const activeRef = useRef(activeKey)
  activeRef.current = activeKey
  const placed = useRef(false)

  useLayoutEffect(() => {
    slideIndicator(pillRef.current, tabRefs.current[activeKey], { animate: placed.current })
    placed.current = true
  }, [activeKey])

  // Преоразмеряване (завъртане на екрана, шрифтове): само нова позиция, без анимация.
  useEffect(() => {
    if (typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(() => {
      slideIndicator(pillRef.current, tabRefs.current[activeRef.current], { animate: false })
    })
    ro.observe(hostRef.current)
    return () => ro.disconnect()
  }, [])

  const all = [...tabs, { key: 'more', label: 'Още', icon: Ellipsis }]

  return (
    <nav className="dock" aria-label="Долна навигация">
      <div className="dock-inner" ref={hostRef}>
        <span className="dock-pill" ref={pillRef} aria-hidden="true" />
        {all.map(({ key, label, icon: Icon, to }) => {
          const active = key === activeKey
          const isMore = key === 'more'
          const name = isMore && pending > 0 ? `${label}, чакащи заявки: ${pending}` : label
          const body = (
            <>
              <span className="dock-icon">
                <Icon className="h-[1.375rem] w-[1.375rem]" strokeWidth={active ? 2.1 : 1.8} aria-hidden="true" />
                {isMore && pending > 0 && (
                  <span className="dock-badge" aria-hidden="true" data-count={pending > 9 ? '9+' : String(pending)} />
                )}
              </span>
              <span className="dock-label">{label}</span>
            </>
          )
          const setTab = (el) => {
            tabRefs.current[key] = el
          }
          return isMore ? (
            <button
              key={key}
              ref={setTab}
              type="button"
              className="dock-tab"
              aria-label={name}
              aria-haspopup="dialog"
              aria-expanded={!!moreOpen}
              aria-current={active ? 'page' : undefined}
              data-active={active ? '1' : undefined}
              onClick={onMore}
            >
              {body}
            </button>
          ) : (
            <Link key={key} ref={setTab} to={to} className="dock-tab" aria-label={name} aria-current={active ? 'page' : undefined} data-active={active ? '1' : undefined}>
              {body}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

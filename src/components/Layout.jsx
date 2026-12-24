import { useState, useEffect, useRef } from 'react'
import { NavLink, Link, Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  TrendingUp,
  ClipboardCheck,
  StickyNote,
  CalendarDays,
  BadgePercent,
  BookMarked,
  Inbox,
  Bell,
  MapPin,
  KeyRound,
  FileText,
  FileCheck2,
  MessageSquare,
  Contact,
  Building2,
  ScrollText,
  LogOut,
  UserRound,
  Plus,
  Users,
  MessageCircle,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { hasGreekProperty } from '../lib/registry'
import { useAuth } from '../context/AuthContext'
import { Modal } from './ui'
import BottomNav from './BottomNav'
import AppLangSwitch from '../i18n/AppLangSwitch'
import LegalLinks from './LegalLinks'
import { OfflineBar } from './Offline'
import { useAppLang } from '../i18n/appLang'
import { viberUrl } from '../lib/contact'

/* Пет места в долната лента на телефон; всичко останало е в листа „Още“. */
const tabs = [
  { key: 'dashboard', to: '/', label: 'Табло', icon: LayoutDashboard, match: (p) => p === '/' },
  { key: 'calendar', to: '/calendar', label: 'Календар', icon: CalendarDays, match: (p) => p.startsWith('/calendar') },
  { key: 'bookings', to: '/bookings', label: 'Резервации', icon: BookMarked, match: (p) => p.startsWith('/bookings') },
  { key: 'earnings', to: '/earnings', label: 'Приходи', icon: TrendingUp, match: (p) => p.startsWith('/earnings') && !p.startsWith('/earnings/rules') },
]
const activeTabKey = (path) => tabs.find((t) => t.match(path))?.key ?? 'more'

/* Странична лента (голям екран) и лист „Още“ ползват едни и същи места. */
const requests = { to: '/booking-requests', label: 'Заявки', icon: Inbox }
const manageNav = [
  { to: '/', label: 'Табло', icon: LayoutDashboard },
  { to: '/calendar', label: 'Календар', icon: CalendarDays },
  { to: '/bookings', label: 'Резервации', icon: BookMarked },
  requests,
  { to: '/earnings', label: 'Приходи', icon: TrendingUp },
]
const workNav = [
  { to: '/cleaning-tasks', label: 'Камериерски задачи', icon: ClipboardCheck },
  { to: '/cleaning-notes', label: 'Бележки от почистване', icon: StickyNote },
  { to: '/pricing', label: 'Ценови планове', icon: BadgePercent },
  { to: '/guest-cards', label: 'Адресни карти', icon: MapPin },
  { to: '/access-codes', label: 'Кодове за достъп', icon: KeyRound },
  { to: '/guests', label: 'Гости', icon: Contact },
  { to: '/messages', label: 'Съобщения', icon: MessageSquare },
  { to: '/invoicing', label: 'Фактури към гост', icon: FileText },
]
/* Само когато поне един имот е в Гърция (миграция 017 + включено в „Регистрация в Гърция“). */
const declarationsNav = { to: '/declarations', label: 'Декларации', icon: FileCheck2 }
const settingsNav = [
  { to: '/properties', label: 'Имоти', icon: Building2 },
  { to: '/notifications', label: 'Известия', icon: Bell },
  { to: '/earnings/rules', label: 'Правила', icon: ScrollText },
  { to: '/profile', label: 'Профил', icon: UserRound },
]
/* Листът „Още“ на телефон: първо най-честото, после работните инструменти */
const moreOften = [requests, settingsNav[0], settingsNav[1], settingsNav[2], settingsNav[3]]

/* Само за администратора на StayFlow (app_admins): заявки за достъп и клиенти. */
const adminNav = [{ to: '/admin/clients', label: 'Клиенти', icon: Users }]

const exactPaths = new Set(['/', '/earnings'])

/** Къде плаващият бутон не се показва: дълги форми (имот, профил), където би закривал бутона „Запази“. */
const hidesNewBooking = (path) => path === '/properties/new' || path === '/profile' || /^\/properties\/[^/]+\/(setup|preview)$/.test(path)

function NavGroup({ title, items, onNavigate, badges }) {
  return (
    <div>
      <p className="px-3.5 pb-0.5 pt-2.5 font-display text-[0.9375rem] font-medium italic text-ink-muted">{title}</p>
      <ul className="space-y-0.5">
        {items.map(({ to, label, icon: Icon }) => {
          const badge = badges?.[to]
          return (
            <li key={to}>
              <NavLink
                to={to}
                end={exactPaths.has(to)}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `group flex min-h-11 items-center gap-3 rounded-[0.8125rem] px-3.5 text-[0.9375rem] transition-colors [@media(hover:hover)_and_(pointer:fine)]:min-h-[2rem] ${
                    isActive ? 'bg-accent-soft font-semibold text-accent-ink' : 'font-medium text-ink-soft hover:bg-sunken hover:text-ink'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={`h-[1.125rem] w-[1.125rem] shrink-0 ${isActive ? 'text-accent' : 'text-ink-muted'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {badge > 0 && (
                      <span className="grid h-[1.375rem] min-w-[1.375rem] place-items-center rounded-full bg-accent px-1.5 text-xs font-bold text-on-accent">
                        {badge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Логото: къщичка с вълна + надпис (public/brand, от design/brand/logo-source.jpg през scripts/make-logo-assets.py). */
function Brand({ className = '' }) {
  return (
    <Link to="/" className={`flex items-center ${className}`} aria-label="StayFlow — към таблото">
      <img src="/brand/logo-horizontal.png" alt="" width="1100" height="241" className="h-9 w-auto lg:h-11" />
    </Link>
  )
}

/**
 * Менюто отстрани се превърта на нисък екран. Докато има още скрити места под видимите, долният
 * ръб бледнее — иначе „Известия“ и „Правила“ стояха отрязани без никакъв знак, че има още.
 */
function useScrollFade() {
  const ref = useRef(null)
  const [fade, setFade] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setFade(el.scrollHeight - el.scrollTop - el.clientHeight > 4)
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [])
  return [ref, fade]
}

function Avatar({ initials, className = '' }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-accent-soft font-bold text-accent-ink ${className}`} aria-hidden="true">
      {initials}
    </span>
  )
}

export default function Layout() {
  const { user, profile, signOut, access } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  // от календара формата се отваря в самия календар, с попълнени дати; иначе в „Резервации“
  const newBookingPage = location.pathname === '/calendar' ? '/calendar' : '/bookings'
  const { lang } = useAppLang()
  const [moreOpen, setMoreOpen] = useState(false)
  const [pendingRequests, setPendingRequests] = useState(0)
  const [propertyCount, setPropertyCount] = useState(null)
  const [greek, setGreek] = useState(false)
  const [navRef, navFade] = useScrollFade()

  // Презарежда се при всяка смяна на страница — лека заявка, пресен брой
  // след всяко приемане/отказ на заявка от собственика.
  useEffect(() => {
    supabase
      .from('booking_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .then(({ count }) => setPendingRequests(count ?? 0))
  }, [location.pathname])

  // Плаващият бутон „Нова резервация“ има смисъл само при поне един имот; броят се обновява и след добавяне на имот.
  useEffect(() => {
    supabase
      .from('properties')
      .select('id', { count: 'exact', head: true })
      .then(({ count }) => setPropertyCount(count ?? 0))
  }, [location.pathname])

  // Екранът „Декларации“ се показва само при имот в Гърция; проверява се при смяна на страница (след включване в имота).
  useEffect(() => {
    hasGreekProperty().then(setGreek).catch(() => setGreek(false))
  }, [location.pathname])

  // Листът се затваря при всяка смяна на страница
  useEffect(() => {
    setMoreOpen(false)
  }, [location.pathname])

  const displayName = profile?.full_name?.trim() || user?.email || ''
  const initials = (profile?.full_name?.trim() || user?.email || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const badges = { [requests.to]: pendingRequests }

  return (
    <div className="min-h-dvh bg-surface">
      {/* Голям екран: светла странична лента в крем */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[17.25rem] flex-col border-r border-line bg-surface px-5 pb-5 pt-8 lg:flex">
        <Brand className="px-3 pb-3" />
        <nav
          ref={navRef}
          aria-label="Основно меню"
          className={`-mx-1 min-h-0 flex-1 overflow-y-auto px-1 ${navFade ? '[mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]' : ''}`}
        >
          <NavGroup title="Управление" items={manageNav} badges={badges} />
          <NavGroup title="Работа" items={greek ? [...workNav, declarationsNav] : workNav} />
          {/* На голям екран профилът е в блока с името най-долу — така менюто се побира на 900 px без превъртане */}
          <NavGroup title="Настройки" items={settingsNav.slice(0, 3)} />
          {access?.isAdmin && <NavGroup title="Администрация" items={adminNav} />}
        </nav>
        <div className="mt-3 px-3">
          <AppLangSwitch />
        </div>
        <div className="mt-3 flex items-center gap-3 border-t border-line px-3 pt-4">
          <Link to="/profile" title="Профил и настройки" className="-m-1.5 flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-sunken">
            <Avatar initials={initials} className="h-10 w-10 text-[0.9375rem]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.9375rem] font-semibold leading-tight" translate="no">{displayName}</span>
              {user?.email && displayName !== user.email && <span className="block truncate text-[0.8125rem] leading-tight text-ink-muted">{user.email}</span>}
            </span>
          </Link>
          <button type="button" onClick={handleSignOut} className="icon-btn shrink-0" aria-label="Изход" title="Изход">
            <LogOut className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* Телефон: кратка марка горе; навигацията е плаващата лента долу */}
      <header className="flex h-14 items-center px-4 sm:px-6 lg:hidden">
        <Brand />
      </header>

      <main className="lg:pl-[17.25rem]">
        <div className="mx-auto max-w-[72rem] px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-2 sm:px-6 lg:px-12 lg:pb-20 lg:pt-12">
          <OfflineBar />
          {access?.expiresSoon && !access.isAdmin && (
            <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-warning-soft px-4 py-3 text-warning-ink">
              {access.trial ? (
                <p className="text-sm font-medium">
                  Пробата ви: {access.daysLeft === 0 ? 'приключва днес' : access.daysLeft === 1 ? 'остава 1 ден' : `остават ${access.daysLeft} дни`}. Изберете пакет, за да продължите.
                </p>
              ) : (
                <p className="text-sm font-medium">
                  Достъпът ви изтича {access.daysLeft === 0 ? 'днес' : access.daysLeft === 1 ? 'утре' : `след ${access.daysLeft} дни`}. Пишете ни, за да го подновим.
                </p>
              )}
              {viberUrl && (
                <a href={viberUrl} className="btn btn-secondary btn-sm">
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  Viber
                </a>
              )}
            </div>
          )}
          {/* При смяна на езика екранът се прерисува (дати и месеци по Intl на новия език) */}
          <div key={`${location.pathname}|${lang}`} className="page-in">
            <Outlet />
          </div>
          <footer className="mt-14 border-t border-line pt-4 text-ink-muted">
            <LegalLinks />
          </footer>
        </div>
      </main>

      {propertyCount > 0 && !hidesNewBooking(location.pathname) && (
        <button
          type="button"
          className="fab lg:hidden"
          aria-label="Нова резервация"
          onClick={() => navigate(`${newBookingPage}?new=1`, { replace: location.pathname === newBookingPage })}
        >
          <Plus className="h-6 w-6" aria-hidden="true" />
        </button>
      )}

      <div className="lg:hidden">
        <BottomNav tabs={tabs} activeKey={activeTabKey(location.pathname)} pending={pendingRequests} moreOpen={moreOpen} onMore={() => setMoreOpen(true)} />
      </div>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="Още" variant="sheet">
        <nav aria-label="Още" className="-mx-1">
          <MoreList items={moreOften} badges={badges} />
          <p className="px-2 pb-2 pt-4 font-display text-[0.9375rem] font-medium italic text-ink-muted">Работа</p>
          <MoreList items={greek ? [...workNav, declarationsNav] : workNav} grid />
          {access?.isAdmin && (
            <>
              <p className="px-2 pb-2 pt-4 font-display text-[0.9375rem] font-medium italic text-ink-muted">Администрация</p>
              <MoreList items={adminNav} grid />
            </>
          )}
        </nav>
        <div className="mt-4">
          <AppLangSwitch />
        </div>
        <div className="mt-4 flex items-center gap-3 border-t border-line pt-4">
          <Link to="/profile" className="-m-1.5 flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 active:bg-sunken">
            <Avatar initials={initials} className="h-11 w-11 text-[0.9375rem]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.9375rem] font-semibold leading-tight" translate="no">{displayName}</span>
              {user?.email && displayName !== user.email && <span className="block truncate text-[0.8125rem] leading-tight text-ink-muted">{user.email}</span>}
            </span>
          </Link>
          <button type="button" onClick={handleSignOut} className="btn btn-secondary">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Изход
          </button>
        </div>
      </Modal>
    </div>
  )
}

function MoreList({ items, badges, grid }) {
  return (
    <ul className={grid ? 'grid grid-cols-2 gap-1' : undefined}>
      {items.map(({ to, label, icon: Icon }) => {
        const badge = badges?.[to]
        return (
          <li key={to}>
            <Link
              to={to}
              className={`flex items-center gap-3 rounded-2xl px-2 font-medium text-ink transition-colors active:bg-sunken ${grid ? 'min-h-[3.75rem] text-[0.9375rem] leading-tight' : 'min-h-14 gap-3.5 text-base'}`}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className={`min-w-0 flex-1 ${grid ? '' : 'truncate'}`}>{label}</span>
              {badge > 0 && (
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-accent px-2 text-xs font-bold text-on-accent" aria-label={`чакащи: ${badge}`}>
                  {badge}
                </span>
              )}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

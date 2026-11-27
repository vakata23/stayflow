import { useEffect, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import {
  Wifi,
  KeyRound,
  MapPin,
  ScrollText,
  Phone,
  LogOut,
  Copy,
  Check,
  Loader2,
  AlertCircle,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { LANGUAGES, useStayLang, useDocumentLang } from '../stay/i18n'
import { formatDate } from '../../lib/localeDates'

function CopyRow({ label, value, mono }) {
  const [copied, setCopied] = useState(false)
  if (!value) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* клипбордът може да е блокиран — стойността е видима за ръчно копиране */
    }
  }

  return (
    <button
      onClick={copy}
      className="flex w-full items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 text-left shadow-sm ring-1 ring-line transition-colors active:bg-sunken"
    >
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</p>
        <p className={`mt-0.5 truncate text-base font-semibold text-ink ${mono ? 'font-mono' : ''}`}>
          {value}
        </p>
      </div>
      {copied ? (
        <Check className="h-5 w-5 shrink-0 text-success" />
      ) : (
        <Copy className="h-5 w-5 shrink-0 text-ink-muted" />
      )}
    </button>
  )
}

function Section({ icon: Icon, title, children }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-ink-soft">
        <Icon className="h-4 w-4" />
        {title}
      </h2>
      {children}
    </section>
  )
}

export default function GuestCard() {
  const { id, token } = useParams()
  const { t, lang, setLang, htmlLang, locale } = useStayLang()
  useDocumentLang()
  const justPaid = new URLSearchParams(useLocation().search).get('paid') === '1' // Stripe връща госта тук след плащане
  const [card, setCard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    let cancelled = false

    // /guest/b/<ключ> — връзката за една резервация; /guest/<имот> — общата, без Wi-Fi и код
    const request = token ? supabase.rpc('guest_card_by_booking', { p_token: token }) : supabase.rpc('guest_card', { p_property_id: id })
    request.then(({ data, error }) => {
        if (cancelled) return
        if (error || !data || data.length === 0) {
          setNotFound(true)
        } else {
          setCard(data[0])
        }
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [id, token])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-sunken">
        <Loader2 className="h-7 w-7 animate-spin text-accent" />
      </div>
    )
  }

  if (notFound) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-sunken p-6">
        <div className="max-w-sm rounded-2xl bg-card p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-sunken">
            <AlertCircle className="h-6 w-6 text-ink-muted" />
          </div>
          <h1 className="mt-4 text-lg font-bold">{t('gc.notFound')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('gc.notFoundText')}</p>
        </div>
      </div>
    )
  }

  const fullAddress = [card.address, card.city].filter(Boolean).join(', ')
  const mapsUrl = fullAddress
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`
    : null

  return (
    // езикът на тази страница е на госта (6 езика) — преводачът на приложението не я пипа
    <div className="min-h-screen bg-sunken pb-12" translate="no" lang={htmlLang}>
      {/* Hero */}
      <div className="relative h-56 bg-accent-hover">
        {card.cover_image_url && (
          <img
            src={card.cover_image_url}
            alt={card.name}
            className="h-full w-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-ink/70 to-ink/10" />
        <div className="absolute bottom-4 left-0 right-0 px-5">
          <div className="mx-auto max-w-md">
            <h1 className="text-2xl font-bold text-white drop-shadow">{card.name}</h1>
            {fullAddress && (
              <p className="mt-1 flex items-center gap-1.5 text-sm text-white/90 drop-shadow">
                <MapPin className="h-4 w-4" />
                {fullAddress}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-md space-y-6 px-5 pt-6">
        <div className="flex justify-end">
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label={t('language')}
            className="min-h-11 rounded-lg border border-line-strong bg-card px-3 text-sm text-ink"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code} lang={l.html}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        {justPaid && (
          // Само подсказка: адресът може да се отвори и без плащане, затова не твърдим, че парите са получени.
          <div role="status" className="rounded-xl bg-success-soft px-4 py-3 text-center text-sm font-medium text-success-ink">
            {t('gc.paid')}
          </div>
        )}
        <div className="rounded-xl bg-accent-soft px-4 py-3 text-center text-sm font-medium text-accent-ink">
          {t('gc.welcome')}
        </div>

        {card.access_state !== 'open' && (
          <div className="rounded-xl bg-card px-4 py-3 text-sm text-ink-soft shadow-sm ring-1 ring-line">
            {card.access_state === 'early'
              ? t('gc.early', { date: formatDate(locale, new Date(`${card.check_in}T12:00:00`), { day: 'numeric', month: 'long' }) })
              : card.access_state === 'over'
                ? t('gc.over')
                : t('gc.personal')}
          </div>
        )}

        {(card.wifi_name || card.wifi_password) && (
          <Section icon={Wifi} title="WiFi">
            <div className="space-y-2">
              <CopyRow label={t('gc.network')} value={card.wifi_name} />
              <CopyRow label={t('gc.password')} value={card.wifi_password} mono />
            </div>
          </Section>
        )}

        {card.access_code && (
          <Section icon={KeyRound} title={t('gc.access')}>
            <CopyRow label={t('gc.code')} value={card.access_code} mono />
          </Section>
        )}

        {mapsUrl && (
          <Section icon={MapPin} title={t('gc.location')}>
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-xl bg-card px-4 py-3 shadow-sm ring-1 ring-line active:bg-sunken"
            >
              <div>
                <p className="text-base font-semibold text-ink">{fullAddress}</p>
                <p className="mt-0.5 text-xs text-accent">{t('gc.maps')} →</p>
              </div>
              <MapPin className="h-5 w-5 shrink-0 text-ink-muted" />
            </a>
          </Section>
        )}

        {card.house_rules && (
          <Section icon={ScrollText} title={t('gc.rules')}>
            <div className="rounded-xl bg-card p-4 shadow-sm ring-1 ring-line">
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink-soft">
                {card.house_rules}
              </p>
            </div>
          </Section>
        )}

        <Section icon={LogOut} title={t('gc.leaving')}>
          <div className="rounded-xl bg-card p-4 text-sm leading-relaxed text-ink-soft shadow-sm ring-1 ring-line">
            <ul className="space-y-1.5">
              <li>• {t('gc.leave1')}</li>
              <li>• {t('gc.leave2')}</li>
              <li>• {t('gc.leave3')}</li>
            </ul>
          </div>
        </Section>

        {card.contact_phone && (
          <Section icon={Phone} title={t('gc.contact')}>
            <a
              href={`tel:${card.contact_phone}`}
              className="flex items-center justify-between rounded-xl bg-card px-4 py-3 shadow-sm ring-1 ring-line active:bg-sunken"
            >
              <div>
                {card.contact_name && (
                  <p className="text-base font-semibold text-ink">{card.contact_name}</p>
                )}
                <p className="mt-0.5 text-sm text-accent">{card.contact_phone}</p>
              </div>
              <Phone className="h-5 w-5 shrink-0 text-ink-muted" />
            </a>
          </Section>
        )}

        <div className="flex items-center justify-center gap-1.5 pt-2 text-xs text-ink-muted">
          <img src="/brand/logo-mark.png" alt="" width="440" height="242" className="h-4 w-auto" />
          StayFlow
        </div>
      </div>
    </div>
  )
}

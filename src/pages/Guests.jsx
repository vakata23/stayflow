import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Mail, MessageCircle, Phone, Search, Send, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { todayISO, formatDateBG } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { downloadCsv } from '../lib/earnings'
import { waNumber } from '../lib/guestConfirm'
import { buildGuests, searchGuests, GUEST_CSV_HEADERS, guestCsvRows } from '../lib/guestBook'
import { PageHeader, Card, Input, Button, Alert, Spinner, EmptyState, Badge } from '../components/ui'

const PAGE = 1000

/** Всички резервации на порции — базата връща най-много 1000 реда наведнъж. */
async function loadAll() {
  const rows = []
  for (let from = 0; from < 20 * PAGE; from += PAGE) {
    const { data, error } = await supabase
      .from('bookings')
      .select('id, property_id, guest_name, guest_phone, guest_email, check_in, check_out, total_price, status, external_uid')
      .order('check_in')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data ?? []).length < PAGE) break
  }
  return rows
}

/** „Гости“: всеки човек веднъж — колко пъти е идвал, кога идва пак и бърза връзка с него. */
export default function Guests() {
  const [guests, setGuests] = useState(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    let off = false
    loadAll()
      .then((rows) => !off && setGuests(buildGuests(rows, todayISO())))
      .catch((e) => {
        if (off) return
        setError('Неуспешно зареждане на гостите: ' + e.message)
        setGuests([])
      })
    return () => {
      off = true
    }
  }, [])

  const shown = useMemo(() => searchGuests(guests ?? [], query), [guests, query])
  const btn = 'btn btn-secondary btn-sm'

  return (
    <div>
      <PageHeader
        icon={Users}
        title="Гости"
        description="Всеки гост веднъж: колко пъти е идвал, кога идва пак и как да се свържете с него."
        action={
          <Button variant="secondary" disabled={shown.length === 0} onClick={() => downloadCsv('gosti.csv', GUEST_CSV_HEADERS, guestCsvRows(shown))}>
            <Download className="h-4 w-4" />
            Експорт CSV
          </Button>
        }
      />

      <div className="mt-8 space-y-4">
        {error && <Alert>{error}</Alert>}
        {guests === null ? (
          <Spinner />
        ) : guests.length === 0 ? (
          <EmptyState icon={Users} title="Още няма гости" description="Гостите се появяват тук от резервациите ви." />
        ) : (
          <>
            <label className="relative block max-w-md">
              <span className="sr-only">Търсене на гост</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <Input className="!pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Име, телефон или имейл" />
            </label>
            {shown.length === 0 ? (
              <p className="text-sm text-ink-muted">Няма гост с такова име, телефон или имейл.</p>
            ) : (
              <ul className="space-y-3">
                {shown.map((g) => {
                  const wa = waNumber(g.phone)
                  return (
                    <li key={g.key}>
                      <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                            <Link to={`/bookings?focus=${g.lastBookingId}`} className="hover:text-accent-ink">
                              <span translate="no">{g.name}</span>
                            </Link>
                            {g.stays > 1 && <Badge tone="accent">Връщащ се</Badge>}
                          </p>
                          <p className="mt-0.5 text-sm text-ink-soft">
                            {`Престои: ${g.stays} · нощувки: ${g.nights}`}
                            {g.total > 0 && <> · {formatMoney(g.total)}</>}
                          </p>
                          <p className="mt-0.5 text-sm text-ink-muted">
                            {g.upcoming ? `Настаняване: ${formatDateBG(g.upcoming)}` : g.lastStay ? `Последен престой: ${formatDateBG(g.lastStay)}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {g.phone && (
                            <a className={btn} href={`tel:${g.phone.replace(/[^\d+]/g, '')}`} aria-label={`Обади се: ${g.name}`}>
                              <Phone className="h-4 w-4" aria-hidden="true" /> Обади се
                            </a>
                          )}
                          {wa && (
                            <>
                              <a className={btn} href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">
                                <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
                              </a>
                              <a className={btn} href={`viber://chat?number=%2B${wa}`}>
                                <Send className="h-4 w-4" aria-hidden="true" /> Viber
                              </a>
                            </>
                          )}
                          {g.email && (
                            <a className={btn} href={`mailto:${g.email}`}>
                              <Mail className="h-4 w-4" aria-hidden="true" /> Имейл
                            </a>
                          )}
                        </div>
                      </Card>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}

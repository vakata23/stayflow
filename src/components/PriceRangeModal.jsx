import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatDateBG } from '../lib/dates'
import { Modal, Field, Input, Button, Alert } from './ui'

/**
 * Цена и минимален престой за избраните в календара дни. Записва ценово правило за конкретни дати — то бие сезона и
 * основната цена, а при застъпване важи най-новото. range: { from, to } (включително).
 */
export default function PriceRangeModal({ range, property, rules, onClose, onSaved }) {
  const [price, setPrice] = useState('')
  const [minNights, setMinNights] = useState(1)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const open = Boolean(range)

  useEffect(() => {
    if (!open) return
    setPrice('')
    setMinNights(1)
    setError(null)
    setConfirmId(null)
  }, [open, range?.from, range?.to])

  const covering = range ? rules.filter((r) => r.start_date <= range.to && r.end_date >= range.from) : []

  const save = async (e) => {
    e.preventDefault()
    setError(null)
    if (!(Number(price) > 0)) return setError('Въведете цена на нощувка, по-голяма от нула.')
    if (!Number.isInteger(Number(minNights)) || Number(minNights) < 1 || Number(minNights) > 365) return setError('Минималният престой е цяло число от 1 до 365.')
    setSaving(true)
    const { error } = await supabase.from('pricing_rules').insert({
      property_id: property.id,
      start_date: range.from,
      end_date: range.to,
      price_per_night: Number(price),
      min_nights: Number(minNights),
    })
    setSaving(false)
    if (error) return setError('Неуспешно записване: ' + error.message)
    onSaved()
  }

  const remove = async (id) => {
    setError(null)
    const { error } = await supabase.from('pricing_rules').delete().eq('id', id)
    if (error) return setError('Неуспешно изтриване: ' + error.message)
    onSaved()
  }

  return (
    <Modal open={open} onClose={onClose} title="Цена за избраните дни" description={range ? `${formatDateBG(range.from)} – ${formatDateBG(range.to)}` : ''}>
      <p className="mb-4 text-sm font-medium text-ink" translate="no">{property?.name}</p>
      <form onSubmit={save} noValidate className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Цена на нощувка (€)">
            <Input type="number" inputMode="decimal" min={1} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label="Минимален престой (нощувки)">
            <Input type="number" inputMode="numeric" min={1} max={365} value={minNights} onChange={(e) => setMinNights(e.target.value)} />
          </Field>
        </div>
        <Button type="submit" loading={saving}>
          Запази цената
        </Button>
      </form>

      {covering.length > 0 && (
        <section className="mt-5" data-testid="range-rules">
          <h3 className="mb-2 text-sm font-semibold text-ink">Правила, които вече важат за тези дни</h3>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {covering.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="text-ink-soft">
                  <span translate="no">{`${formatDateBG(r.start_date)} – ${formatDateBG(r.end_date)} · ${Number(r.price_per_night).toFixed(2)} €`}</span>
                  <span>{` · мин. ${r.min_nights}`}</span>
                </span>
                {confirmId === r.id ? (
                  <span className="flex gap-2">
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(r.id)}>
                      Изтрий правилото
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmId(null)}>
                      Не
                    </button>
                  </span>
                ) : (
                  <button type="button" className="rounded p-2 text-ink-muted hover:bg-danger-soft hover:text-danger" aria-label="Изтрий правилото" onClick={() => setConfirmId(r.id)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Modal>
  )
}

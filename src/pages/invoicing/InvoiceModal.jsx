import { useState, useEffect } from 'react'
import { FileText } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { nightsBetween, formatDateBG, todayISO } from '../../lib/dates'
import { nextInvoiceNumber } from '../../lib/invoices'
import { generateInvoicePdf } from '../../lib/invoicePdf'
import { downloadBlob } from '../../lib/downloadBlob'
import { Field, Input, Select, Button, Alert } from '../../components/ui'
import { useDialogA11y } from '../../lib/useDialogA11y'

export default function InvoiceModal({ open, onClose, onSaved, bookings, properties, profile }) {
  const dlg = useDialogA11y(open, onClose)
  const { user } = useAuth()

  const [bookingId, setBookingId] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [issueDate, setIssueDate] = useState(todayISO())
  const [guestName, setGuestName] = useState('')
  const [guestPhone, setGuestPhone] = useState('')
  const [guestEmail, setGuestEmail] = useState('')
  const [amount, setAmount] = useState('')

  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  // вече издадени фактури за избраната резервация — предупреждаваме, преди да се издаде втора
  const [issued, setIssued] = useState([])

  useEffect(() => {
    setIssued([])
    if (!bookingId) return
    let off = false
    supabase
      .from('invoices')
      .select('*')
      .eq('booking_id', bookingId)
      .then(({ data }) => {
        // анулираните не пречат на нова фактура
        if (!off) setIssued((data ?? []).filter((r) => !r.cancelled_at).map((r) => r.invoice_number))
      })
    return () => {
      off = true
    }
  }, [bookingId])

  useEffect(() => {
    if (!open) return
    setError(null)
    setIssueDate(todayISO())
    setBookingId('')
    setGuestName('')
    setGuestPhone('')
    setGuestEmail('')
    setAmount('')
    nextInvoiceNumber()
      .then(setInvoiceNumber)
      .catch(() => setInvoiceNumber(''))
  }, [open])

  // Избор на резервация → автоматично попълва данните на госта.
  const onPickBooking = (e) => {
    const id = e.target.value
    setBookingId(id)
    const b = bookings.find((x) => x.id === id)
    if (b) {
      setGuestName(b.guest_name ?? '')
      setGuestPhone(b.guest_phone ?? '')
      setGuestEmail(b.guest_email ?? '')
      setAmount(b.total_price != null ? String(b.total_price) : '')
    }
  }

  if (!open) return null

  const booking = bookings.find((b) => b.id === bookingId)
  const property = booking ? properties.find((p) => p.id === booking.property_id) : null

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)

    if (!booking) return setError('Изберете резервация.')
    if (!guestName.trim()) return setError('Името на госта е задължително.')
    if (amount === '' || Number(amount) < 0) return setError('Въведете валидна сума.')
    if (!invoiceNumber) return setError('Липсва номер на фактура.')

    setSaving(true)
    try {
      const guestDetails = {
        name: guestName.trim(),
        phone: guestPhone.trim() || null,
        email: guestEmail.trim() || null,
      }

      // 1. Запис в базата
      const { error: dbError } = await supabase.from('invoices').insert({
        booking_id: booking.id,
        invoice_number: invoiceNumber,
        guest_details: guestDetails,
        amount: Number(amount),
        issue_date: issueDate,
      })
      if (dbError) {
        // 23505 = дублиран номер (състезателна заявка) — предлагаме нов
        if (dbError.code === '23505') {
          throw new Error('Този номер вече е използван. Затворете и опитайте отново.')
        }
        throw dbError
      }

      // 2. Генериране и сваляне на PDF
      const { blob, filename } = await generateInvoicePdf({
        invoiceNumber,
        issueDate,
        business: {
          name: profile?.company_name || profile?.full_name || 'StayFlow',
          phone: profile?.phone || '',
        },
        guest: guestDetails,
        property: { name: property?.name || '' },
        period: {
          checkIn: booking.check_in,
          checkOut: booking.check_out,
          nights: nightsBetween(booking.check_in, booking.check_out),
        },
        amount: Number(amount),
      })
      // вече е издадена: провалено споделяне не е провалено издаване, PDF-ът се тегли пак от списъка
      await downloadBlob(blob, filename).catch(() => {})

      onSaved()
      onClose()
    } catch (err) {
      setError('Неуспешно издаване: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8">
      <div className="fixed inset-0 bg-ink/40" onClick={onClose} />

      <div ref={dlg.ref} {...dlg.props} className="outline-none relative w-full max-w-lg rounded-2xl border border-line bg-card shadow-xl">
        <header className="flex items-center gap-2 border-b border-line px-6 py-4">
          <FileText className="h-5 w-5 text-accent" />
          <h2 id={dlg.titleId} className="text-lg font-bold">Издаване на фактура</h2>
        </header>

        <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
          {error && <Alert>{error}</Alert>}

          <Field label="Резервация" required>
            <Select value={bookingId} onChange={onPickBooking}>
              <option value="">— Изберете резервация —</option>
              {bookings.map((b) => {
                const p = properties.find((x) => x.id === b.property_id)
                return (
                  <option key={b.id} value={b.id} translate="no">
                    {b.guest_name} · {p?.name ?? ''} · {formatDateBG(b.check_in)}
                  </option>
                )
              })}
            </Select>
          </Field>

          {issued.length > 0 && (
            <Alert kind="warning">
              За тази резервация вече има издадена фактура: <span translate="no">{issued.join(', ')}</span>. Нова ще бъде втора за същия
              престой.
            </Alert>
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Номер на фактура">
              <Input value={invoiceNumber} readOnly className="bg-sunken font-mono" />
            </Field>
            <Field label="Дата на издаване">
              <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
            </Field>
          </div>

          <div className="rounded-xl border border-line bg-sunken/60 p-4">
            <p className="mb-3 text-[0.8125rem] font-semibold text-ink-soft">
              Данни на получателя
            </p>
            <div className="space-y-4">
              <Field label="Име" required>
                <Input value={guestName} onChange={(e) => setGuestName(e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Телефон">
                  <Input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} />
                </Field>
                <Field label="Имейл">
                  <Input type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} />
                </Field>
              </div>
            </div>
          </div>

          <Field label="Сума (€)" required>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </Field>

          <div className="flex justify-end gap-3 border-t border-line pt-5">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Отказ
            </Button>
            <Button type="submit" loading={saving}>
              <FileText className="h-4 w-4" />
              Издай и свали PDF
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

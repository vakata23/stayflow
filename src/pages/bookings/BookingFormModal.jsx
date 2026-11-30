import { useState, useEffect, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { nightsBetween, formatDateBG, addDays, fromISODate, toISODate } from '../../lib/dates'
import { splitSyncNote, joinSyncNote } from '../../lib/icalSync'
import { hasBlocks, isBlock, BLOCK_NAME } from '../../lib/blocks'
import { fetchPropertySettings, DEFAULT_SETTINGS } from '../../lib/propertySettings'
import {
  BOOKING_SOURCES,
  BOOKING_STATUSES,
  findConflictingBooking,
  translateBookingError,
  isOtaSource,
  suggestCommission,
  suggestTouristTax,
} from '../../lib/bookings'
import { Field, Input, Textarea, Select, Button, Alert, Segmented } from '../../components/ui'
import PaymentsSection from './PaymentsSection'
import DeclarationSection, { emptyDeclaration, validateDeclaration } from './DeclarationSection'
import { loadRegistry, loadDeclaration, saveDeclaration } from '../../lib/registry'
import { climateFee, dwellingType } from '../../lib/climateFee'
import GuestShare from './GuestShare'
import { useDialogA11y } from '../../lib/useDialogA11y'

const empty = {
  property_id: '',
  guest_name: '',
  guest_phone: '',
  guest_email: '',
  check_in: '',
  check_out: '',
  num_guests: 1,
  total_price: '',
  commission: '',
  tourist_tax: '',
  source: 'manual',
  status: 'confirmed',
  notes: '',
}

export default function BookingFormModal({ open, onClose, onSaved, properties, initial, defaults }) {
  // Клик встрани и Esc не затварят формата, ако в нея има незаписана промяна — за това е бутонът „Отказ“.
  const dirty = useRef(false)
  const closeIfClean = () => {
    if (!dirty.current) onClose()
  }
  const dlg = useDialogA11y(open, closeIfClean)
  const [values, setValues] = useState(empty)
  const [payments, setPayments] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const paymentDraft = useRef('')
  const errorRef = useRef(null)
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // Гърция: данни за декларацията (само за имот с включена Гърция)
  const [greek, setGreek] = useState(false)
  const [decl, setDecl] = useState(emptyDeclaration)
  const [dwelling, setDwelling] = useState('standard')

  // Докато собственикът не пипне ръчно комисионата/таксата, стойността им
  // следва автоматично цената, имота, датите и броя гости.
  const commissionTouched = useRef(false)
  const touristTaxTouched = useRef(false)

  const isEdit = Boolean(initial?.id)
  const { system: syncNote, moved } = splitSyncNote(initial?.notes)
  // блокирани дати (миграция 023): само имот, дати и бележка
  const [block, setBlock] = useState(false)
  const [blocksOn, setBlocksOn] = useState(false)
  useEffect(() => {
    if (!open) return
    setBlock(isBlock(initial) || Boolean(defaults?.is_block))
    hasBlocks().then(setBlocksOn)
  }, [open, initial?.id, defaults?.is_block])

  useEffect(() => {
    if (!open) return
    setError(null)
    setPayments(null)
    setConfirmDelete(false)
    dirty.current = false
    paymentDraft.current = ''
    // „Докоснато“ само ако резервацията вече има истинска стойност —
    // иначе (0 или липсва, типично за внесени през iCal платформени
    // резервации) оставяме автоматичното предложение да проработи,
    // когато собственикът попълни цена/дати/гости.
    commissionTouched.current = isEdit && Number(initial?.commission) > 0
    touristTaxTouched.current = isEdit && Number(initial?.tourist_tax) > 0
    setValues({
      ...empty,
      property_id: properties[0]?.id ?? '',
      ...defaults,
      // нова резервация от календара: предлагаме една нощувка, за да не остава напускането празно
      ...(!initial && defaults?.check_in && !defaults.check_out ? { check_out: toISODate(addDays(fromISODate(defaults.check_in), 1)) } : {}),
      ...(initial
        ? {
            ...initial,
            total_price: initial.total_price ?? '',
            commission: initial.commission ?? '',
            tourist_tax: initial.tourist_tax ?? '',
            guest_phone: initial.guest_phone ?? '',
            guest_email: initial.guest_email ?? '',
            notes: splitSyncNote(initial.notes).own,
          }
        : {}),
    })
  }, [open, initial?.id, defaults?.check_in, defaults?.property_id])

  // Данните за декларацията на тази резервация (при редакция).
  useEffect(() => {
    if (!open) return
    setDecl(emptyDeclaration)
    if (!initial?.id) return
    let cancelled = false
    loadDeclaration(initial.id).then((d) => {
      if (cancelled || !d) return
      setDecl({
        guest_country: d.guest_country ?? '',
        guest_tax_id: d.guest_tax_id ?? '',
        guest_passport: d.guest_passport ?? '',
        guest_doc_name: d.guest_doc_name ?? '',
        pay_method: d.pay_method ?? '',
        status: d.status,
      })
    })
    return () => {
      cancelled = true
    }
  }, [open, initial?.id])

  // Има ли избраният имот включена Гърция (миграция 017) — тогава се показва секцията за декларация.
  useEffect(() => {
    if (!open || !values.property_id) return setGreek(false)
    let cancelled = false
    loadRegistry(values.property_id).then((r) => {
      if (!cancelled) setGreek(r?.country === 'GR')
    })
    return () => {
      cancelled = true
    }
  }, [open, values.property_id])

  useEffect(() => {
    if (!open || !greek || !values.property_id) return
    let cancelled = false
    supabase
      .from('properties')
      .select('property_type, area_m2')
      .eq('id', values.property_id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setDwelling(dwellingType(data))
      })
    return () => {
      cancelled = true
    }
  }, [open, greek, values.property_id])

  // Настройките на избрания имот (комисиона/такса) — за предложените стойности.
  useEffect(() => {
    if (!open || !values.property_id) return
    let cancelled = false
    fetchPropertySettings(values.property_id).then((s) => {
      if (!cancelled) setSettings(s)
    })
    return () => {
      cancelled = true
    }
  }, [open, values.property_id])

  const nights =
    values.check_in && values.check_out && values.check_out > values.check_in
      ? nightsBetween(values.check_in, values.check_out)
      : 0

  // Авто-предложена комисиона при промяна на цена/източник/имот.
  useEffect(() => {
    if (!open || commissionTouched.current || !isOtaSource(values.source)) return
    const suggested = suggestCommission(values.total_price, settings.ota_commission_pct)
    setValues((v) => (v.commission === suggested ? v : { ...v, commission: suggested }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, values.total_price, values.source, settings.ota_commission_pct])

  // В Гърция таксата „Климатична устойчивост“ е на жилище за нощ (по сезон), не на човек.
  const climate = greek ? climateFee({ checkIn: values.check_in, checkOut: values.check_out, dwelling }) : null

  // Авто-предложен туристически данък (или таксата за Гърция) при промяна на имот/дати/гости.
  useEffect(() => {
    if (!open || touristTaxTouched.current) return
    const suggested = greek ? climate.total : suggestTouristTax(values.num_guests, nights, settings.tourist_tax)
    setValues((v) => (v.tourist_tax === suggested ? v : { ...v, tourist_tax: suggested }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, values.num_guests, nights, settings.tourist_tax, greek, climate?.total])

  const taxNow = greek ? climate.total : suggestTouristTax(values.num_guests, nights, settings.tourist_tax)
  const commissionNow = suggestCommission(values.total_price, settings.ota_commission_pct)
  const differs = (value, now) => nights > 0 && Number(now) > 0 && Math.abs(Number(value || 0) - Number(now)) > 0.004
  const taxStale = touristTaxTouched.current && differs(values.tourist_tax, taxNow)
  const commissionStale = isOtaSource(values.source) && commissionTouched.current && differs(values.commission, commissionNow)
  const priceStale =
    isEdit && Number(initial.total_price) > 0 && Number(values.total_price) === Number(initial.total_price) && (values.check_in !== initial.check_in || values.check_out !== initial.check_out)
  const applyRate = (key, amount, touched) => {
    dirty.current = true
    touched.current = false
    setValues((v) => ({ ...v, [key]: amount }))
  }
  const rateNote = (key, amount, touched) => (
    <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-warning-ink" data-testid={`rate-${key}`}>
      <span>{`По ставката сега: ${Number(amount).toFixed(2)} €`}</span>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyRate(key, amount, touched)}>
        Приложи
      </button>
    </p>
  )

  // грешката е най-горе във формата — довеждаме я на екрана, иначе изглежда, че бутонът не прави нищо
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center' })
  }, [error])

  if (!open) return null

  const set = (key) => (e) => {
    dirty.current = true
    setValues((v) => ({ ...v, [key]: e.target.value }))
  }
  const setCommission = (e) => {
    dirty.current = true
    commissionTouched.current = true
    setValues((v) => ({ ...v, commission: e.target.value }))
  }
  const setTouristTax = (e) => {
    dirty.current = true
    touristTaxTouched.current = true
    setValues((v) => ({ ...v, tourist_tax: e.target.value }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)

    if (!values.property_id) return setError('Изберете имот.')
    if (!block && !values.guest_name.trim()) return setError('Името на госта е задължително.')
    if (!values.check_in || !values.check_out) return setError('Попълнете двете дати.')
    if (values.check_out <= values.check_in) {
      return setError('Датата на напускане трябва да е след датата на настаняване.')
    }

    const property = properties.find((p) => p.id === values.property_id)
    if (!block && property && Number(values.num_guests) > property.max_guests) {
      return setError(
        `Имотът побира максимум ${property.max_guests} гости, а сте въвели ${values.num_guests}.`
      )
    }

    if (!block && (!Number.isInteger(Number(values.num_guests)) || Number(values.num_guests) < 1)) {
      return setError('Въведете брой гости (поне 1).')
    }

    if (paymentDraft.current !== '') {
      return setError('Има написана сума за плащане, която не е добавена. Натиснете „Добави плащане“ или изчистете полето.')
    }

    if (greek && !block) {
      const declError = validateDeclaration(decl)
      if (declError) return setError(declError)
    }

    setSaving(true)
    try {
      // Първа защита: проверка за застъпване преди запис.
      if (values.status !== 'cancelled') {
        const conflict = await findConflictingBooking({
          propertyId: values.property_id,
          checkIn: values.check_in,
          checkOut: values.check_out,
          excludeId: initial?.id,
        })
        if (conflict) {
          setSaving(false)
          return setError(
            (conflict.guest_name === BLOCK_NAME ? 'Периодът се застъпва с блокирани дати ' : `Периодът се застъпва с резервация на ${conflict.guest_name} `) +
              `(${formatDateBG(conflict.check_in)} – ${formatDateBG(conflict.check_out)}).`
          )
        }
      }

      const payload = {
        property_id: values.property_id,
        guest_name: values.guest_name.trim(),
        guest_phone: values.guest_phone.trim() || null,
        guest_email: values.guest_email.trim() || null,
        check_in: values.check_in,
        check_out: values.check_out,
        num_guests: Number(values.num_guests),
        total_price: values.total_price === '' ? null : Number(values.total_price),
        // Комисиона само за резервации от платформа — директна/ръчна винаги е 0,
        // независимо от стара стойност, ако източникът бъде сменен.
        commission: isOtaSource(values.source) ? Number(values.commission) || 0 : 0,
        tourist_tax: Number(values.tourist_tax) || 0,
        source: values.source,
        status: values.status,
        notes: joinSyncNote(syncNote, values.notes, isEdit && values.status !== initial.status) || null,
      }

      if (block) {
        Object.assign(payload, { is_block: true, guest_name: BLOCK_NAME, guest_phone: null, guest_email: null, num_guests: 1, total_price: null, commission: 0, tourist_tax: 0, source: 'manual', status: 'confirmed' })
      }

      // Втора защита: ако базата отхвърли записа (състезателна заявка),
      // грешката се превежда в разбираемо съобщение.
      const { data: saved, error } = isEdit
        ? await supabase.from('bookings').update(payload).eq('id', initial.id).select('id').single()
        : await supabase.from('bookings').insert(payload).select('id').single()

      if (error) throw error

      // Гърция: данните за декларацията се пишат след резервацията (имат нейния номер).
      // Ако този запис пропадне, резервацията вече е записана — екранът „Декларации“ ще покаже, че липсват данни.
      if (greek && !block && saved?.id) await saveDeclaration(saved.id, decl).catch((err) => console.error('Declaration:', err))

      onSaved()
      onClose()
    } catch (err) {
      setError(translateBookingError(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    const { error } = await supabase.from('bookings').delete().eq('id', initial.id)
    setDeleting(false)
    if (error) return setError(translateBookingError(error))
    onSaved()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8">
      <div className="fixed inset-0 bg-ink/40" onClick={closeIfClean} />

      <div ref={dlg.ref} {...dlg.props} className="outline-none relative w-full max-w-2xl rounded-2xl border border-line bg-card shadow-xl">
        <header className="border-b border-line px-6 py-4">
          <h2 id={dlg.titleId} className="text-lg font-bold">
            {block ? (isEdit ? 'Редакция на блокирани дати' : 'Блокиране на дати') : isEdit ? 'Редакция на резервация' : 'Нова резервация'}
          </h2>
        </header>

        <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
          {error && (
            <div ref={errorRef}>
              <Alert>{error}</Alert>
            </div>
          )}

          {blocksOn && !isEdit && (
            <Segmented
              label="Какво добавяте"
              value={block ? 'block' : 'booking'}
              onChange={(v) => setBlock(v === 'block')}
              options={[
                { value: 'booking', label: 'Резервация' },
                { value: 'block', label: 'Блокирани дати' },
              ]}
            />
          )}
          {block && <p className="text-sm text-ink-soft">Дните стават заети: гостите не могат да ги поискат и Airbnb и Booking.com ги получават като заети. Не се броят за приход.</p>}
          {moved && (
            <Alert kind="warning" title="Датите са сменени от външния календар">
              {`Преди: ${formatDateBG(moved.from)} – ${formatDateBG(moved.to)}. Проверете цената, плащанията и почистването и запазете.`}
            </Alert>
          )}

          <Field label="Имот" required>
            <Select value={values.property_id} onChange={set('property_id')}>
              <option value="">— Изберете имот —</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id} translate="no">
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>

          {!block && (
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Име на госта" required>
              <Input value={values.guest_name} onChange={set('guest_name')} placeholder="Иван Петров" />
            </Field>
            <Field label="Телефон">
              <Input value={values.guest_phone} onChange={set('guest_phone')} placeholder="+359 88 123 4567" />
            </Field>
            <Field label="Имейл">
              <Input type="email" value={values.guest_email} onChange={set('guest_email')} placeholder="gost@primer.bg" />
            </Field>
            <Field label="Брой гости">
              <Input type="number" min={1} value={values.num_guests} onChange={set('num_guests')} />
            </Field>
          </div>
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={block ? 'От' : 'Настаняване'} required>
              <Input type="date" value={values.check_in} onChange={set('check_in')} />
            </Field>
            <Field
              label={block ? 'До (свободен от този ден)' : 'Напускане'}
              required
              hint={nights > 0 ? `${nights} ${nights === 1 ? 'нощувка' : 'нощувки'}` : undefined}
            >
              <Input type="date" value={values.check_out} onChange={set('check_out')} min={values.check_in} />
            </Field>
          </div>

          {!block && (
          <>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Обща цена (€)" hint={priceStale ? 'Датите са сменени, а цената е същата — проверете я.' : undefined}>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={values.total_price}
                onChange={set('total_price')}
                placeholder="0.00"
              />
            </Field>
            <Field label="Източник">
              <Select value={values.source} onChange={set('source')}>
                {BOOKING_SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Статус">
              <Select value={values.status} onChange={set('status')}>
                {BOOKING_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className={`grid gap-5 ${isOtaSource(values.source) ? 'sm:grid-cols-2' : ''}`}>
            {isOtaSource(values.source) && (
              <div>
                <Field
                  label="Комисиона на платформата (€)"
                  hint={commissionStale ? undefined : `Предложена от ${settings.ota_commission_pct}% за този имот — може да редактирате.`}
                >
                  <Input type="number" min={0} step="0.01" value={values.commission} onChange={setCommission} />
                </Field>
                {commissionStale && rateNote('commission', commissionNow, commissionTouched)}
              </div>
            )}
            <div>
            <Field
              label={greek ? 'Такса „Климатична устойчивост“ (€)' : 'Туристически данък (€)'}
              hint={
                taxStale
                  ? undefined
                  : greek
                  ? climate.nights > 0
                    ? `Предложена: ${climate.peakNights}×${climate.peakRate} € сезон + ${climate.offNights}×${climate.offRate} € извън сезон, на жилище, не на човек. Може да редактирате.`
                    : 'Въведете датите за автоматично предложение.'
                  : settings.tourist_tax > 0
                    ? `Предложен от ${settings.tourist_tax} €/гост/нощувка — може да редактирате.`
                    : 'Задайте ставка в настройките на имота за автоматично предложение.'
              }
            >
              <Input type="number" min={0} step="0.01" value={values.tourist_tax} onChange={setTouristTax} />
            </Field>
            {taxStale && rateNote('tourist_tax', taxNow, touristTaxTouched)}
            </div>
          </div>

          </>
          )}

          <Field label="Бележки" hint={syncNote ? 'Резервацията е внесена от външен календар. Тук са само вашите бележки.' : undefined}>
            <Textarea rows={3} value={values.notes} onChange={set('notes')} placeholder="Късно настаняване, домашен любимец…" />
          </Field>

          {greek && !block && (
            <DeclarationSection
              booking={values}
              decl={decl}
              onChange={(next) => {
                dirty.current = true
                setDecl(next)
              }}
            />
          )}

          {isEdit && !block && (
            <PaymentsSection
              bookingId={initial.id}
              onChange={setPayments}
              onDraft={(v) => {
                paymentDraft.current = v
                if (v !== '') dirty.current = true
              }}
            />
          )}
          {isEdit && !block && initial.status !== 'cancelled' && <GuestShare booking={initial} payments={payments} />}

          {confirmDelete && (
            <div role="alertdialog" aria-label="Изтриване на резервация" className="rounded-xl border border-danger bg-danger-soft p-4 text-sm text-ink">
              {block ? (
                <p className="font-medium">
                  Отблокиране на дните ({formatDateBG(initial.check_in)} – {formatDateBG(initial.check_out)})?
                </p>
              ) : (
                <p className="font-medium">
                  Изтриване на резервацията на <span translate="no">{initial.guest_name}</span> (
                  {formatDateBG(initial.check_in)} – {formatDateBG(initial.check_out)})?
                </p>
              )}
              <p className={block ? 'hidden' : 'mt-1'}>
                {payments?.length
                  ? `Заедно с нея се изтриват и плащанията по нея: ${payments.length}. Това не може да се върне.`
                  : 'Това не може да се върне.'}{' '}
                Ако искате да остане в историята, изберете статус „Отказана“.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="danger" onClick={handleDelete} loading={deleting}>
                  Изтрий завинаги
                </Button>
                <Button type="button" variant="secondary" onClick={() => setConfirmDelete(false)}>
                  Не изтривай
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            <div>
              {isEdit && !confirmDelete && (
                <Button type="button" variant="danger" onClick={() => setConfirmDelete(true)}>
                  Изтрий
                </Button>
              )}
            </div>
            <div className="flex gap-3">
              <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
                Отказ
              </Button>
              <Button type="submit" loading={saving}>
                {isEdit ? 'Запази' : block ? 'Блокирай дните' : 'Създай резервация'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

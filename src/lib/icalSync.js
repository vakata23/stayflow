/**
 * Внос на резервации от външен календар (Airbnb, Booking.com…): добавя новите, обновява преместените и отменя
 * изчезналите. Ползва се и от бутона „Синхронизирай сега“, и от планираната функция на сървъра.
 * Тества се в scripts/test-ical-sync.mjs.
 */
import { detectSource } from './ical.js'

export const SYNC_NOTE = 'Импортирана от '
export const CANCELLED_MARK = '[отменена при синхронизация]'

/**
 * existing: резервациите на имота с external_uid. today: 'YYYY-MM-DD'.
 * Отменя само бъдещи резервации, дошли от СЪЩИЯ адрес. Празен календар не отменя нищо (по-вероятно е повреда).
 */
export function planIcalSync({ events, existing, url, today }) {
  const byUid = new Map(existing.map((b) => [b.external_uid, b]))
  const inFeed = new Set(events.map((e) => e.uid))
  const fromThisFeed = (b) => String(b.notes ?? '').includes(SYNC_NOTE + url)
  const upcoming = existing.filter((b) => fromThisFeed(b) && b.status !== 'cancelled' && b.check_in > today)
  const gone = events.length ? upcoming.filter((b) => !inFeed.has(b.external_uid)) : []

  const add = []
  const update = []
  let unchanged = 0
  for (const ev of events) {
    const b = byUid.get(ev.uid)
    if (!b) {
      // някои платформи сменят идентификатора: същите дати → същата резервация, помним новия идентификатор
      const i = gone.findIndex((g) => g.check_in === ev.start && g.check_out === ev.end)
      if (i >= 0) {
        update.push({ id: gone[i].id, kind: 'uid', start: ev.start, end: ev.end, patch: { external_uid: ev.uid } })
        gone.splice(i, 1)
      } else add.push(ev)
      continue
    }
    if (b.status === 'cancelled') {
      // връщаме само отменена от синхронизацията; отменена от собственика остава отменена
      if (String(b.notes ?? '').includes(CANCELLED_MARK) && ev.end > today) {
        const notes = String(b.notes).replace(CANCELLED_MARK, '').trim()
        update.push({ id: b.id, kind: 'restore', start: ev.start, end: ev.end, patch: { status: 'confirmed', check_in: ev.start, check_out: ev.end, notes } })
      } else unchanged++
      continue
    }
    const moved = b.check_in !== ev.start || b.check_out !== ev.end
    if (moved && b.check_out >= today && ev.end >= today) {
      update.push({ id: b.id, kind: 'dates', start: ev.start, end: ev.end, patch: { check_in: ev.start, check_out: ev.end } })
    } else unchanged++
  }
  const cancel = gone.map((b) => ({ id: b.id, patch: { status: 'cancelled', notes: `${b.notes ?? ''} ${CANCELLED_MARK}`.trim() } }))
  return { add, update, cancel, unchanged, emptyFeed: events.length === 0 && upcoming.length > 0 }
}

const isClash = (error) => error?.code === '23P01' || error?.code === '23505'

/**
 * db = { list() → { data, error }, update(id, patch) → { error }, insert(row) → { error } } за един имот.
 * Първо отменя (освобождава дати), после мести, накрая добавя. Сблъсък с друга резервация се отчита, не се записва.
 */
export async function runIcalSync(db, { propertyId, url, events, today }) {
  const { data: existing, error } = await db.list()
  if (error) throw error
  const plan = planIcalSync({ events, existing: existing ?? [], url, today })
  const result = { added: 0, updated: 0, cancelled: 0, unchanged: plan.unchanged, conflicts: [], emptyFeed: plan.emptyFeed }

  for (const c of plan.cancel) {
    const { error: e } = await db.update(c.id, c.patch)
    if (e) throw e
    result.cancelled++
  }
  for (const u of plan.update) {
    const { error: e } = await db.update(u.id, u.patch)
    if (isClash(e)) result.conflicts.push({ start: u.start, end: u.end })
    else if (e) throw e
    else if (u.kind === 'uid') result.unchanged++
    else result.updated++
  }
  const source = detectSource(url)
  for (const ev of plan.add) {
    const { error: e } = await db.insert({
      property_id: propertyId,
      guest_name: ev.summary || 'Външна резервация',
      check_in: ev.start,
      check_out: ev.end,
      num_guests: 1,
      source,
      status: 'confirmed',
      external_uid: ev.uid,
      notes: SYNC_NOTE + url,
    })
    if (isClash(e)) {
      // вече минал престой, който се застъпва, не е риск — показваме само предстоящите сблъсъци
      if (ev.end > today) result.conflicts.push({ start: ev.start, end: ev.end })
    } else if (e) throw e
    else result.added++
  }
  return result
}

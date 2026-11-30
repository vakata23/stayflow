/**
 * Внос на резервации от външен календар (Airbnb, Booking.com…): добавя новите, обновява преместените и отменя
 * изчезналите. Ползва се и от бутона „Синхронизирай сега“, и от планираната функция на сървъра.
 * Тества се в scripts/test-ical-sync.mjs.
 */
import { detectSource } from './ical.js'
import { MOVED_MARK, MOVED_RE, markMoved } from './syncMarks.js'

export const SYNC_NOTE = 'Импортирана от '

/** Кратък резултат за дневника на календара: „+2 ~1 -0“, „!1“ — застъпвания, „empty“ — празен календар. */
export const syncSummary = (r) => `+${r.added} ~${r.updated} -${r.cancelled}${r.conflicts.length ? ` !${r.conflicts.length}` : ''}${r.emptyFeed ? ' empty' : ''}`
export const CANCELLED_MARK = '[отменена при синхронизация]'
export { MOVED_MARK, markMoved }

/**
 * Бележките на внесена резервация: system — по което синхронизацията я познава, own — написаното от собственика.
 * Формата показва само own и връща system при запис, за да не се изтрие по невнимание.
 */
export function splitSyncNote(notes) {
  let own = String(notes ?? '')
  const system = []
  const was = own.match(MOVED_RE)
  if (was) own = own.replace(was[0], '')
  const from = own.match(/Импортирана от \S+/)
  if (from) {
    system.push(from[0])
    own = own.replace(from[0], '')
    if (own.includes(CANCELLED_MARK)) {
      system.push(CANCELLED_MARK)
      own = own.replace(CANCELLED_MARK, '')
    }
  }
  // отметката за преместване не се връща в system: щом собственикът запише резервацията, тя е прегледана
  return { system: system.join(' '), own: own.trim(), ...(was ? { moved: { from: was[1], to: was[2] } } : {}) }
}
export const joinSyncNote = (system, own, statusChanged = false) =>
  [statusChanged ? String(system ?? '').replace(CANCELLED_MARK, '').trim() : system, String(own ?? '').trim()].filter(Boolean).join('\n')

/**
 * existing: резервациите на имота с external_uid. today: 'YYYY-MM-DD'.
 * Отменя само бъдещи резервации, дошли от СЪЩИЯ адрес. Празен календар не отменя нищо (по-вероятно е повреда).
 */
export function planIcalSync({ events, existing, url, today, otherUrls = [] }) {
  // резервация, дошла от ДРУГ активен календар на имота, не се мести от този (иначе два календара биха се надприказвали)
  const hasUrl = (b, u) => String(b.notes ?? '').split(/\s+/).includes(u)
  const ownedElsewhere = (b) => otherUrls.some((u) => hasUrl(b, u))
  const byUid = new Map(existing.map((b) => [b.external_uid, b]))
  // отмененото в календара (STATUS:CANCELLED) се брои за изчезнало
  const live = events.filter((e) => !e.cancelled)
  const inFeed = new Set(live.map((e) => e.uid))
  const fromThisFeed = (b) => String(b.notes ?? '').includes(SYNC_NOTE + url) && hasUrl(b, url)
  const upcoming = existing.filter((b) => fromThisFeed(b) && b.status !== 'cancelled' && b.check_in > today)
  const gone = events.length ? upcoming.filter((b) => !inFeed.has(b.external_uid)) : []

  const add = []
  const update = []
  let unchanged = 0
  for (const ev of live) {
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
    if (ownedElsewhere(b)) {
      unchanged++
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
      update.push({
        id: b.id,
        kind: 'dates',
        start: ev.start,
        end: ev.end,
        was: { from: b.check_in, to: b.check_out },
        patch: { check_in: ev.start, check_out: ev.end, notes: markMoved(b.notes, b.check_in, b.check_out) },
      })
    } else unchanged++
  }
  const cancel = gone.map((b) => ({ id: b.id, patch: { status: 'cancelled', notes: `${b.notes ?? ''} ${CANCELLED_MARK}`.trim() } }))
  return { add, update, cancel, unchanged, emptyFeed: events.length === 0 && upcoming.length > 0 }
}

const isClash = (error) => error?.code === '23P01' || error?.code === '23505'

// платформите връщат нашия износ като „заето“: същите дати като резервация, въведена тук, не са двойна резервация
const BLOCK_RE = /not available|unavailable|closed|blocked/i

/**
 * db = { list() → { data, error }, update(id, patch) → { error }, insert(row) → { error } } за един имот.
 * moveCleaning(id, oldCheckOut, newCheckOut) — незавършеното почистване за деня на напускане се мести с него.
 * По избор: elsewhere(uids) → { data: [{ external_uid, notes }] } — резервации с тези идентификатори в ДРУГ имот
 * (преместени от собственика); ownSameDates(start, end) → true, ако тук има въведена на ръка резервация със същите дати.
 * Първо отменя (освобождава дати), после мести, накрая добавя. Сблъсък с друга резервация се отчита, не се записва.
 */
export async function runIcalSync(db, { propertyId, url, events, today, otherUrls = [] }) {
  const { data: existing, error } = await db.list()
  if (error) throw error
  const plan = planIcalSync({ events, existing: existing ?? [], url, today, otherUrls })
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
    else {
      result.updated++
      if (u.was && u.was.to !== u.end) await db.moveCleaning?.(u.id, u.was.to, u.end)
    }
  }
  const source = detectSource(url)
  // резервация от този календар, преместена в друг имот, не се създава втори път
  const moved = new Set()
  if (plan.add.length && db.elsewhere) {
    const { data } = await db.elsewhere(plan.add.map((e) => e.uid))
    for (const b of data ?? []) if (String(b.notes ?? '').split(/\s+/).includes(url)) moved.add(b.external_uid)
  }
  for (const ev of plan.add) {
    if (moved.has(ev.uid)) {
      result.unchanged++
      continue
    }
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
      if (ev.end > today) {
        if (BLOCK_RE.test(ev.summary ?? '') && (await db.ownSameDates?.(ev.start, ev.end))) result.unchanged++
        else result.conflicts.push({ start: ev.start, end: ev.end })
      }
    } else if (e) throw e
    else result.added++
  }
  return result
}

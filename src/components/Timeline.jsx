import { Link } from 'react-router-dom'
import { fromISODate, WEEKDAYS_BG } from '../lib/dates'
import { bookingSpan } from '../lib/hotelLogic'
import { SOURCE_STYLES } from '../lib/bookings'
import { Card } from './ui'

export const dayLabel = (iso) => {
  const d = fromISODate(iso)
  return { weekday: WEEKDAYS_BG[(d.getDay() + 6) % 7], num: d.getDate(), month: d.getMonth() }
}

/**
 * „Шахматна таблица“: имотите (или стаите) по редове, дните по колони. Резервацията е лента през дните; денят на
 * напускане е свободен за нов гост. Клик на празна клетка → onNew(имот, ден), на лента → onEdit(резервация).
 * groups: [{ type, rooms, count? }] — count е готовият надпис след заглавието на групата.
 */
export default function Timeline({ label, rowTitle, freeTitle, groups, days, today, bookings, free, onNew, onEdit }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] table-fixed border-collapse text-xs" aria-label={label}>
          <thead>
            <tr className="bg-sunken/60">
              <th scope="col" className="sticky left-0 z-10 w-36 min-w-36 sm:w-44 sm:min-w-44 border-b border-r border-line bg-sunken px-3 py-2 text-left text-xs font-semibold text-ink-soft">
                {rowTitle}
              </th>
              {days.map((iso) => {
                const l = dayLabel(iso)
                return (
                  <th key={iso} scope="col" className={`border-b border-r border-line px-1 py-1.5 text-center font-medium ${iso === today ? 'bg-accent-soft text-accent-ink' : 'text-ink-soft'}`}>
                    <span className="block text-[10px] uppercase">{l.weekday}</span>
                    <span className="block text-sm font-bold">{l.num}</span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <GroupRows key={g.key ?? g.type} group={g} days={days} today={today} bookings={bookings} onNew={onNew} onEdit={onEdit} />
            ))}
            <tr className="bg-sunken/60">
              <th scope="row" className="sticky left-0 z-10 border-r border-t border-line bg-sunken px-3 py-2 text-left text-xs font-semibold text-ink-soft">
                {freeTitle}
              </th>
              {free.map((n, i) => (
                <td key={days[i]} className={`border-r border-t border-line px-1 py-2 text-center font-semibold ${n === 0 ? 'text-danger-ink' : 'text-ink'}`}>
                  {n}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Заглавен ред за вида стаи и по един ред на стая. */
function GroupRows({ group, days, today, bookings, onNew, onEdit }) {
  return (
    <>
      <tr>
        <th scope="rowgroup" colSpan={days.length + 1} className="border-b border-t border-line bg-sunken/40 px-3 py-1.5 text-left text-xs font-semibold text-ink">
          <span translate={group.translate ? undefined : 'no'}>{group.type}</span>
          {group.count && <span className="ml-2 font-normal text-ink-muted">{group.count}</span>}
        </th>
      </tr>
      {group.rooms.map((room) => (
        <RoomRow key={room.id} room={room} days={days} today={today} bookings={bookings.filter((b) => b.property_id === room.id)} onNew={onNew} onEdit={onEdit} />
      ))}
    </>
  )
}

function RoomRow({ room, days, today, bookings, onNew, onEdit }) {
  const spans = {}
  for (const b of bookings) {
    const s = bookingSpan(b, days)
    if (s) spans[s.start] = { b, ...s }
  }
  const cells = []
  for (let i = 0; i < days.length; ) {
    const sp = spans[i]
    if (sp) {
      const style = SOURCE_STYLES[sp.b.source] ?? SOURCE_STYLES.manual
      cells.push(
        <td key={days[i]} colSpan={sp.length} className="border-b border-r border-line p-0.5">
          <button
            type="button"
            onClick={() => onEdit(sp.b)}
            title={`${sp.b.guest_name} · ${sp.b.check_in} → ${sp.b.check_out}`}
            className={`block h-7 w-full truncate px-1.5 text-left text-[11px] font-medium ${sp.cutLeft ? 'rounded-l-none' : 'rounded-l-md'} ${sp.cutRight ? 'rounded-r-none' : 'rounded-r-md'} ${
              sp.b.status === 'pending' ? `bg-card text-ink ring-2 ring-inset ${style.ring}` : `text-white ${style.bar}`
            }`}
          >
            <span translate="no">{sp.b.guest_name}</span>
          </button>
        </td>
      )
      i += sp.length
    } else {
      const iso = days[i]
      cells.push(
        <td
          key={iso}
          onClick={() => onNew(room.id, iso)}
          className={`h-8 cursor-pointer border-b border-r border-line hover:bg-accent-soft/50 ${iso === today ? 'bg-accent-soft/30' : ''}`}
          aria-label={`${room.name}, ${iso}, свободно`}
        />
      )
      i += 1
    }
  }
  return (
    <tr>
      <th scope="row" className="sticky left-0 z-10 w-36 min-w-36 sm:w-44 sm:min-w-44 truncate border-b border-r border-line bg-card px-3 py-1 text-left text-xs font-medium text-ink">
        <Link to={`/properties/${room.id}`} className="hover:text-accent-ink">
          <span translate="no">{room.name}</span>
        </Link>
      </th>
      {cells}
    </tr>
  )
}

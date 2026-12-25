import useWide from './useWide'
import { useAppLang } from '../../i18n/appLang'

// Примерни престои: [начален ден, нощувки, източник], по ред за трите примерни имота
const ROWS = [
  { name: 'Къща край морето', photo: '/demo/terrace-4-480.webp', stays: [[0, 3, 'airbnb'], [4, 4, 'direct'], [9, 5, 'booking']] },
  { name: 'Апартамент в центъра', photo: '/demo/sofia-living-480.webp', stays: [[1, 4, 'booking'], [5, 4, 'airbnb'], [10, 4, 'direct']] },
  { name: 'Лофт с тухлена стена', photo: '/demo/plovdiv-loft-bed-480.webp', stays: [[0, 2, 'direct'], [3, 5, 'airbnb'], [8, 4, 'booking']] },
]
const LABELS = { airbnb: 'Airbnb', booking: 'Booking', direct: 'Директна' }

/** Таблото в героя: три имота, следващите дни и лентите на резервациите по източник (измислени данни, истински дати). */
export default function BookingBoard() {
  const days = useWide('(min-width: 760px)') ? 14 : 7
  const { locale } = useAppLang()
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const start = new Date()
  const dates = Array.from({ length: days }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))

  return (
    <figure className="lp-board" style={{ '--days': days }}>
      <div aria-hidden="true">
        <div className="lp-board__row lp-board__head">
          <span />
          <div className="lp-board__days">
            {dates.map((d, i) => (
              <span key={d.getTime()} className={i === 0 ? 'is-today' : undefined}>
                <small>{weekday.format(d)}</small>
                {d.getDate()}
              </span>
            ))}
          </div>
        </div>
        {ROWS.map((r, ri) => (
          <div className="lp-board__row" key={r.name}>
            <div className="lp-board__home">
              <img src={r.photo} alt="" width="480" height="480" decoding="async" />
              <b>{r.name}</b>
            </div>
            <div className="lp-board__stays">
              {r.stays
                .filter(([from]) => from < days)
                .map(([from, nights, src], i) => (
                  <span
                    key={from}
                    className={`lp-stay lp-stay--${src}`}
                    style={{ gridColumn: `${from + 1} / span ${Math.min(nights, days - from)}`, '--i': ri + i * 2 }}
                  >
                    {LABELS[src]}
                  </span>
                ))}
            </div>
          </div>
        ))}
      </div>
      <figcaption>Три примерни имота: Airbnb, Booking и директните резервации в един календар.</figcaption>
    </figure>
  )
}

import { Fragment } from 'react'
import { WEEKDAYS_BG, bookingCoversDay } from '../lib/dates'
import { weekBars, hiddenOn } from '../lib/monthLayout'
import { SOURCE_STYLES } from '../lib/bookings'
import { isBlock } from '../lib/blocks'
import { PAYMENT_MARKS } from '../lib/paymentState'

const BLOCK_STYLE = 'border border-dashed border-ink-muted bg-sunken text-ink'

/** Как изглежда една лента — същото в месеца и в „По имоти“. */
export const barStyle = (b) => {
  if (isBlock(b)) return BLOCK_STYLE
  const style = SOURCE_STYLES[b.source] ?? SOURCE_STYLES.manual
  return b.status === 'pending' ? `bg-card text-ink ring-2 ring-inset ${style.ring}` : `text-white ${style.bar}`
}

/** Знакът за плащане пред името. */
export function PayMark({ state }) {
  const mark = PAYMENT_MARKS[state]
  if (!mark) return null
  return (
    <>
      <span aria-hidden="true" className="mr-1 inline-grid h-3.5 min-w-3.5 place-items-center rounded-full bg-card px-0.5 align-[-1px] text-[9px] font-bold leading-none text-ink" data-pay={state}>
        {mark.sign}
      </span>
      <span className="sr-only">{mark.label}</span>
    </>
  )
}

/** Надписът за четене от екран и при посочване: имена, имот и плащане. */
export const barTitle = (b, property, pay) => [isBlock(b) ? null : b.guest_name, property, PAYMENT_MARKS[pay]?.label].filter(Boolean).join(' — ') || property

/**
 * Месечният изглед. Редовете са седмици: клетките са дните, а лентите лежат върху тях — една лента на резервация,
 * от следобеда на настаняването до сутринта на напускането. На тесен екран лентите са тънки черти без текст и
 * докосването отваря деня.
 */
export default function MonthGrid({ days, bookings, today, shownLanes, propertyName, showProperty, priceFor, payState, selection, selecting, onDay, onList, onOpen }) {
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7))

  return (
    <>
      <div className="grid grid-cols-7 border-b border-line bg-sunken/60">
        {WEEKDAYS_BG.map((d) => (
          <div key={d} className="px-2 py-2.5 text-center text-xs font-semibold uppercase tracking-wide text-ink-soft">
            {d}
          </div>
        ))}
      </div>

      {weeks.map((week) => {
        const isos = week.map((d) => d.iso)
        const { bars, lanes } = weekBars(isos, bookings, (b) => propertyName(b.property_id))
        const visible = Math.min(lanes, shownLanes)
        const withMin = isos.some((iso) => priceFor(iso)?.min > 1)
        return (
          <div key={isos[0]} className="relative grid grid-cols-7 [--lane:0.625rem] sm:[--lane:1.5rem]" data-testid="week">
            {week.map(({ iso, date, inMonth }) => {
              const covering = bookings.filter((b) => bookingCoversDay(b, iso))
              const outCount = bookings.filter((b) => b.check_out === iso && !isBlock(b)).length
              const more = hiddenOn(bars, iso, shownLanes)
              const price = inMonth ? priceFor(iso) : null
              const selected = selection && iso >= selection.from && iso <= selection.to
              return (
                <div
                  key={iso}
                  data-day={iso}
                  data-selected={selected || undefined}
                  className={`flex min-h-24 cursor-pointer flex-col border-b border-r border-line p-1.5 transition-colors [&:nth-child(7)]:border-r-0 hover:bg-accent-soft/50 ${
                    selected ? 'bg-accent-soft ring-2 ring-inset ring-accent' : inMonth ? 'bg-card' : 'bg-sunken/50'
                  }`}
                  onClick={() => onDay(iso, covering)}
                >
                  <div className="flex h-6 items-center justify-between gap-1">
                    {price && !price.base ? (
                      <span className="rounded bg-accent-soft px-1 text-[10px] font-semibold text-accent-ink">{Number(price.price).toFixed(0)} €</span>
                    ) : price ? (
                      // основната цена: по-бледо, за да личат сезоните и правилата
                      <span className="px-1 text-[10px] text-ink-muted" data-price="base">{Number(price.price).toFixed(0)} €</span>
                    ) : (
                      <span />
                    )}
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                        iso === today ? 'bg-accent font-bold text-white' : inMonth ? 'text-ink-soft' : 'text-ink-muted'
                      }`}
                    >
                      {date.getDate()}
                    </span>
                  </div>
                  {withMin && <span className="hidden h-3.5 text-[10px] leading-3.5 text-ink-muted sm:block">{price?.min > 1 ? `мин. ${price.min}` : ''}</span>}

                  {/* мястото на лентите */}
                  <div className="shrink-0" style={{ height: `calc(var(--lane) * ${visible} + 0.25rem)` }} />

                  <div className="mt-auto space-y-0.5">
                    {outCount > 0 && inMonth && (
                      <button
                        type="button"
                        aria-label={`Напускат: ${outCount}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onList(iso)
                        }}
                        className="block w-full truncate rounded px-1.5 py-1.5 text-left text-[11px] sm:py-0.5 font-semibold text-ink-soft hover:bg-sunken"
                      >
                        <span className="hidden sm:inline">{`Напускат: ${outCount}`}</span>
                        <span className="sm:hidden" aria-hidden="true">↗ {outCount}</span>
                      </button>
                    )}
                    {more > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onList(iso)
                        }}
                        className="block w-full rounded px-1.5 py-1.5 text-left text-[11px] sm:py-0.5 font-semibold text-accent-ink underline"
                      >
                        +{more} още
                      </button>
                    )}
                  </div>
                </div>
              )
            })}

            {/* лентите: под реда с числото (и минимума), върху клетките */}
            <div className={`pointer-events-none absolute inset-x-0 ${withMin ? 'top-8 sm:top-[2.9rem]' : 'top-8'}`}>
              {bars
                .filter((x) => x.lane < shownLanes)
                .map(({ booking: b, from, to, lane, cutLeft, cutRight }) => {
                  const pay = payState(b)
                  const place = { left: `calc(${(from / 14) * 100}% + 1px)`, width: `calc(${((to - from + 1) / 14) * 100}% - 2px)`, top: `calc(var(--lane) * ${lane})` }
                  const corners = `${cutLeft ? '' : 'rounded-l-md'} ${cutRight ? '' : 'rounded-r-md'}`
                  return (
                    <Fragment key={b.id}>
                    {/* на тесен екран: тънка черта, докосването отива към деня под нея */}
                    <span data-testid="bar" data-booking={b.id} aria-hidden="true" className={`absolute block h-1.5 sm:hidden ${barStyle(b)} ${corners}`} style={place} />
                    <button
                      type="button"
                      translate={isBlock(b) ? undefined : 'no'}
                      data-testid="bar"
                      data-booking={b.id}
                      title={barTitle(b, propertyName(b.property_id), pay)}
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpen(b)
                      }}
                      className={`${selecting ? 'pointer-events-none opacity-60' : 'pointer-events-auto'} absolute hidden h-5 truncate text-left text-[11px] font-medium leading-5 sm:block ${barStyle(b)} ${corners}`}
                      tabIndex={selecting ? -1 : undefined}
                      style={place}
                    >
                      <span className="px-1.5">
                        <PayMark state={pay} />
                        {isBlock(b) ? (
                          <>
                            <span>Блокирано</span>
                            {showProperty && <span translate="no">{` · ${propertyName(b.property_id)}`}</span>}
                          </>
                        ) : showProperty ? (
                          `${b.guest_name} · ${propertyName(b.property_id)}`
                        ) : (
                          b.guest_name
                        )}
                      </span>
                    </button>
                    </Fragment>
                  )
                })}
            </div>
          </div>
        )
      })}
    </>
  )
}

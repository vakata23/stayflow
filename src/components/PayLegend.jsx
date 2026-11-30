import { PAYMENT_MARKS } from '../lib/paymentState'
import { PayMark } from './MonthGrid'

/** Обяснение на знаците за плащане под календара. */
export default function PayLegend() {
  return (
    <>
      <span className="font-medium">Плащане:</span>
      {Object.entries(PAYMENT_MARKS).map(([key, mark]) => (
        <span key={key} className="flex items-center gap-0.5">
          <span className="rounded-full ring-1 ring-line-strong" aria-hidden="true">
            <PayMark state={key} />
          </span>
          {mark.label}
        </span>
      ))}
    </>
  )
}

import { useEffect, useRef } from 'react'

/**
 * „Назад“ (на телефона или в браузъра) затваря отворения прозорец, вместо да извежда от страницата.
 * Докато има поне един отворен прозорец, в историята стои един допълнителен запис със същия адрес. Смяната на един
 * прозорец с друг в същия миг не пипа историята. Ако прозорецът отказва да се затвори (незаписана форма), записът се
 * връща. Ако междувременно страницата е сменена, историята не се връща назад.
 */
const stack = []
let armed = false
let ignore = 0
let timer = null
let listening = false

const marked = () => Boolean(window.history.state?.sfDialog)

function sync() {
  timer = null
  if (stack.length && !armed) {
    window.history.pushState({ ...(window.history.state ?? {}), sfDialog: true }, '')
    armed = true
  } else if (!stack.length && armed) {
    armed = false
    if (marked()) {
      ignore++
      window.history.back()
    }
  }
}
const schedule = () => {
  if (timer == null) timer = setTimeout(sync, 0)
}

function onPop() {
  if (ignore) {
    ignore--
    return
  }
  if (!armed || !stack.length) return
  armed = false
  stack[stack.length - 1].current?.()
  // прозорецът може да остане отворен (или отдолу да има още един) — записът се връща
  setTimeout(sync, 50)
}

export function useBackClose(open, onClose) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return undefined
    if (!listening) {
      window.addEventListener('popstate', onPop)
      listening = true
    }
    stack.push(close)
    schedule()
    return () => {
      const i = stack.lastIndexOf(close)
      if (i >= 0) stack.splice(i, 1)
      schedule()
    }
  }, [open])
}

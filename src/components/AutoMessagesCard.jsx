import { useEffect, useState } from 'react'
import { Mail } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { apiBase, appOrigin } from '../lib/appUrl'
import { AUTO_KINDS, AUTO_LANGS, LANG_NAMES, composeEmail } from '../lib/autoMessages'
import { Card, Field, Select, Button, Alert } from './ui'

/** Дали на сървъра има ключ за имейли. null = не може да се разбере (тогава не показваме предупреждение). */
async function mailConfigured() {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const res = await fetch(`${apiBase()}/api/guest-mail-status`, { headers: { Authorization: `Bearer ${session?.access_token ?? ''}` } })
    return res.ok ? Boolean((await res.json()).configured) : null
  } catch {
    return null
  }
}

// примерна резервация за прегледа — никакви истински данни
const SAMPLE = { guest_name: 'Maria', check_in: '2027-07-10', check_out: '2027-07-14', property_id: 'x', guest_token: 'xxxx' }

export default function AutoMessagesCard({ property }) {
  const [saved, setSaved] = useState(undefined) // undefined → зарежда или няма миграция 022 (картата не се показва)
  const [on, setOn] = useState(false)
  const [lang, setLang] = useState('bg')
  const [configured, setConfigured] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    let off = false
    setSaved(undefined)
    supabase
      .from('property_settings')
      .select('auto_messages, auto_messages_since, message_lang')
      .eq('property_id', property.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (off || error) return
        const row = { auto_messages: false, auto_messages_since: null, message_lang: 'bg', ...(data ?? {}) }
        setSaved(row)
        setOn(Boolean(row.auto_messages))
        setLang(row.message_lang)
        mailConfigured().then((c) => !off && setConfigured(c))
      })
    return () => {
      off = true
    }
  }, [property.id])

  if (!saved) return null

  const save = async () => {
    setSaving(true)
    setError(null)
    setDone(false)
    const row = {
      auto_messages: on,
      // от кога важи: нови резервации и напускания след този момент
      auto_messages_since: on ? (saved.auto_messages && saved.auto_messages_since) || new Date().toISOString() : null,
      message_lang: lang,
    }
    const { error } = await supabase.from('property_settings').upsert({ property_id: property.id, ...row }, { onConflict: 'property_id' })
    setSaving(false)
    if (error) return setError('Неуспешно записване: ' + error.message)
    setSaved(row)
    setDone(true)
  }

  return (
    <Card className="p-6" data-testid="auto-messages">
      <h2 className="type-heading flex items-center gap-2">
        <Mail className="h-4 w-4 text-ink-muted" aria-hidden="true" />
        Автоматични имейли до гостите
      </h2>
      <p className="mt-2 text-sm text-ink-soft">
        Три кратки имейла, без да ги пишете: потвърждение при нова резервация, напомняне преди пристигането и благодарност след
        престоя. Пращат се само за резервации с имейл на госта, които не са от Airbnb или Booking.com.
      </p>

      <label className="mt-4 flex items-start gap-2.5 text-sm font-medium text-ink">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-accent" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>Включи автоматичните имейли за този имот</span>
      </label>
      {property.property_type === 'hotel' && <p className="mt-1.5 text-xs text-ink-muted">Важи за всички стаи на хотела.</p>}
      {property.parent_id && <p className="mt-1.5 text-xs text-ink-muted">Ако са включени за хотела, важат и за тази стая.</p>}

      <div className="mt-4 max-w-xs">
        <Field label="Език на имейлите">
          <Select value={lang} onChange={(e) => setLang(e.target.value)}>
            {AUTO_LANGS.map((code) => (
              <option key={code} value={code} translate="no">
                {LANG_NAMES[code]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-accent">Преглед на имейлите</summary>
        <div className="mt-3 space-y-3" translate="no" data-testid="auto-preview">
          {AUTO_KINDS.map((kind) => {
            const mail = composeEmail({ kind, lang, booking: SAMPLE, property, appUrl: appOrigin() })
            return (
              <div key={kind} className="rounded-lg border border-line bg-sunken/50 p-3">
                <p className="font-semibold text-ink">{mail.subject}</p>
                <p className="mt-1.5 whitespace-pre-line break-words text-ink-soft">{mail.text}</p>
              </div>
            )
          })}
        </div>
      </details>

      <p className="mt-4 text-xs text-ink-muted">Имейлите тръгват между 8:00 и 20:00 ч. Отговорите на гостите идват на имейла на профила ви.</p>
      {configured === false && (
        <div className="mt-3">
          <Alert kind="warning" title="Изпращането на имейли още не е свързано">
            Настройката се запазва, но имейли няма да тръгват, докато администраторът не свърже услугата за изпращане.
          </Alert>
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {done && (
        <div className="mt-3">
          <Alert kind="success">Настройката е записана.</Alert>
        </div>
      )}
      <Button type="button" className="mt-4 !py-2" onClick={save} loading={saving}>
        Запази настройката
      </Button>
    </Card>
  )
}

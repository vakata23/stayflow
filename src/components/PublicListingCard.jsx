import { useEffect, useState } from 'react'
import { Globe, Copy, Check, ExternalLink } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fetchPropertySettings } from '../lib/propertySettings'
import { SLUG_RE, slugify } from '../lib/slug'
import { appOrigin } from '../lib/appUrl'
import { LANGUAGES } from '../pages/stay/i18n'
import { Card, Field, Input, Textarea, Button, Alert } from './ui'

// езиците на страницата за гости извън българския и английския (имената са на самия език)
const EXTRA_LANGS = LANGUAGES.filter((l) => ['el', 'mk', 'ro', 'sr'].includes(l.code)).map((l) => [l.code, l.name])

export default function PublicListingCard({ property, onSaved }) {
  const [slug, setSlug] = useState(property.slug ?? '')
  const [isListed, setIsListed] = useState(property.is_listed ?? false)
  const [description, setDescription] = useState(property.public_description ?? '')
  const [descriptionEn, setDescriptionEn] = useState(property.public_description_en ?? '')
  const [more, setMore] = useState(property.description_i18n ?? {})
  const hasMore = 'description_i18n' in property // колоната я има след миграция 021
  const [copied, setCopied] = useState(false)
  const [basePrice, setBasePrice] = useState(null)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchPropertySettings(property.id).then((s) => {
      if (!cancelled) setBasePrice(Number(s.base_price) || 0)
    })
    return () => {
      cancelled = true
    }
  }, [property.id])

  const publicUrl = slug ? `${appOrigin()}/stay/${slug}` : ''

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* клипбордът може да е блокиран — линкът е видим за ръчно копиране */
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError(null)
    setSuccess(false)

    const cleanSlug = slugify(slug)
    if (isListed && !SLUG_RE.test(cleanSlug)) {
      return setError('Нужен е валиден адрес (само малки латински букви, цифри и тирета, 2–40 символа), за да публикувате имота.')
    }

    const i18n = Object.fromEntries(Object.entries(more).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v))

    setSaving(true)
    const { error } = await supabase
      .from('properties')
      .update({
        slug: cleanSlug || null,
        is_listed: isListed,
        public_description: description.trim() || null,
        public_description_en: descriptionEn.trim() || null,
        ...(hasMore ? { description_i18n: i18n } : {}),
      })
      .eq('id', property.id)
    setSaving(false)

    if (error) {
      // 23505 = unique constraint — адресът вече е зает от друг имот.
      if (error.code === '23505') return setError('Този адрес вече се ползва от друг имот — изберете друг.')
      return setError('Неуспешно записване: ' + error.message)
    }

    if (property.property_type === 'hotel' && isListed !== Boolean(property.is_listed)) {
      const { error: roomsError } = await supabase.from('properties').update({ is_listed: isListed }).eq('parent_id', property.id)
      if (roomsError) return setError('Неуспешно записване: ' + roomsError.message)
    }

    setSlug(cleanSlug)
    setSuccess(true)
    onSaved?.({
      slug: cleanSlug,
      is_listed: isListed,
      public_description: description.trim() || null,
      public_description_en: descriptionEn.trim() || null,
      ...(hasMore ? { description_i18n: i18n } : {}),
    })
  }

  return (
    <Card className="p-6">
      <h2 className="flex items-center gap-2 type-heading">
        <Globe className="h-4 w-4 text-ink-muted" />
        Публичен сайт за резервации
      </h2>
      <p className="mt-1 text-xs text-ink-muted">
        Публикувайте имота на собствена страница, откъдето гостите могат да проверят цена,
        наличност и да изпратят заявка за резервация — без Airbnb/Booking.
      </p>

      <form onSubmit={handleSave} className="mt-5 space-y-5">
        {error && <Alert>{error}</Alert>}
        {success && <Alert kind="success">Записано.</Alert>}
        {isListed && basePrice === 0 && (
          <Alert kind="warning">
            Няма зададена базова цена за нощувка — гостите няма да виждат цена за дати извън
            ценови план. Задайте базова цена в настройките на имота по-горе.
          </Alert>
        )}

        <div className="flex items-center justify-between rounded-xl border border-line px-4 py-3">
          <div>
            <p className="text-sm font-medium text-ink">Публикувай имота</p>
            <p className="text-xs text-ink-muted">Виден е само когато е включено.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isListed}
            onClick={() => setIsListed((v) => !v)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              isListed ? 'bg-accent' : 'bg-line-strong'
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-card shadow transition-transform ${
                isListed ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <Field label="Публичен адрес" hint="Може и на кирилица — превръщаме го в латиница (напр. „Морски апартамент“ → morski-apartament).">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-sm text-ink-muted">/stay/</span>
            <Input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              onBlur={() => setSlug((v) => slugify(v))}
              placeholder="morski-apartament-varna"
            />
          </div>
        </Field>

        <Field label="Публично описание (BG)" hint="Текст, който гостите виждат на страницата.">
          <Textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Уютен апартамент на 100 м от плажа, с изглед към морето…"
          />
        </Field>

        <Field label="Описание на английски (по избор)" hint="Ако е празно, гостите виждат само българското описание.">
          <Textarea
            rows={4}
            value={descriptionEn}
            onChange={(e) => setDescriptionEn(e.target.value)}
            placeholder="Cozy apartment 100m from the beach, with a sea view…"
          />
        </Field>

        {hasMore && (
          <details>
            <summary className="cursor-pointer text-sm font-medium text-accent-ink">Описание на още езици (по избор)</summary>
            <div className="mt-3 space-y-4">
              {EXTRA_LANGS.map(([code, name]) => (
                <Field key={code} label={name}>
                  <Textarea rows={3} lang={code} value={more[code] ?? ''} onChange={(e) => setMore((m) => ({ ...m, [code]: e.target.value }))} />
                </Field>
              ))}
            </div>
          </details>
        )}

        {property.property_type === 'hotel' && (
          <p className="text-xs text-ink-muted">
            Публикуването на хотела включва и стаите му, а спирането ги спира. Гостите виждат заетостта и цените по стаи —
            календарът, сезоните и офертите на самия хотел не им се показват, когато има стаи.
          </p>
        )}

        {property.is_listed && property.slug && (
          <div className="rounded-xl bg-sunken px-4 py-3">
            <p className="mb-1.5 text-[0.8125rem] font-semibold text-ink-soft">
              Публичен линк
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate text-sm text-ink">
                {appOrigin()}/stay/{property.slug}
              </code>
              <Button type="button" variant="secondary" onClick={copyLink} className="shrink-0 !py-2">
                {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
              </Button>
              <a href={`/stay/${property.slug}`} target="_blank" rel="noreferrer">
                <Button type="button" variant="secondary" className="shrink-0 !py-2">
                  <ExternalLink className="h-4 w-4" />
                </Button>
              </a>
            </div>
          </div>
        )}

        <div className="flex justify-end border-t border-line pt-5">
          <Button type="submit" loading={saving}>
            Запази
          </Button>
        </div>
      </form>
    </Card>
  )
}

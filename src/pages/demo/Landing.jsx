import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, MessageCircle } from 'lucide-react'
import { PLANS, PLAN_KEYS, TRIAL_DAYS } from '../../lib/accessLogic'
import { PAINS, FEATURES, STEPS, PLAN_FEATURES, FAQ, TESTIMONIALS } from '../../lib/landingContent'
import { viberUrl, telUrl, mailtoUrl, contactPhone, contactEmail } from '../../lib/contact'
import { COMPANY } from '../../lib/legal'
import { DEMO_PROPERTIES } from '../../lib/demoData'
import AppLangSwitch from '../../i18n/AppLangSwitch'
import BookingBoard from './BookingBoard'
import DemoTour from './DemoTour'
import Calculator from './Calculator'
import RequestForm from './RequestForm'
import LegalLinks from '../../components/LegalLinks'
import useWide from './useWide'
import '../stay/stay.css'
import './demo.css'
import './landing.css'

const HOME_PHOTOS = {
  'morski-apartament-dve-terasi': '/demo/terrace-3-1200.webp',
  'svetal-apartament-sofia': '/demo/sofia-living-1024.webp',
  'loft-s-tuhlena-stena-plovdiv': '/demo/plovdiv-loft-bed-1024.webp',
}

/** Началната страница „/“ за невлезли: полза → болки → календарът в телефона → какво получавате → страница за гости → сметка → екрани → пакети → стъпки → въпроси → заявка. */
export default function Landing({ title, description }) {
  const wide = useWide('(min-width: 1000px)')
  // Залепената лента на телефон се показва САМО след героя и докато формата не е на екрана — иначе са 3 еднакви бутона наведнъж.
  const heroRef = useRef(null)
  const formRef = useRef(null)
  const [heroGone, setHeroGone] = useState(false)
  const [formShown, setFormShown] = useState(false)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      setHeroGone(true)
      return undefined
    }
    const a = new IntersectionObserver(([e]) => setHeroGone(!e.isIntersecting && e.boundingClientRect.top < 0))
    const b = new IntersectionObserver(([e]) => setFormShown(e.isIntersecting))
    if (heroRef.current) a.observe(heroRef.current)
    if (formRef.current) b.observe(formRef.current)
    return () => {
      a.disconnect()
      b.disconnect()
    }
  }, [])
  const showBar = heroGone && !formShown
  useEffect(() => {
    const prevTitle = document.title
    const descEl = document.querySelector('meta[name="description"]')
    const prevDesc = descEl?.getAttribute('content') ?? null
    document.title = title
    if (descEl) descEl.setAttribute('content', description)
    return () => {
      document.title = prevTitle
      if (descEl && prevDesc !== null) descEl.setAttribute('content', prevDesc)
    }
  }, [title, description])

  return (
    <div className="stay demo lp">
      <a href="#lp-main" className="stay-skip">
        Към съдържанието
      </a>
      <header className="demo-top">
        <div className="stay-wrap demo-top__in">
          <Link to="/" className="demo-brand" aria-label="StayFlow">
            <img src="/brand/logo-horizontal.png" alt="" width="1100" height="241" />
          </Link>
          <nav className="demo-nav" aria-label="Вход и достъп">
            {wide && (
              <>
                <a href="#lp-feat" className="demo-link">
                  Какво прави
                </a>
                <a href="#kalendar" className="demo-link">
                  Google и iPhone
                </a>
                <a href="#paketi" className="demo-link">
                  Пакети
                </a>
                <AppLangSwitch className="lp-lang" />
              </>
            )}
            <Link to="/login" className="demo-link">
              Вход
            </Link>
            <Link to="/access" className="stay-btn">
              Опитай безплатно
            </Link>
          </nav>
        </div>
      </header>

      <main id="lp-main">
        {/* 1. Полза */}
        <section className="lp-hero" ref={heroRef}>
          <div className="stay-wrap lp-hero__in">
            <div className="lp-hero__text">
              {!wide && <AppLangSwitch className="lp-lang" />}
              <h1>Резервациите от Airbnb и Booking на едно място</h1>
              <p>
                StayFlow събира в един календар резервациите от Airbnb, Booking и директните от гостите и смята колко печелите след
                комисионите.
              </p>
              <div className="demo-hero__row">
                <Link to="/access" className="stay-btn">
                  Опитай {TRIAL_DAYS} дни безплатно
                </Link>
                <Link to="/demo" className="stay-btn-outline">
                  Виж демото
                </Link>
              </div>
              <p className="lp-hero__note">Без карта и без задължение.</p>
            </div>
            <img
              className="lp-hero__photo"
              src="/demo/sofia-living-wide-1024.webp"
              srcSet="/demo/sofia-living-wide-480.webp 480w, /demo/sofia-living-wide-1024.webp 1024w"
              sizes="(min-width: 1000px) 620px, 100vw"
              width="1024"
              height="694"
              alt=""
              fetchPriority="high"
            />
          </div>
          <div className="stay-wrap">
            <BookingBoard />
          </div>
        </section>

        {/* 2. Болки */}
        <section className="demo-sec" aria-labelledby="lp-pains">
          <div className="stay-wrap">
            <h2 id="lp-pains">Познато ли ви е?</h2>
            <ul className="lp-pains">
              {PAINS.map((p) => (
                <li key={p.title}>
                  <b>{p.title}</b>
                  <p>{p.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Връзката с календара на собственика */}
        <section id="kalendar" className="demo-sec demo-sec--soft" aria-labelledby="lp-cal">
          <div className="stay-wrap lp-cal">
            <div className="lp-cal__art" aria-hidden="true">
              <img src="/demo/terrace-4-1200.webp" width="1200" height="1600" alt="" loading="lazy" decoding="async" />
              <div className="lp-note">
                <img src="/icon-192.png" width="40" height="40" alt="" loading="lazy" />
                <p>
                  <b>Къща край морето: Мария</b>
                  <span>Пристига утре</span>
                </p>
              </div>
            </div>
            <div>
              <h2 id="lp-cal">Резервациите и в календара на телефона ви</h2>
              <p className="demo-lead">Свързвате StayFlow веднъж и виждате всички имоти в календара, който вече ползвате.</p>
              <dl className="lp-cal__list">
                <div>
                  <dt>iPhone</dt>
                  <dd>Добавя се с един бутон от телефона. Напомня вечерта преди пристигане и сутринта в самия ден.</dd>
                </div>
                <div>
                  <dt>Google Calendar</dt>
                  <dd>Добавя се веднъж от компютър и се вижда навсякъде, където е вашият Google акаунт.</dd>
                </div>
                <div>
                  <dt>Telegram</dt>
                  <dd>Съобщение веднага щом гост изпрати заявка от вашата страница.</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* 3. Какво получавате */}
        <section className="demo-sec" aria-labelledby="lp-feat">
          <div className="stay-wrap">
            <h2 id="lp-feat">Всичко на един екран</h2>
            <ul className="lp-feat">
              {FEATURES.map((f) => (
                <li key={f.title}>
                  <div className="lp-feat__img">
                    <img src={f.img} alt={f.alt} width="1440" height="900" loading="lazy" decoding="async" />
                  </div>
                  <div className="lp-feat__txt">
                    <h3>
                      {f.title}
                      {f.tag && <span className="lp-tag">{f.tag}</span>}
                    </h3>
                    <p>{f.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Страницата за гости: трите примерни обяви */}
        <section className="demo-sec lp-sea" aria-labelledby="lp-guest">
          <div className="stay-wrap">
            <h2 id="lp-guest">
              Страницата, която виждат гостите ви <span className="lp-tag">в пакет Про</span>
            </h2>
            <p className="demo-lead">
              Линк за Instagram, Viber или обявата ви: гостът избира дати, вижда цената и ви праща заявка — без комисиона.
            </p>
            <ul className="lp-homes">
              {DEMO_PROPERTIES.map((d) => (
                <li key={d.slug}>
                  <Link to={`/demo/${d.slug}`}>
                    <img src={HOME_PHOTOS[d.slug]} alt="" width="1024" height="694" loading="lazy" decoding="async" />
                    <b>{d.property.name}</b>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 4. Сметка */}
        <section className="demo-sec demo-sec--soft" aria-labelledby="lp-calc">
          <div className="stay-wrap">
            <h2 id="lp-calc">Колко комисиона плащате на платформите?</h2>
            <p className="demo-lead">Въведете своите числа — сметката е само във вашия браузър, нищо не се изпраща.</p>
            <Calculator />
          </div>
        </section>

        {/* 7. Екраните */}
        <DemoTour />

        {/* 5. Пакети (без цена) */}
        <section id="paketi" className="demo-sec" aria-labelledby="lp-plans">
          <div className="stay-wrap">
            <h2 id="lp-plans">Пакети</h2>
            <p className="demo-lead">Според това колко имота имате. Първо разгледайте демото, после го пробвайте с вашите имоти.</p>
            <ul className="lp-plans">
              {PLAN_KEYS.map((k) => (
                <li key={k} className="lp-plan">
                  <h3>{PLANS[k].name}</h3>
                  <p className="lp-plan__for">{PLANS[k].blurb}</p>
                  <ul>
                    {PLAN_FEATURES[k].map((t) => (
                      <li key={t}>
                        <Check aria-hidden="true" width="16" height="16" /> {t}
                      </li>
                    ))}
                  </ul>
                  <Link to={`/access?plan=${k}`} className="stay-btn stay-btn--block">
                    Искам да го пробвам
                  </Link>
                  <Link to="/demo" className="stay-btn-outline stay-btn--block">
                    Виж демото
                  </Link>
                </li>
              ))}
            </ul>
            <p className="lp-fine">
              Всеки пакет започва с {TRIAL_DAYS} дни безплатна проба, без карта. StayFlow е в пилотна версия — пакетите се включват ръчно. Над 30 имота: пишете ни за оферта.
            </p>
          </div>
        </section>

        {/* 6. Как започвате */}
        <section className="demo-sec demo-sec--soft" aria-labelledby="lp-steps">
          <div className="stay-wrap">
            <h2 id="lp-steps">Как започвате</h2>
            <ol className="lp-steps">
              {STEPS.map((s) => (
                <li key={s.title}>
                  <b>{s.title}</b>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 8. Реални отзиви — само ако има */}
        {TESTIMONIALS.length > 0 && (
          <section className="demo-sec demo-sec--soft" aria-labelledby="lp-say">
            <div className="stay-wrap">
              <h2 id="lp-say">Какво казват собствениците</h2>
              <ul className="lp-say">
                {TESTIMONIALS.map((t) => (
                  <li key={t.name}>
                    <blockquote>{t.quote}</blockquote>
                    <p>
                      — {t.name}
                      {t.place ? `, ${t.place}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* Не сте сами: човекът зад продукта, обещания, които спазваме, и (само ако има) реален отзив */}
        <section className="demo-sec" aria-labelledby="lp-trust">
          <div className="stay-wrap lp-narrow">
            <h2 id="lp-trust">Не сте сами</h2>
            <div className="lp-person">
              <span className="lp-person__av" aria-hidden="true">
                И
              </span>
              <div>
                <p>
                  <b>Иван</b> — прави и поддържа StayFlow.
                </p>
                <p>Настройвам ви лично, отговарям лично във Viber и приемам вашите идеи.</p>
              </div>
            </div>
            <ul className="lp-promises">
              <li>Настройваме ви лично, а не с видео и документация</li>
              <li>Отговарям във Viber, не на безличен имейл</li>
              <li>Данните ви са ваши и остават запазени, дори да спрете</li>
            </ul>
            {viberUrl && (
              <p className="lp-row" style={{ justifyContent: 'flex-start' }}>
                <a className="stay-btn" href={viberUrl}>
                  <MessageCircle aria-hidden="true" width="18" height="18" /> Пишете ми във Viber
                </a>
              </p>
            )}
          </div>
        </section>

        {/* 9. Въпроси */}
        <section className="demo-sec demo-sec--soft" aria-labelledby="lp-faq">
          <div className="stay-wrap lp-narrow">
            <h2 id="lp-faq">Въпроси, които задават всички</h2>
            <div className="lp-faq">
              {FAQ.map((f, i) => (
                <details key={f.q} open={i === 0}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 10. Заявка */}
        <section id="dostap" className="demo-sec" aria-labelledby="lp-req" ref={formRef}>
          <div className="stay-wrap lp-req">
            <div>
              <h2 id="lp-req">Заявете достъп</h2>
              <p className="demo-lead">Оставете данните си и ще се свържем с вас лично. Без плащане и без задължение.</p>
              <ul className="lp-contact">
                {viberUrl && (
                  <li>
                    <a href={viberUrl}>
                      <MessageCircle aria-hidden="true" width="18" height="18" /> Viber {contactPhone}
                    </a>
                  </li>
                )}
                {telUrl && (
                  <li>
                    <a href={telUrl}>Обадете се: {contactPhone}</a>
                  </li>
                )}
                {mailtoUrl() && (
                  <li>
                    <a href={mailtoUrl('Заявка за достъп до StayFlow')}>{contactEmail}</a>
                  </li>
                )}
              </ul>
            </div>
            <div className="lp-req__form">
              <RequestForm idPrefix="home" />
            </div>
          </div>
        </section>
      </main>

      <footer className="stay-foot lp-foot">
        <p>
          StayFlow · {COMPANY.name}
          {contactEmail ? ` · ${contactEmail}` : ''}
        </p>
        <LegalLinks company={false} />
        <p>
          <Link to="/demo" className="lp-foot__demo">
            Разгледайте демото без регистрация
          </Link>
        </p>
      </footer>

      {/* залепена лента на телефон: „Заяви достъп“ винаги под палеца */}
      <aside aria-label="Бърза връзка">
      <div className={showBar ? 'lp-sticky' : 'lp-sticky lp-sticky--off'}>
        <Link to="/access" className="stay-btn">
          Опитай {TRIAL_DAYS} дни безплатно
        </Link>
        {viberUrl && (
          <a href={viberUrl} className="stay-btn-outline" aria-label="Пишете ни във Viber">
            <MessageCircle aria-hidden="true" width="20" height="20" />
          </a>
        )}
      </div>
      {viberUrl && (
        <a href={viberUrl} className="lp-fab" aria-label="Пишете ни във Viber">
          <MessageCircle aria-hidden="true" width="24" height="24" />
          <span>Viber</span>
        </a>
      )}
      </aside>
    </div>
  )
}

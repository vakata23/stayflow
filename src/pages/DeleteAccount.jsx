import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { deleteAccount } from '../lib/deleteAccount'
import { COMPANY } from '../lib/legal'
import { useAuth } from '../context/AuthContext'
import AuthLayout from '../components/AuthLayout'
import { Alert, Button, Checkbox, Field, Input, Spinner } from '../components/ui'

const ERRORS = {
  password: 'Грешна парола. Нищо не е изтрито.',
  failed: 'Изтриването не завърши и акаунтът ви още съществува. Част от снимките може вече да са изтрити. Опитайте пак.',
}

/**
 * Изтриване на акаунт. Публичен адрес извън ProtectedRoute: Google Play иска линк, който се отваря без приложението,
 * а собственик на пауза също трябва да може да си изтрие акаунта.
 */
export default function DeleteAccount() {
  const { user, loading, signOut } = useAuth()
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    const before = document.title
    document.title = 'Изтриване на акаунт в StayFlow'
    return () => {
      document.title = before
    }
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const problem = await deleteAccount(supabase, user, password)
    if (problem) setError(ERRORS[problem])
    else {
      setDone(true)
      await signOut()
    }
    setBusy(false)
  }

  if (done) {
    return (
      <AuthLayout title="Акаунтът е изтрит">
        <Alert kind="success">Акаунтът и данните в него са изтрити.</Alert>
        <Link to="/" className="btn btn-secondary btn-block mt-5">
          Към началото
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Изтриване на акаунт в StayFlow" subtitle={user?.email}>
      <p className="font-semibold">Изтриват се веднага и завинаги:</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
        <li>имейлът, името и телефонът ви;</li>
        <li>имотите, обявите, цените и снимките;</li>
        <li>резервациите и данните на гостите;</li>
        <li>фактурите, приходите, разходите и касовите бележки.</li>
      </ul>
      <p className="mt-4 text-ink-soft">
        Вашите страници за гости спират да работят, а Airbnb и Booking спират да получават заетите дати от StayFlow. Резервациите в самите Airbnb и Booking не се променят.
      </p>
      <p className="mt-4 text-ink-soft">
        Ако сте издавали фактури, първо си ги изтеглете — законът може да изисква да ги пазите.
      </p>

      {loading ? (
        <Spinner />
      ) : user ? (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <Link to="/invoicing" className="inline-flex min-h-11 items-center font-semibold text-accent-ink underline">
            Към фактурите
          </Link>
          <Field label="Парола" hint="За да сме сигурни, че сте вие.">
            <Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Checkbox required label="Разбирам, че данните не могат да се върнат." />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" variant="dangerSolid" block loading={busy} disabled={busy}>
            Изтрий акаунта завинаги
          </Button>
          <Link to="/profile" className="btn btn-secondary btn-block">
            Отказ
          </Link>
        </form>
      ) : (
        <div className="mt-6 space-y-4">
          <p className="text-ink-soft">Влезте с акаунта, който искате да изтриете, и потвърдете с паролата си.</p>
          <Link to="/login" state={{ from: '/delete-account' }} className="btn btn-block">
            Вход
          </Link>
          {COMPANY.email && (
            <p className="text-sm text-ink-soft">
              Не можете да влезете? Пишете ни от имейла на акаунта:{' '}
              <a href={`mailto:${COMPANY.email}`} className="font-semibold text-accent-ink underline">
                {COMPANY.email}
              </a>
            </p>
          )}
        </div>
      )}
    </AuthLayout>
  )
}

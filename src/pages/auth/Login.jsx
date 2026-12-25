import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import AuthLayout from '../../components/AuthLayout'
import { Field, Input, Button, Alert } from '../../components/ui'

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    // „Tanq“ без @ → вътрешен имейл за вход (потребителско име); истинските имейли минават непроменени
    const login = email.trim()
    const { error } = await supabase.auth.signInWithPassword({
      email: login.includes('@') ? login : `${login.toLowerCase()}@stayflow.test`,
      password,
    })
    setLoading(false)
    if (error) {
      setError(
        error.message === 'Invalid login credentials'
          ? 'Невалиден имейл или парола.'
          : error.message
      )
      return
    }
    navigate(location.state?.from ?? '/')
  }

  return (
    <AuthLayout title="Вход" subtitle="Влезте в акаунта си, за да управлявате имотите си." demoLink>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Имейл или потребителско име">
          <Input
            type="text"
            inputMode="email"
            autoCapitalize="none"
            required
            autoComplete="username"
            placeholder="ime@primer.bg"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Парола">
          <Input
            type="password"
            required
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <div className="flex justify-end">
          <Link to="/reset-password" className="-my-2 inline-flex min-h-11 items-center text-sm font-medium text-accent hover:text-accent-ink">
            Забравена парола?
          </Link>
        </div>
        <Button type="submit" loading={loading} className="w-full">Вход</Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-soft">
        Нямате достъп?{' '}
        <Link to="/access" className="inline-flex min-h-11 items-center font-semibold text-accent hover:text-accent-ink">
          Заявете го тук
        </Link>
      </p>
    </AuthLayout>
  )
}

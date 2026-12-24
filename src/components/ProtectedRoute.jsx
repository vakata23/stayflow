import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AccessPaused from './AccessPaused'
import { OfflineScreen } from './Offline'
import { isInstalledApp, useOnline } from '../lib/device'

/**
 * guest — по избор: какво да видят НЕвлезли посетители на „/“ (началната страница с демото).
 * На всички други адреси, както и в инсталираното приложение, невлезлият отива на вход.
 */
export default function ProtectedRoute({ children, guest = null }) {
  const location = useLocation()
  const { session, loading, access, accessLoading } = useAuth()
  const online = useOnline()

  // Публичната начална страница се отваря и без мрежа (от кеша); всичко друго без сесия чака мрежата.
  const showGuest = guest && location.pathname === '/' && !isInstalledApp()
  if (!online && (loading || !session) && !(showGuest && !loading)) return <OfflineScreen />

  if (loading || (session && accessLoading)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    )
  }

  if (!session) {
    if (showGuest) return guest
    return <Navigate to="/login" replace />
  }

  // Платен достъп: без активен достъп собственикът вижда спокоен екран вместо приложението (администраторът — винаги влиза).
  if (access && !access.isAdmin && access.state !== 'active') return <AccessPaused state={access.state} trial={access.trial} />

  return children
}

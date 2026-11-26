import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import AdminLayout from './AdminLayout.jsx'
import AdminMessage from './AdminMessage.jsx'

function ProtectedAdminLayout() {
  const auth = useAdminAuth()
  const location = useLocation()

  if (auth.status === 'loading') {
    return (
      <main className="admin-auth-state" role="status">
        <p className="admin-eyebrow">RIVELUNE administration</p>
        <h1>Checking your access.</h1>
      </main>
    )
  }

  if (auth.status === 'error') {
    return (
      <main className="admin-auth-state">
        <AdminMessage
          title="Administration could not be reached."
          description={auth.error}
          onRetry={auth.refresh}
        />
      </main>
    )
  }

  if (auth.status !== 'authenticated') {
    return (
      <Navigate
        to="/admin/login"
        replace
        state={{ from: location }}
      />
    )
  }

  if (auth.admin.role === 'platform_admin' && location.pathname !== '/admin/platform/companies') {
    let selectedCompany = null
    try {
      selectedCompany = window.localStorage.getItem('rivelune-admin-company')
    } catch {
      selectedCompany = null
    }
    if (!/^[1-9]\d{0,19}$/.test(selectedCompany ?? '')) {
      return <Navigate to="/admin/platform/companies" replace />
    }
  }

  return (
    <AdminLayout>
      <Outlet />
    </AdminLayout>
  )
}

export default ProtectedAdminLayout

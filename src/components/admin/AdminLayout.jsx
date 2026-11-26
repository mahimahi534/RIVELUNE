import { useEffect, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'
import ThemeToggle from '../ThemeToggle.jsx'
import { getContrastingTextColor } from '../../data/brandColors.js'

const navigation = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/products', label: 'Products' },
  { to: '/admin/categories', label: 'Categories' },
  { to: '/admin/inventory', label: 'Inventory' },
  { to: '/admin/orders', label: 'Orders' },
  { to: '/admin/payments', label: 'Payments' },
  { to: '/admin/shipping', label: 'Shipping' },
  { to: '/admin/payment-settings', label: 'Payment methods' },
  { to: '/admin/company', label: 'Store setup' },
]

function selectedCompanyId() {
  try {
    return window.localStorage.getItem('rivelune-admin-company')
  } catch {
    return null
  }
}

function AdminLayout({ children }) {
  const { admin, logout } = useAdminAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [companyError, setCompanyError] = useState('')
  const navigate = useNavigate()
  const [company, setCompany] = useState(null)
  const companyId = admin.companyId ?? selectedCompanyId()

  useEffect(() => {
    if (!companyId) {
      setCompany(null)
      setCompanyError('')
      return undefined
    }
    const controller = new AbortController()
    adminApi('/admin/company', { signal: controller.signal })
      .then(({ company: companySettings }) => {
        setCompany(companySettings)
        setCompanyError('')
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setCompany(null)
          setCompanyError(error.message)
        }
      })
    return () => controller.abort()
  }, [companyId])

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout()
      navigate('/admin/login', { replace: true })
    } catch (error) {
      setLogoutError(error.message)
    }
  }

  return (
    <div
      className="admin-shell"
      style={company ? {
        '--store-primary': company.primaryColor,
        '--store-secondary': company.secondaryColor,
        '--store-primary-foreground': getContrastingTextColor(company.primaryColor),
        '--store-secondary-foreground': getContrastingTextColor(company.secondaryColor),
      } : undefined}
    >
      <header className="admin-topbar">
        <Link className="admin-brand" to="/admin" aria-label="RIVELUNE admin home">
          {company?.logoUrl
            ? <img src={company.logoUrl} alt="" className="admin-brand__logo" />
            : <span>{company?.storeName ?? (admin.role === 'platform_admin' ? 'RIVELUNE PLATFORM' : 'RIVELUNE')}</span>}
          <small>{company?.companyName ?? 'ADMINISTRATION'}</small>
        </Link>
        <button
          className="admin-menu-toggle"
          type="button"
          aria-expanded={menuOpen}
          aria-controls="admin-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? 'Close menu' : 'Menu'}
        </button>
        <div className="admin-topbar__account">
          <ThemeToggle />
          <span>{admin.fullName}</span>
          <span className="admin-role">{admin.role}</span>
          <button className="admin-button admin-button--quiet" type="button" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      <div className="admin-workspace">
        <aside
          className={`admin-sidebar${menuOpen ? ' admin-sidebar--open' : ''}`}
          id="admin-navigation"
          aria-label="Administration navigation"
        >
          <p className="admin-sidebar__label">Manage your store</p>
          <nav>
            {admin.role === 'platform_admin' && (
              <NavLink to="/admin/platform/companies" onClick={() => setMenuOpen(false)}>
                Companies
              </NavLink>
            )}
            {navigation.map((item) => (
              (item.to !== '/admin/company' || ['owner', 'admin', 'platform_admin'].includes(admin.role)) && (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </NavLink>
              )
            ))}
          </nav>
          <Link className="admin-sidebar__store-link" to="/shop">
            View storefront <span aria-hidden="true">↗</span>
          </Link>
        </aside>

        <main className="admin-main">
          {logoutError && <p className="admin-inline-error" role="alert">{logoutError}</p>}
          {companyError && <p className="admin-inline-error" role="alert">{companyError}</p>}
          {company && !company.setupComplete && (
            <p className="admin-inline-notice">
              Store setup is not complete. <Link to="/admin/company">Finish setup</Link> when you’re ready.
            </p>
          )}
          {children}
        </main>
      </div>
    </div>
  )
}

export default AdminLayout

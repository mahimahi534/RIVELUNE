import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import App from './App.jsx'
import CartPage from './components/CartPage.jsx'
import CheckoutPage from './components/CheckoutPage.jsx'
import CatalogPage from './components/CatalogPage.jsx'
import OrderConfirmationPage from './components/OrderConfirmationPage.jsx'
import ProductDetailPage from './components/ProductDetailPage.jsx'
import StorefrontLayout from './components/StorefrontLayout.jsx'
import TrackOrderPage from './components/TrackOrderPage.jsx'
import WishlistPage from './components/WishlistPage.jsx'
import AdminCategoriesPage from './components/admin/AdminCategoriesPage.jsx'
import AdminDashboardPage from './components/admin/AdminDashboardPage.jsx'
import AdminInventoryPage from './components/admin/AdminInventoryPage.jsx'
import AdminLoginPage from './components/admin/AdminLoginPage.jsx'
import AdminProductEditorPage from './components/admin/AdminProductEditorPage.jsx'
import AdminProductsPage from './components/admin/AdminProductsPage.jsx'
import AdminOrdersPage from './components/admin/AdminOrdersPage.jsx'
import AdminOrderDetailPage from './components/admin/AdminOrderDetailPage.jsx'
import AdminCompanySetupPage from './components/admin/AdminCompanySetupPage.jsx'
import PlatformCompaniesPage from './components/admin/PlatformCompaniesPage.jsx'
import AdminAcceptInvitationPage from './components/admin/AdminAcceptInvitationPage.jsx'
import CompanyRegistrationPage from './components/CompanyRegistrationPage.jsx'
import AdminRouteOutlet from './components/admin/AdminRouteOutlet.jsx'
import ProtectedAdminLayout from './components/admin/ProtectedAdminLayout.jsx'
import './styles/admin.css'

const AdminPaymentsPage = lazy(() => import('./components/admin/AdminPaymentsPage.jsx'))
const AdminShippingPage = lazy(() => import('./components/admin/AdminShippingPage.jsx'))
const AdminPaymentSettingsPage = lazy(() => import('./components/admin/AdminPaymentSettingsPage.jsx'))
const adminLoading = <div className="admin-loading" role="status">Loading administration page…</div>

const router = createBrowserRouter([
  {
    path: '/register',
    element: <CompanyRegistrationPage />,
  },
  {
    path: '/admin',
    element: <AdminRouteOutlet />,
    children: [
      {
        path: 'login',
        element: <AdminLoginPage />,
      },
      {
        path: 'accept-invitation',
        element: <AdminAcceptInvitationPage />,
      },
      {
        element: <ProtectedAdminLayout />,
        children: [
          {
            index: true,
            element: <AdminDashboardPage />,
          },
          {
            path: 'products',
            element: <AdminProductsPage />,
          },
          {
            path: 'products/new',
            element: <AdminProductEditorPage />,
          },
          {
            path: 'products/:id/edit',
            element: <AdminProductEditorPage />,
          },
          {
            path: 'categories',
            element: <AdminCategoriesPage />,
          },
          {
            path: 'inventory',
            element: <AdminInventoryPage />,
          },
          {
            path: 'orders',
            element: <AdminOrdersPage />,
          },
          {
            path: 'orders/:id',
            element: <AdminOrderDetailPage />,
          },
          {
            path: 'payments',
            element: (
              <Suspense fallback={adminLoading}>
                <AdminPaymentsPage />
              </Suspense>
            ),
          },
          {
            path: 'shipping',
            element: (
              <Suspense fallback={adminLoading}>
                <AdminShippingPage />
              </Suspense>
            ),
          },
          {
            path: 'payment-settings',
            element: (
              <Suspense fallback={adminLoading}>
                <AdminPaymentSettingsPage />
              </Suspense>
            ),
          },
          {
            path: 'company',
            element: <AdminCompanySetupPage />,
          },
          {
            path: 'platform/companies',
            element: <PlatformCompaniesPage />,
          },
        ],
      },
    ],
  },
  {
    path: '/',
    element: <StorefrontLayout />,
    children: [
      {
        index: true,
        element: <App />,
      },
      {
        path: 'shop',
        element: <CatalogPage department="all" />,
      },
      {
        path: 'women',
        element: <CatalogPage department="women" />,
      },
      {
        path: 'men',
        element: <CatalogPage department="men" />,
      },
      {
        path: 'products/:slug',
        element: <ProductDetailPage />,
      },
      {
        path: 'cart',
        element: <CartPage />,
      },
      {
        path: 'checkout',
        element: <CheckoutPage />,
      },
      {
        path: 'order-confirmation',
        element: <OrderConfirmationPage />,
      },
      {
        path: 'track-order',
        element: <TrackOrderPage />,
      },
      {
        path: 'wishlist',
        element: <WishlistPage />,
      },
      {
        path: '*',
        element: <Navigate to="/shop" replace />,
      },
    ],
  },
])

export default router

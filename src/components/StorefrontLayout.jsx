import { Outlet, ScrollRestoration } from 'react-router-dom'
import { ShoppingProvider } from '../context/ShoppingContext.jsx'
import { useShopping } from '../context/useShopping.js'
import { StoreProvider } from '../context/StoreContext.jsx'
import SiteFooter from './SiteFooter.jsx'
import SiteHeader from './SiteHeader.jsx'

function ShoppingStorageNotice() {
  const { storageError } = useShopping()
  if (!storageError) return null

  return (
    <p className="shopping-storage-notice" role="alert">
      {storageError}
    </p>
  )
}

function StorefrontLayout() {
  return (
    <StoreProvider>
      <ShoppingProvider>
        <div className="storefront" id="top">
          <SiteHeader />
          <ShoppingStorageNotice />
          <Outlet />
          <SiteFooter />
          <ScrollRestoration />
        </div>
      </ShoppingProvider>
    </StoreProvider>
  )
}

export default StorefrontLayout

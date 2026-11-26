import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useShopping } from '../context/useShopping.js'
import ThemeToggle from './ThemeToggle.jsx'
import ArrowIcon from './ArrowIcon.jsx'
import { useStore } from '../context/StoreContext.jsx'

const navigation = [
  { label: 'Shop all', to: '/shop' },
  { label: 'Women', to: '/women' },
  { label: 'Men', to: '/men' },
  { label: 'New in', to: '/shop?sort=newest' },
  { label: 'Search', to: '/shop#catalog-search' },
  { label: 'Our story', to: '/#story' },
]

function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { itemCount, wishlist } = useShopping()
  const store = useStore()

  function closeMenu() {
    setMenuOpen(false)
  }

  return (
    <header className="site-header">
      <div className="demo-notice">
        <span>{store.storeName}{store.tagline ? ` · ${store.tagline}` : ''}</span>
        <span className="demo-notice__separator" aria-hidden="true">
          /
        </span>
        <span>OFFICIAL STORE</span>
      </div>
      <div className="site-header__bar">
        <Link className="brand-mark" to="/" aria-label={`${store.storeName} home`} onClick={closeMenu}>
          {store.logoUrl
            ? <img className="brand-mark__logo" src={store.logoUrl} alt={store.storeName} />
            : <span className="brand-mark__name">{store.storeName}</span>}
          {store.tagline && <span className="brand-mark__tagline">{store.tagline}</span>}
        </Link>

        <nav className="site-header__nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <Link to={item.to} key={item.label}>
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="site-header__actions">
          <ThemeToggle />
          <Link className="header-link header-link--browse" to="/shop">
            Browse <ArrowIcon className="link-arrow" />
          </Link>
          <Link className="header-link header-link--shopping" to="/wishlist">
            Saved ({wishlist.length})
          </Link>
          <Link className="header-link header-link--shopping" to="/cart">
            Bag ({itemCount})
          </Link>
          <button
            className={`menu-toggle${menuOpen ? ' menu-toggle--open' : ''}`}
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? 'mobile-navigation' : undefined}
            onClick={() => setMenuOpen((isOpen) => !isOpen)}
          >
            <span />
            <span />
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav className="mobile-navigation" id="mobile-navigation" aria-label="Mobile navigation">
          {navigation.map((item) => (
            <Link to={item.to} key={item.label} onClick={closeMenu}>
              {item.label}
              <ArrowIcon className="link-arrow" />
            </Link>
          ))}
          <Link to="/wishlist" onClick={closeMenu}>
            Wishlist ({wishlist.length})
            <ArrowIcon className="link-arrow" />
          </Link>
          <Link to="/cart" onClick={closeMenu}>
            Cart ({itemCount})
            <ArrowIcon className="link-arrow" />
          </Link>
        </nav>
      )}
    </header>
  )
}

export default SiteHeader

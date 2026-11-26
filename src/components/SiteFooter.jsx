import { Link } from 'react-router-dom'
import ArrowIcon from './ArrowIcon.jsx'
import { useStore } from '../context/StoreContext.jsx'

const footerLinks = [
  { label: 'Shop all', to: '/shop' },
  { label: 'Women', to: '/women' },
  { label: 'Men', to: '/men' },
  { label: 'New in', to: '/shop?sort=newest' },
  { label: 'Track an order', to: '/track-order' },
  { label: 'Our story', to: '/#story' },
]

function SiteFooter() {
  const store = useStore()
  return (
    <footer className="site-footer">
      <div className="site-footer__main">
        <div className="site-footer__brand">
          <Link className="site-footer__logo" to="/">
            {store.storeName}
          </Link>
          {store.tagline && <p>{store.tagline}</p>}
          {store.contactEmail && (
            <a className="site-footer__email" href={`mailto:${store.contactEmail}`}>
              Say hello <ArrowIcon className="link-arrow" />
            </a>
          )}
        </div>
        <div className="site-footer__links-wrap">
          <p className="site-footer__heading">Explore</p>
          <nav className="site-footer__links" aria-label="Footer navigation">
            {footerLinks.map((item) => (
              <Link to={item.to} key={item.label}>
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
        <a className="site-footer__back-to-top" href="#top">
          Back to top <ArrowIcon className="link-arrow link-arrow--up" />
        </a>
      </div>
      <div className="site-footer__bottom">
        <span>© {store.storeName}</span>
        <span>{store.country} · {store.currency}</span>
        <Link to="/#newsletter">Stay in the loop</Link>
      </div>
    </footer>
  )
}

export default SiteFooter

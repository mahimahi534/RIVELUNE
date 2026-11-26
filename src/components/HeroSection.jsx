import ArrowIcon from './ArrowIcon.jsx'
import { useStore } from '../context/StoreContext.jsx'

function HeroSection() {
  const store = useStore()
  return (
    <section className="hero-section" aria-labelledby="hero-title">
      <div className="hero-section__copy">
        <p className="eyebrow">{store.storeName} · THE FIRST EDIT</p>
        <h1 id="hero-title">{store.tagline || 'Style for every side of you.'}</h1>
        <p className="hero-section__description">
          Considered pieces for all the ways your day unfolds. Made to feel like
          you, wherever it takes you.
        </p>
        <a className="button button--dark" href="#featured">
          Discover the collection <ArrowIcon className="link-arrow" />
        </a>
        <p className="hero-section__note">A fashion storefront preview · Demo collection</p>
      </div>
      <div className="hero-section__visual">
        <img
          src="https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=1800&q=90"
          alt="Fashion model in a confident, modern look"
          fetchPriority="high"
        />
        <p className="hero-section__caption">
          <span>THE FIRST EDIT</span>
          <span>Made for your many moods</span>
        </p>
      </div>
    </section>
  )
}

export default HeroSection

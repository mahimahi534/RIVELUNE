import ArrowIcon from './ArrowIcon.jsx'
import { useStore } from '../context/StoreContext.jsx'

function EditorialBanner() {
  const store = useStore()
  return (
    <section className="editorial-banner" id="story">
      <div className="editorial-banner__image">
        <img
          src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1400&q=85"
          alt="Friends sharing an easy afternoon in the city"
          loading="lazy"
        />
      </div>
      <div className="editorial-banner__copy">
        <p className="eyebrow">THE WAY WE SEE IT</p>
        <h2>Getting dressed should feel like coming into yourself.</h2>
        <p>
          {store.description || `${store.storeName} is a considered mix of everyday essentials and expressive pieces, made to meet you where you are.`}
        </p>
        <a className="text-link" href="#collections">
          Find your point of view <ArrowIcon className="link-arrow" />
        </a>
      </div>
    </section>
  )
}

export default EditorialBanner

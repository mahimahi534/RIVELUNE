import { Link } from 'react-router-dom'
import ArrowIcon from './ArrowIcon.jsx'

function CollectionCard({ title, description, image, imageAlt, href, label }) {
  return (
    <article className="collection-card">
      <img className="collection-card__image" src={image} alt={imageAlt} loading="lazy" />
      <div className="collection-card__content">
        <p className="collection-card__label">{label}</p>
        <h3>{title}</h3>
        <p className="collection-card__description">{description}</p>
        <Link className="text-link text-link--light" to={href}>
          Explore the edit <ArrowIcon className="link-arrow" />
        </Link>
      </div>
    </article>
  )
}

export default CollectionCard

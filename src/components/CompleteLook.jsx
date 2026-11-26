import ArrowIcon from './ArrowIcon.jsx'
import SectionHeading from './SectionHeading.jsx'
import { Link } from 'react-router-dom'
import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'

const lookPieces = [
  {
    name: 'A softer layer',
    image:
      'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=900&q=85',
    alt: 'A relaxed jacket in a soft neutral shade',
  },
  {
    name: 'The everyday shirt',
    image:
      'https://images.unsplash.com/photo-1598033129183-c4f50c736f10?auto=format&fit=crop&w=900&q=85',
    alt: 'A crisp shirt styled for an effortless look',
  },
  {
    name: 'Room to move',
    image:
      'https://images.unsplash.com/photo-1475180098004-ca77a66827be?auto=format&fit=crop&w=900&q=85',
    alt: 'Tailored pieces arranged in an easy, wearable look',
  },
]

function CompleteLook({ products }) {
  const livePieces = Array.isArray(products) && products.length > 0
    ? products.map((product) => ({
        slug: product.slug,
        name: product.name,
        image: product.image,
        alt: product.imageAlt,
      }))
    : null
  const pieces = livePieces ?? lookPieces

  return (
    <section className="complete-look section-shell" id="complete-the-look">
      <div className="complete-look__intro">
        <SectionHeading
          eyebrow="One thing leads to another"
          title="Complete the look."
          description={livePieces
            ? 'A few pieces from the live collection to help you find your own combination.'
            : 'A few thoughtful pairings to get you going. Make them your own.'}
        />
        <a className="text-link" href="#featured">
          Explore the edit <ArrowIcon className="link-arrow" />
        </a>
      </div>
      <div className="look-grid">
        {pieces.map((piece, index) => (
          livePieces ? (
            <Link className="look-card" key={piece.slug} to={`/products/${piece.slug}`}>
              <img
                src={piece.image}
                alt={piece.alt}
                loading="lazy"
                onError={(event) => {
                  event.currentTarget.onerror = null
                  event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
                }}
              />
              <p><span>0{index + 1}</span> {piece.name}</p>
            </Link>
          ) : (
            <article className="look-card" key={piece.name}>
              <img src={piece.image} alt={piece.alt} loading="lazy" />
              <p><span>0{index + 1}</span> {piece.name}</p>
            </article>
          )
        ))}
      </div>
    </section>
  )
}

export default CompleteLook

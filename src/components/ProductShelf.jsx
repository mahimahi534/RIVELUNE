import ProductCard from './ProductCard.jsx'

function ProductShelf({ eyebrow, title, description, products, className = '' }) {
  if (!products.length) return null

  return (
    <section className={`shopping-shelf section-shell ${className}`.trim()}>
      <div className="shopping-shelf__heading">
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      <div className="shopping-shelf__grid">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  )
}

export default ProductShelf

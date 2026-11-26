import ProductCard from './ProductCard.jsx'
import SectionHeading from './SectionHeading.jsx'

function ProductGrid({ products }) {
  return (
    <div className="product-grid">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  )
}

function ProductSection({
  id,
  eyebrow,
  title,
  description,
  products,
  groups,
  tone = 'default',
}) {
  return (
    <section className={`product-section product-section--${tone}`} id={id}>
      <div className="section-shell">
        <SectionHeading eyebrow={eyebrow} title={title} description={description} />
        {groups ? (
          <div className="product-groups">
            {groups.map((group) => (
              <div className="product-group" id={group.id} key={group.id}>
                <h3 className="product-group__title">{group.title}</h3>
                <ProductGrid products={group.products} />
              </div>
            ))}
          </div>
        ) : (
          <ProductGrid products={products} />
        )}
      </div>
    </section>
  )
}

export default ProductSection

import CatalogMessage from './CatalogMessage.jsx'
import { useShopping } from '../context/useShopping.js'
import { useCatalogProductsBySlugs } from '../hooks/useCatalogProductsBySlugs.js'
import { allProducts } from '../data/demoProducts.js'
import ProductShelf from './ProductShelf.jsx'

function RecentlyViewedShelf({ excludeId = '', className = '' }) {
  const { recentlyViewed } = useShopping()
  const slugs = recentlyViewed.filter((slug) => slug !== excludeId)
  const {
    products,
    unavailableSlugs,
    loading,
    error,
    retry,
  } = useCatalogProductsBySlugs(slugs)
  const productsBySlug = new Map(products.map((product) => [product.slug, product]))
  for (const slug of unavailableSlugs) {
    const savedDemo = allProducts.find((product) => product.slug === slug)
    if (savedDemo) productsBySlug.set(slug, { ...savedDemo, source: 'demo' })
  }
  const visibleProducts = slugs.flatMap((slug) => {
    const product = productsBySlug.get(slug)
    return product ? [product] : []
  })

  if (error) {
    return (
      <section className={`section-shell ${className}`.trim()}>
        <CatalogMessage
          eyebrow="Your recent edit"
          title="Recently viewed pieces are unavailable."
          description={error.message}
          role="alert"
          onRetry={retry}
        />
      </section>
    )
  }

  if (loading && visibleProducts.length === 0) return null

  return (
    <ProductShelf
      eyebrow="Your recent edit"
      title="Recently viewed."
      products={visibleProducts}
      className={className}
    />
  )
}

export default RecentlyViewedShelf

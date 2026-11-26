import { useEffect, useState } from 'react'
import CatalogMessage from './CatalogMessage.jsx'
import { getCompleteLookProducts } from '../data/demoProducts.js'
import ProductShelf from './ProductShelf.jsx'
import { getCatalogProducts } from '../services/catalogApi.js'
import { useStore } from '../context/StoreContext.jsx'

function CatalogRecommendations({ product }) {
  const store = useStore()
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', products: [], error: null })
  const requestKey = JSON.stringify([product.slug, product.categorySlug, retryToken])

  useEffect(() => {
    const controller = new AbortController()
    const query = {
      category: product.categorySlug || undefined,
      limit: 4,
      sort: 'newest',
    }

    getCatalogProducts(query, { signal: controller.signal })
      .then((result) => {
        setResponse({
          key: requestKey,
          products: result.items.filter((item) => item.slug !== product.slug).slice(0, 3),
          error: null,
        })
      })
      .catch((requestError) => {
        if (requestError?.name === 'AbortError') return
        setResponse({ key: requestKey, products: [], error: requestError })
      })

    return () => controller.abort()
  }, [product.categorySlug, product.slug, requestKey])

  const currentResponse = response.key === requestKey
  const products = currentResponse ? response.products : []
  const error = currentResponse ? response.error : null
  if (error) {
    return (
      <section className="section-shell product-recommendations">
        <CatalogMessage
          eyebrow={`More from ${store.storeName}`}
          title="Related pieces are unavailable."
          description={error.message}
          role="alert"
          onRetry={() => setRetryToken((current) => current + 1)}
        />
      </section>
    )
  }

  return (
    <ProductShelf
      eyebrow="Thoughtful pairings"
      title="More from the collection."
      description={`Explore other currently published pieces from ${store.storeName}.`}
      products={products}
      className="product-recommendations"
    />
  )
}

function DemoRecommendations({ product }) {
  const recommendations = getCompleteLookProducts(product)

  return (
    <>
      <ProductShelf
        eyebrow="Thoughtful pairings"
        title="Complete the look."
        description="A few illustrative pieces selected to sit well alongside this one."
        products={recommendations}
        className="product-recommendations"
      />
      <aside className="bundle-offer section-shell">
        <p className="eyebrow">Illustrative bundle offer</p>
        <p>Pair this piece with a recommended style for a suggested 10% bundle saving.</p>
        <small>Demo offer only. No discount is applied to your cart.</small>
      </aside>
    </>
  )
}

function ProductRecommendations({ product }) {
  return product.source === 'demo'
    ? <DemoRecommendations product={product} />
    : <CatalogRecommendations product={product} />
}

export default ProductRecommendations

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import CatalogMessage from './CatalogMessage.jsx'
import ProductListing from './ProductListing.jsx'
import { getCatalogCategories } from '../services/catalogApi.js'
import { useStore } from '../context/StoreContext.jsx'

const pageCopy = {
  all: {
    eyebrow: 'The complete edit',
    title: 'Shop all',
    description: 'Explore currently published pieces, with considered styles for every side of you.',
  },
  women: {
    eyebrow: 'The women’s collection',
    title: 'Made your own.',
    description: 'Easy layers, thoughtful shapes, and an expressive mix of considered styles.',
  },
  men: {
    eyebrow: 'The men’s collection',
    title: 'Everyday, considered.',
    description: 'Modern layers and familiar essentials from the latest collection.',
  },
}

function normalizeCategoryName(value) {
  return value.toLocaleLowerCase().replace(/[^a-z]/g, '')
}

function findDepartmentCategory(categories, department) {
  if (department === 'all') return null
  const names = department === 'women'
    ? new Set(['women', 'womens', 'womenswear'])
    : new Set(['men', 'mens', 'menswear'])
  return categories.find((category) =>
    names.has(normalizeCategoryName(category.slug)) ||
    names.has(normalizeCategoryName(category.name)),
  ) ?? null
}

function CatalogPage({ department }) {
  const store = useStore()
  const copy = pageCopy[department]
  const [retryToken, setRetryToken] = useState(0)
  const [categoryResponse, setCategoryResponse] = useState({
    retryToken: null,
    categories: [],
    error: null,
  })

  useEffect(() => {
    const controller = new AbortController()

    getCatalogCategories({ signal: controller.signal })
      .then((categories) => {
        setCategoryResponse({ retryToken, categories, error: null })
      })
      .catch((error) => {
        if (error?.name === 'AbortError') return
        setCategoryResponse({ retryToken, categories: [], error })
      })

    return () => controller.abort()
  }, [retryToken])

  const currentCategoryResponse = categoryResponse.retryToken === retryToken
  const categoriesLoading = !currentCategoryResponse
  const categories = currentCategoryResponse ? categoryResponse.categories : []
  const categoriesError = currentCategoryResponse ? categoryResponse.error : null
  const departmentCategory = findDepartmentCategory(categories, department)

  return (
    <main className="catalogue-page">
      <section className="section-shell catalogue-intro">
        <nav className="catalogue-breadcrumbs" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span>{copy.title}</span>
        </nav>
        <div className="catalogue-intro__copy">
          <p className="eyebrow">{department === 'all' ? `The full ${store.storeName} edit` : copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{department === 'men'
            ? `Modern layers and familiar essentials from the ${store.storeName} collection.`
            : copy.description}</p>
          <p className="catalogue-demo-note">
            Live catalogue · product availability and pricing are provided by {store.storeName}.
          </p>
        </div>
      </section>

      {categoriesError ? (
        <section className="section-shell product-listing">
          <CatalogMessage
            eyebrow="Catalogue unavailable"
            title="We couldn’t load the collection."
            description={categoriesError.message}
            role="alert"
            onRetry={() => setRetryToken((current) => current + 1)}
          />
        </section>
      ) : (
        <ProductListing
          department={department}
          departmentCategory={departmentCategory}
          categories={categories}
          categoriesLoading={categoriesLoading}
        />
      )}
    </main>
  )
}

export default CatalogPage

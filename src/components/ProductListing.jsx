import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import CatalogMessage from './CatalogMessage.jsx'
import ProductCard from './ProductCard.jsx'
import { getCatalogProducts } from '../services/catalogApi.js'
import { useStore } from '../context/StoreContext.jsx'

const availabilityOptions = [
  { value: 'in-stock', label: 'In stock' },
  { value: 'low-stock', label: 'Low stock' },
  { value: 'out-of-stock', label: 'Out of stock' },
]

const sortOptions = [
  { value: 'newest', label: 'Newest' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
]

const apiSort = {
  newest: 'newest',
  'price-asc': 'price_asc',
  'price-desc': 'price_desc',
}

function ChoiceGroup({ title, name, options, selectedValue, onChange, showSwatches = false }) {
  return (
    <fieldset className="filter-group">
      <legend>{title}</legend>
      <div className="filter-group__options">
        {options.map((option) => (
          <label className="filter-option" key={option.value}>
            <input
              type="checkbox"
              name={name}
              value={option.value}
              checked={selectedValue === option.value}
              onChange={() => onChange(selectedValue === option.value ? '' : option.value)}
            />
            {showSwatches && (
              <span
                className="filter-option__swatch"
                style={{ backgroundColor: option.hex }}
                aria-hidden="true"
              />
            )}
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function TextFilter({ id, title, placeholder, value, onChange }) {
  return (
    <fieldset className="filter-group">
      <legend>
        <label htmlFor={id}>{title}</label>
      </legend>
      <input
        className="filter-text-input"
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </fieldset>
  )
}

function isValidPrice(value) {
  return value === '' || /^\d{1,10}(?:\.\d{1,2})?$/.test(value)
}

function ProductListing({
  department,
  departmentCategory,
  categories,
  categoriesLoading,
}) {
  const store = useStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const searchInputRef = useRef(null)
  const routeSort = searchParams.get('sort')
  const sortOrder = sortOptions.some((option) => option.value === routeSort)
    ? routeSort
    : 'newest'
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedSize, setSelectedSize] = useState('')
  const [selectedColor, setSelectedColor] = useState('')
  const [selectedAvailability, setSelectedAvailability] = useState('')
  const [minimumPrice, setMinimumPrice] = useState('')
  const [maximumPrice, setMaximumPrice] = useState('')
  const [page, setPage] = useState(1)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', result: null, error: null })

  useEffect(() => {
    if (location.hash === '#catalog-search') {
      searchInputRef.current?.focus({ preventScroll: true })
    }
  }, [location.hash])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  const validPriceRange =
    isValidPrice(minimumPrice) &&
    isValidPrice(maximumPrice) &&
    (minimumPrice === '' ||
      maximumPrice === '' ||
      Number(minimumPrice) <= Number(maximumPrice))
  const departmentUnavailable = department !== 'all' && !departmentCategory
  const query = {
    search: debouncedSearch || undefined,
    category: (departmentCategory?.slug ?? selectedCategory) || undefined,
    minPrice: minimumPrice || undefined,
    maxPrice: maximumPrice || undefined,
    size: selectedSize.trim() || undefined,
    color: selectedColor.trim() || undefined,
    availability: selectedAvailability || undefined,
    sort: apiSort[sortOrder],
    page,
    limit: 12,
  }
  const requestKey = JSON.stringify({ query, retryToken })

  useEffect(() => {
    if (categoriesLoading || departmentUnavailable || !validPriceRange) return undefined

    const controller = new AbortController()
    const request = JSON.parse(requestKey)
    getCatalogProducts(request.query, { signal: controller.signal })
      .then((result) => {
        setResponse({ key: requestKey, result, error: null })
      })
      .catch((requestError) => {
        if (requestError?.name === 'AbortError') return
        setResponse({
          key: requestKey,
          result: {
            items: [],
            pagination: { page: request.query.page, limit: 12, total: 0, totalPages: 0 },
          },
          error: requestError,
        })
      })

    return () => controller.abort()
  }, [categoriesLoading, departmentUnavailable, requestKey, validPriceRange])

  const responseIsCurrent = response.key === requestKey
  const result = responseIsCurrent && response.result
    ? response.result
    : {
        items: [],
        pagination: { page, limit: 12, total: 0, totalPages: 0 },
      }
  const error = responseIsCurrent ? response.error : null
  const loading =
    categoriesLoading ||
    (!departmentUnavailable && validPriceRange && !responseIsCurrent)

  const categoryOptions = categories.map((category) => ({
    value: category.slug,
    label: `${category.name}${category.productCount ? ` (${category.productCount})` : ''}`,
  }))
  const activeFilterCount =
    Number(Boolean(selectedCategory)) +
    Number(Boolean(selectedSize.trim())) +
    Number(Boolean(selectedColor.trim())) +
    Number(Boolean(selectedAvailability)) +
    Number(minimumPrice !== '' || maximumPrice !== '')
  const hasActiveFilters = activeFilterCount > 0 || Boolean(debouncedSearch)

  function clearFilters() {
    setSearchQuery('')
    setSelectedCategory('')
    setSelectedSize('')
    setSelectedColor('')
    setSelectedAvailability('')
    setMinimumPrice('')
    setMaximumPrice('')
    setPage(1)
  }

  function updateFilter(setter) {
    return (value) => {
      setter(value)
      setPage(1)
    }
  }

  function updateSortOrder(value) {
    const nextSearchParams = new URLSearchParams(searchParams)
    if (value === 'newest') {
      nextSearchParams.delete('sort')
    } else {
      nextSearchParams.set('sort', value)
    }
    setSearchParams(nextSearchParams, { replace: true })
    setPage(1)
  }

  const priceError = !isValidPrice(minimumPrice) || !isValidPrice(maximumPrice)
    ? 'Enter a price with no more than two decimal places.'
    : minimumPrice !== '' && maximumPrice !== '' && Number(minimumPrice) > Number(maximumPrice)
      ? 'Minimum price must not exceed maximum price.'
      : ''

  return (
    <section className="section-shell product-listing" aria-label="Product catalogue">
      <div className="listing-toolbar">
        <label className="catalog-search" htmlFor="catalog-search">
          <span className="sr-only">Search products by name or SKU</span>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            ref={searchInputRef}
            id="catalog-search"
            type="search"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value)
              setPage(1)
            }}
            placeholder="Search the live collection"
          />
        </label>
        <div className="listing-toolbar__controls">
          <p className="listing-result-count" aria-live="polite">
            {loading ? 'Loading pieces' : `${result.pagination.total} ${result.pagination.total === 1 ? 'piece' : 'pieces'}`}
          </p>
          <button
            className="filter-trigger"
            type="button"
            aria-expanded={mobileFiltersOpen}
            aria-controls="catalog-filters"
            onClick={() => setMobileFiltersOpen((isOpen) => !isOpen)}
          >
            Filter{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
          </button>
          <label className="sort-control">
            <span>Sort by</span>
            <select value={sortOrder} onChange={(event) => updateSortOrder(event.target.value)}>
              {sortOptions.map((option) => (
                <option value={option.value} key={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="catalogue-layout">
        {mobileFiltersOpen && (
          <button
            type="button"
            className="filters-backdrop"
            aria-label="Close filters"
            onClick={() => setMobileFiltersOpen(false)}
          />
        )}
        <aside
          className={`filters-panel${mobileFiltersOpen ? ' filters-panel--open' : ''}`}
          id="catalog-filters"
          aria-label="Filter products"
        >
          <div className="filters-panel__heading">
            <h2>Filter by</h2>
            <button
              className="filters-panel__close"
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
            >
              Close
            </button>
          </div>

          {department === 'all' && (
            <ChoiceGroup
              title="Category"
              name="catalog-category"
              options={categoryOptions}
              selectedValue={selectedCategory}
              onChange={updateFilter(setSelectedCategory)}
            />
          )}

          <fieldset className="filter-group filter-group--price">
            <legend>Price · {store.currency}</legend>
            <div className="price-range">
              <label>
                <span>Min</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={minimumPrice}
                  onChange={(event) => {
                    setMinimumPrice(event.target.value)
                    setPage(1)
                  }}
                  placeholder="0"
                />
              </label>
              <label>
                <span>Max</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={maximumPrice}
                  onChange={(event) => {
                    setMaximumPrice(event.target.value)
                    setPage(1)
                  }}
                  placeholder="No limit"
                />
              </label>
            </div>
            {priceError && <p className="catalogue-filter-error">{priceError}</p>}
          </fieldset>

          <TextFilter
            id="catalog-size"
            title="Size"
            placeholder="Enter size, e.g. M"
            value={selectedSize}
            onChange={updateFilter(setSelectedSize)}
          />
          <TextFilter
            id="catalog-color"
            title="Colour"
            placeholder="Enter colour, e.g. Oat"
            value={selectedColor}
            onChange={updateFilter(setSelectedColor)}
          />
          <ChoiceGroup
            title="Availability"
            name="catalog-availability"
            options={availabilityOptions}
            selectedValue={selectedAvailability}
            onChange={updateFilter(setSelectedAvailability)}
          />
          <button className="filters-clear" type="button" onClick={clearFilters}>
            Clear search and filters
          </button>
        </aside>

        <div className="catalogue-results" aria-live="polite">
          {departmentUnavailable ? (
            <CatalogMessage
              eyebrow="Collection not configured"
              title={`No live ${department} collection is configured yet.`}
              description="The database catalogue does not currently have an active category for this collection. Products are not guessed from demo data."
            />
          ) : loading ? (
            <div className="catalogue-loading-grid" role="status" aria-label="Loading products">
              {Array.from({ length: 6 }, (_, index) => (
                <div className="catalogue-product-skeleton" key={index}>
                  <span />
                  <i />
                  <i />
                </div>
              ))}
            </div>
          ) : error ? (
            <CatalogMessage
              eyebrow="Catalogue unavailable"
              title="We couldn’t load these pieces."
              description={error.message}
              role="alert"
              onRetry={() => setRetryToken((current) => current + 1)}
            />
          ) : result.items.length > 0 ? (
            <>
              <div className="catalog-product-grid">
                {result.items.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
              {result.pagination.totalPages > 1 && (
                <nav className="catalogue-pagination" aria-label="Product pages">
                  <button
                    className="button button--outline"
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((current) => current - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    Page {result.pagination.page} of {result.pagination.totalPages}
                  </span>
                  <button
                    className="button button--outline"
                    type="button"
                    disabled={page >= result.pagination.totalPages || loading}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          ) : (
            <CatalogMessage
              eyebrow={debouncedSearch
                ? 'No search matches'
                : hasActiveFilters
                  ? 'No filter matches'
                  : 'A considered beginning'}
              title={debouncedSearch
                ? 'No pieces match that search.'
                : hasActiveFilters
                  ? 'No pieces match these filters.'
                  : 'No published pieces yet.'}
              description={debouncedSearch
                ? 'Try another product name or SKU, or clear your filters.'
                : hasActiveFilters
                  ? 'Adjust your filters or clear them to see more of the collection.'
                  : `Published products will appear here when they are available in the ${store.storeName} catalogue.`}
              onRetry={hasActiveFilters ? clearFilters : undefined}
              retryLabel="Clear search and filters"
            />
          )}
        </div>
      </div>
      {mobileFiltersOpen && (
        <button
          className="filters-panel__done"
          type="button"
          onClick={() => setMobileFiltersOpen(false)}
        >
          Show {result.pagination.total} {result.pagination.total === 1 ? 'piece' : 'pieces'}
        </button>
      )}
    </section>
  )
}

export default ProductListing

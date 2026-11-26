import { useEffect, useState } from 'react'
import { CatalogApiError, getCatalogProduct } from '../services/catalogApi.js'

export function useCatalogProductsBySlugs(slugs) {
  const slugsKey = JSON.stringify([...new Set(slugs.filter(Boolean))])
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({
    key: '',
    products: [],
    unavailableSlugs: [],
    error: null,
  })
  const requestKey = JSON.stringify([slugsKey, retryToken])

  useEffect(() => {
    const requestedSlugs = JSON.parse(slugsKey)
    if (requestedSlugs.length === 0) return undefined

    const controller = new AbortController()

    Promise.all(
      requestedSlugs.map(async (slug) => {
        try {
          return { slug, product: await getCatalogProduct(slug, { signal: controller.signal }) }
        } catch (error) {
          if (error instanceof CatalogApiError && error.status === 404) {
            return { slug, product: null }
          }
          throw error
        }
      }),
    )
      .then((results) => {
        setResponse({
          key: requestKey,
          products: results.flatMap((result) => result.product ? [result.product] : []),
          unavailableSlugs: results
            .filter((result) => result.product === null)
            .map((result) => result.slug),
          error: null,
        })
      })
      .catch((error) => {
        if (error?.name === 'AbortError') return
        setResponse({
          key: requestKey,
          products: [],
          unavailableSlugs: [],
          error,
        })
      })

    return () => controller.abort()
  }, [requestKey, slugsKey])

  const currentResponse = response.key === requestKey
  return {
    products: currentResponse ? response.products : [],
    unavailableSlugs: currentResponse ? response.unavailableSlugs : [],
    loading: JSON.parse(slugsKey).length > 0 && !currentResponse,
    error: currentResponse ? response.error : null,
    retry: () => setRetryToken((current) => current + 1),
  }
}

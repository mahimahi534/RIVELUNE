import {
  getProductBySlug,
  listCategories,
  listProducts,
} from '../services/catalog.service.js'

export function createCatalogController(pool) {
  return {
    async getCategories(request, response) {
      const categories = await listCategories(pool, request.companyId)
      response.json({ categories })
    },

    async getProducts(request, response) {
      const { query } = response.locals.validatedRequest
      const result = await listProducts(pool, query, request.companyId)
      response.json(result)
    },

    async getProduct(request, response) {
      const { params } = response.locals.validatedRequest
      const product = await getProductBySlug(pool, params.slug, request.companyId)
      response.json({ product })
    },
  }
}

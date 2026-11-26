import { Router } from 'express'
import { createCatalogController } from '../controllers/catalog.controller.js'
import { validateRequest } from '../middleware/validateRequest.js'
import {
  categoryListSchema,
  productDetailSchema,
  productListSchema,
} from '../validators/catalog.schemas.js'

export function createCatalogRouter(pool, resolveStore) {
  const catalogRouter = Router()
  const controller = createCatalogController(pool)
  const storeContext = resolveStore ?? ((_request, _response, next) => next())

  catalogRouter.get(
    '/categories',
    storeContext,
    validateRequest(categoryListSchema),
    controller.getCategories,
  )
  catalogRouter.get(
    '/products',
    storeContext,
    validateRequest(productListSchema),
    controller.getProducts,
  )
  catalogRouter.get(
    '/products/:slug',
    storeContext,
    validateRequest(productDetailSchema),
    controller.getProduct,
  )

  return catalogRouter
}

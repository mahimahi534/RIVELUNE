import { Router } from 'express'
import { createHealthController } from '../controllers/health.controller.js'

export function createHealthRouter(databaseHealthCheck) {
  const healthRouter = Router()

  healthRouter.get('/health', createHealthController(databaseHealthCheck))
  return healthRouter
}

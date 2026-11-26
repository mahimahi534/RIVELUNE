import { checkDatabaseConnection } from '../config/database.js'

export function createHealthController(databaseHealthCheck = checkDatabaseConnection) {
  return async function getHealth(_request, response) {
    const databaseAvailable = await databaseHealthCheck()
    response.status(databaseAvailable ? 200 : 503).json({
      status: databaseAvailable ? 'ok' : 'degraded',
      service: 'rivelune-api',
      database: { status: databaseAvailable ? 'available' : 'unavailable' },
      timestamp: new Date().toISOString(),
    })
  }
}

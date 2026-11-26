import { closeDatabasePool } from '../config/database.js'
import { seedDevelopmentData } from './seedDevelopmentData.js'

try {
  const counts = await seedDevelopmentData()
  console.log(
    `Development seed complete or already present: ${counts.categories} categories, ${counts.products} products, ${counts.variants} variants.`,
  )
} catch (error) {
  const code = typeof error?.code === 'string' ? error.code : 'SEED_FAILED'
  console.error('Development seed failed. Check the environment and database availability.', {
    code,
  })
  process.exitCode = 1
} finally {
  await closeDatabasePool()
}

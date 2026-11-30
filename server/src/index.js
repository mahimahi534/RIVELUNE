import app from './app.js'
import { closeDatabasePool } from './config/database.js'
import { config } from './config/env.js'

const server = app.listen(config.port, config.host, () => {
  const protocol = config.environment === 'production' ? 'https' : 'http'
  console.log(`RIVELUNE API listening at ${protocol}://${config.host}:${config.port}`)
})

server.on('error', (error) => {
  console.error('Unable to start the RIVELUNE API server.', error)
  process.exitCode = 1
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async (error) => {
      try {
        await closeDatabasePool()
      } catch {
        console.error('Unable to close the PostgreSQL connection pool safely.')
        process.exitCode = 1
      }

      if (error) {
        console.error('Error while shutting down the RIVELUNE API server.')
        process.exitCode = 1
      } else {
        console.log('RIVELUNE API server stopped.')
      }
    })
  })
}

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import app from '../../api/[...path].js'

test('Vercel catch-all exports Express and preserves the incoming /api path', async () => {
  const server = createServer(app)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  try {
    const port = server.address().port
    const response = await fetch(`http://127.0.0.1:${port}/api/route-probe`)
    const payload = await response.json()

    assert.equal(response.status, 404)
    assert.equal(payload.error.code, 'NOT_FOUND')
    assert.match(payload.error.message, /GET \/api\/route-probe/)
    assert.equal(response.headers.get('content-type').includes('application/json'), true)
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
})

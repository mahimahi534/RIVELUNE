import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Writable } from 'node:stream'
import test from 'node:test'
import { createPrivatePaymentReceiptStorage } from '../src/services/privatePaymentReceiptStorage.js'

const credentials = {
  cloudName: 'rivelune-test',
  apiKey: 'test-api-key',
  apiSecret: 'test-api-secret',
}
const imageFixtures = [
  {
    mime: 'image/jpeg',
    ext: 'jpg',
    bytes: Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex'),
  },
  {
    mime: 'image/png',
    ext: 'png',
    bytes: Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489',
      'hex',
    ),
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    bytes: Buffer.from('5249464600000000574542505650382000000000', 'hex'),
  },
]
const signedDownloadUrl = 'https://api.cloudinary.com/v1_1/rivelune-test/image/download?signature=private-token'

function createMockClient({
  uploadError = null,
  uploadResponse,
  destroyError = null,
  destroyResponse = { result: 'ok' },
  signedUrl = signedDownloadUrl,
  signedUrlError = null,
  resourceResponse,
} = {}) {
  const calls = { uploads: [], destroys: [], downloads: [], resources: [], signatures: [] }
  const client = {
    config() {},
    api: {
      async resource(...args) {
        calls.resources.push(args)
        if (typeof resourceResponse === 'function') return resourceResponse(...args)
        if (resourceResponse) return resourceResponse
        return {
          public_id: args[0],
          resource_type: args[1].resource_type,
          type: args[1].type,
          format: 'png',
          bytes: imageFixtures[1].bytes.length,
        }
      },
    },
    uploader: {
      upload_stream(options, callback) {
        calls.uploads.push(options)
        const defaultResult = {
          public_id: `${options.folder}/${options.public_id}`,
          resource_type: options.resource_type,
          type: options.type,
        }
        const result = typeof uploadResponse === 'function'
          ? uploadResponse(options)
          : uploadResponse ?? defaultResult
        return new Writable({
          write(_chunk, _encoding, done) {
            done()
          },
          final(done) {
            callback(uploadError, uploadError ? undefined : result)
            done()
          },
        })
      },
      async destroy(...args) {
        calls.destroys.push(args)
        if (destroyError) throw destroyError
        return destroyResponse
      },
    },
    utils: {
      api_sign_request(params, secret) {
        calls.signatures.push({ params, secret })
        return createHash('sha1').update(JSON.stringify(params) + secret).digest('hex')
      },
      private_download_url(...args) {
        calls.downloads.push(args)
        if (signedUrlError) throw signedUrlError
        return signedUrl
      },
    },
  }
  return { client, calls }
}

function createStorage(client, options = {}) {
  return createPrivatePaymentReceiptStorage({
    client,
    credentials,
    ...options,
  })
}

function receiptFile(fixture, overrides = {}) {
  return {
    buffer: fixture.bytes,
    size: fixture.bytes.length,
    mimetype: fixture.mime,
    originalname: '..\\transfer.png',
    ...overrides,
  }
}

test('uploads valid JPEG, PNG, and WebP files as authenticated assets in the dedicated folder', async () => {
  for (const fixture of imageFixtures) {
    const { client, calls } = createMockClient()
    const storage = createStorage(client)
    const saved = await storage.save(receiptFile(fixture))

    assert.match(
      saved.storageKey,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/,
    )
    assert.ok(saved.storageKey.endsWith(`.${fixture.ext}`))
    assert.equal(saved.contentType, fixture.mime)
    assert.equal(saved.sizeBytes, fixture.bytes.length)
    assert.equal(saved.originalFilename, 'transfer.png')
    assert.equal(
      saved.sha256,
      createHash('sha256').update(fixture.bytes).digest('hex'),
    )
    assert.equal(calls.uploads.length, 1)
    assert.deepEqual(calls.uploads[0], {
      folder: 'rivelune/payment-receipts',
      public_id: saved.storageKey.slice(0, -fixture.ext.length - 1),
      resource_type: 'image',
      type: 'authenticated',
      allowed_formats: ['jpg', 'png', 'webp'],
      overwrite: false,
      unique_filename: false,
      use_filename: false,
      flags: 'strip_profile',
    })
    assert.equal('url' in saved, false)
  }
})

test('rejects invalid MIME, signature mismatches, empty files, and oversized files before uploading', async () => {
  const { client, calls } = createMockClient()
  const storage = createStorage(client)
  const png = imageFixtures[1]

  for (const file of [
    receiptFile(png, { mimetype: 'text/plain' }),
    receiptFile(png, { mimetype: 'image/jpeg' }),
    receiptFile(png, { buffer: Buffer.from('not an image'), size: 12, mimetype: 'image/png' }),
    receiptFile(png, { buffer: Buffer.alloc(0), size: 0 }),
    receiptFile(png, { buffer: Buffer.alloc(5 * 1024 * 1024 + 1), size: 5 * 1024 * 1024 + 1 }),
    receiptFile(png, { size: png.bytes.length + 1 }),
  ]) {
    await assert.rejects(storage.save(file), {
      statusCode: 400,
      code: 'INVALID_PAYMENT_RECEIPT',
    })
  }
  assert.equal(calls.uploads.length, 0)
})

test('returns only private metadata and uses a short-lived authenticated download URL server-side', async () => {
  const { client, calls } = createMockClient()
  const content = Buffer.from('private receipt bytes')
  let fetchedUrl
  const storage = createStorage(client, {
    fetchRequest: async (url, options) => {
      fetchedUrl = url
      assert.equal(options.redirect, 'error')
      return new Response(content, { status: 200 })
    },
  })
  const saved = await storage.save(receiptFile(imageFixtures[1]))
  const result = await storage.read(saved.storageKey)

  assert.ok(Buffer.isBuffer(result))
  assert.deepEqual(result, content)
  assert.equal(fetchedUrl, signedDownloadUrl)
  const [publicId, format, downloadOptions] = calls.downloads[0]
  assert.equal(publicId, `rivelune/payment-receipts/${saved.storageKey.slice(0, -4)}`)
  assert.equal(format, 'png')
  assert.equal(downloadOptions.type, 'authenticated')
  assert.equal(downloadOptions.resource_type, 'image')
  assert.ok(downloadOptions.expires_at > Math.floor(Date.now() / 1000))
  assert.ok(downloadOptions.expires_at <= Math.floor(Date.now() / 1000) + 300)
  assert.deepEqual(Object.keys(saved).sort(), [
    'contentType',
    'originalFilename',
    'sha256',
    'sizeBytes',
    'storageKey',
  ])
})

test('rejects malformed or non-v4 storage keys without signing a URL', async () => {
  const { client, calls } = createMockClient()
  const storage = createStorage(client)
  for (const key of [
    '../receipt.png',
    '123e4567-e89b-12d3-a456-426614174000.png',
    '123e4567-e89b-42d3-a456-426614174000.pdf',
    '123e4567-e89b-42d3-a456-426614174000.png/other',
    null,
  ]) {
    await assert.rejects(storage.read(key), { code: 'PAYMENT_RECEIPT_NOT_FOUND' })
  }
  assert.equal(calls.downloads.length, 0)
})

test('maps missing receipts separately from provider failures', async () => {
  const { client } = createMockClient()
  const storage = createStorage(client, {
    fetchRequest: async () => new Response('not found', { status: 404 }),
  })
  await assert.rejects(
    storage.read('123e4567-e89b-42d3-a456-426614174000.png'),
    { statusCode: 404, code: 'PAYMENT_RECEIPT_NOT_FOUND' },
  )

  const unavailableStorage = createStorage(createMockClient().client, {
    fetchRequest: async () => new Response('provider error', { status: 503 }),
  })
  await assert.rejects(
    unavailableStorage.read('123e4567-e89b-42d3-a456-426614174000.png'),
    { statusCode: 502, code: 'PAYMENT_RECEIPT_STORAGE_PROVIDER_ERROR' },
  )
})

test('deletes only validated authenticated receipt assets and treats missing assets idempotently', async () => {
  const { client, calls } = createMockClient({ destroyResponse: { result: 'not found' } })
  const storage = createStorage(client)
  const key = '123e4567-e89b-42d3-a456-426614174000.webp'
  await storage.delete(key)
  assert.deepEqual(calls.destroys[0], [
    'rivelune/payment-receipts/123e4567-e89b-42d3-a456-426614174000',
    { resource_type: 'image', type: 'authenticated', invalidate: true },
  ])
})

test('issues payment-bound signed upload authorization and verifies the uploaded private asset', async () => {
  const { client, calls } = createMockClient()
  const storage = createStorage(client, {
    fetchRequest: async () => new Response(imageFixtures[1].bytes, { status: 200 }),
  })
  const authorization = storage.createUploadAuthorization('8')
  assert.equal(authorization.type, 'authenticated')
  assert.equal(authorization.resourceType, 'image')
  assert.equal(authorization.apiKey, credentials.apiKey)
  assert.equal(authorization.context.split('|')[0], 'payment_id=8')
  assert.equal(authorization.publicId.startsWith('rivelune/payment-receipts/'), true)
  assert.equal(JSON.stringify(authorization).includes(credentials.apiSecret), false)
  assert.equal(calls.signatures[0].secret, credentials.apiSecret)
  assert.equal(calls.signatures[0].params.type, 'authenticated')
  assert.equal(calls.signatures[0].params.allowed_formats, 'jpg,png,webp')

  const saved = await storage.saveUploaded({
    ...authorization,
    originalFilename: '..\\transfer.png',
  }, '8')
  assert.equal(
    saved.storageKey,
    `${authorization.publicId.slice('rivelune/payment-receipts/'.length)}.png`,
  )
  assert.equal(saved.contentType, 'image/png')
  assert.equal(saved.sizeBytes, imageFixtures[1].bytes.length)
  assert.equal(
    saved.sha256,
    createHash('sha256').update(imageFixtures[1].bytes).digest('hex'),
  )
  assert.equal(saved.originalFilename, 'transfer.png')
  assert.deepEqual(calls.resources[0], [
    authorization.publicId,
    { resource_type: 'image', type: 'authenticated' },
  ])
})

test('rejects forged, stale, and payment-mismatched direct upload authorizations', async () => {
  const { client, calls } = createMockClient()
  const storage = createStorage(client)
  const authorization = storage.createUploadAuthorization('8')

  await assert.rejects(
    storage.saveUploaded({ ...authorization, signature: '0'.repeat(40) }, '8'),
    { code: 'INVALID_PAYMENT_RECEIPT' },
  )
  await assert.rejects(
    storage.saveUploaded({ ...authorization, timestamp: authorization.timestamp - 301 }, '8'),
    { code: 'INVALID_PAYMENT_RECEIPT' },
  )
  await assert.rejects(storage.saveUploaded(authorization, '9'), {
    code: 'INVALID_PAYMENT_RECEIPT',
  })
  assert.equal(calls.resources.length, 0)
})

test('attempts to remove an asset after a save response failure without exposing provider details', async () => {
  const { client, calls } = createMockClient({
    uploadResponse: (options) => ({
      public_id: `${options.folder}/${options.public_id}`,
      resource_type: 'raw',
      type: 'authenticated',
    }),
    destroyError: new Error('cleanup includes secret-value'),
  })
  const storage = createStorage(client)
  const originalError = console.error
  let logs = ''
  console.error = (...values) => { logs += JSON.stringify(values) }

  try {
    await assert.rejects(
      storage.save(receiptFile(imageFixtures[0])),
      { code: 'PAYMENT_RECEIPT_STORAGE_PROVIDER_ERROR' },
    )
  } finally {
    console.error = originalError
  }
  assert.equal(calls.destroys.length, 1)
  assert.deepEqual(calls.destroys[0][1], {
    resource_type: 'image',
    type: 'authenticated',
    invalidate: true,
  })
  assert.doesNotMatch(logs, /secret-value|upload failed|cleanup includes/)
  assert.match(logs, /upload-cleanup/)
})

test('sanitizes network failures and does not expose a signed URL in errors or logs', async () => {
  const networkError = Object.assign(
    new Error(`Request failed for ${signedDownloadUrl}`),
    { code: 'ECONNRESET' },
  )
  const { client } = createMockClient()
  const storage = createStorage(client, {
    fetchRequest: async () => { throw networkError },
  })
  const originalError = console.error
  let logs = ''
  console.error = (...values) => { logs += JSON.stringify(values) }

  try {
    await assert.rejects(
      storage.read('123e4567-e89b-42d3-a456-426614174000.jpg'),
      (error) => error.statusCode === 502 &&
        error.code === 'PAYMENT_RECEIPT_STORAGE_NETWORK_ERROR' &&
        !error.message.includes(signedDownloadUrl),
    )
  } finally {
    console.error = originalError
  }
  assert.doesNotMatch(logs, /private-token|Request failed/)
  assert.match(logs, /read/)
  assert.match(logs, /ECONNRESET/)
})

test('fails safely when Cloudinary is not configured', async () => {
  const { client } = createMockClient()
  const storage = createPrivatePaymentReceiptStorage({
    client,
    credentials: null,
  })
  await assert.rejects(
    storage.save(receiptFile(imageFixtures[2])),
    { statusCode: 503, code: 'PAYMENT_RECEIPT_STORAGE_UNAVAILABLE' },
  )
})

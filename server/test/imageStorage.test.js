import assert from 'node:assert/strict'
import test from 'node:test'
import { Writable } from 'node:stream'
import { createCloudinaryImageStorage } from '../src/services/cloudinaryImageStorage.js'

test('Cloudinary storage fails safely when credentials are not configured', async () => {
  const storage = createCloudinaryImageStorage({
    client: { config() {} },
    credentials: null,
  })

  assert.deepEqual(
    {
      cloudNamePresent: storage.getConfigurationDiagnostic().cloudNamePresent,
      apiKeyPresent: storage.getConfigurationDiagnostic().apiKeyPresent,
      apiSecretPresent: storage.getConfigurationDiagnostic().apiSecretPresent,
      sdkInitialized: storage.getConfigurationDiagnostic().sdkInitialized,
    },
    {
      cloudNamePresent: false,
      apiKeyPresent: false,
      apiSecretPresent: false,
      sdkInitialized: false,
    },
  )
  await assert.rejects(
    storage.upload({ buffer: Buffer.from('image') }, '12'),
    (error) => error.statusCode === 503 &&
      error.code === 'IMAGE_STORAGE_UNAVAILABLE' &&
      !error.message.includes('credential'),
  )
})

test('Cloudinary client receives server credentials using the SDK option names', () => {
  let cloudinaryOptions
  createCloudinaryImageStorage({
    client: {
      config(options) {
        cloudinaryOptions = options
      },
    },
    credentials: {
      cloudName: 'store-cloud',
      apiKey: 'private-key',
      apiSecret: 'private-secret',
    },
  })

  assert.deepEqual(cloudinaryOptions, {
    cloud_name: 'store-cloud',
    api_key: 'private-key',
    api_secret: 'private-secret',
    secure: true,
  })
  const diagnostic = createCloudinaryImageStorage({
    client: { config() {} },
    credentials: {
      cloudName: 'store-cloud',
      apiKey: 'private-key',
      apiSecret: 'private-secret',
    },
  }).getConfigurationDiagnostic()
  assert.equal(diagnostic.cloudNamePresent, true)
  assert.equal(diagnostic.apiKeyPresent, true)
  assert.equal(diagnostic.apiSecretPresent, true)
  assert.equal(diagnostic.sdkInitialized, true)
  assert.equal(diagnostic.authenticationErrorCode, null)
  assert.doesNotMatch(JSON.stringify(diagnostic), /private-secret|private-key/)
})

test('Cloudinary live authentication check calls only the read-only ping endpoint', async () => {
  let pingCalls = 0
  const storage = createCloudinaryImageStorage({
    client: {
      config() {},
      api: {
        async ping() {
          pingCalls += 1
          return { status: 'ok' }
        },
      },
    },
    credentials: {
      cloudName: 'test-cloud',
      apiKey: 'private-test-api-key',
      apiSecret: 'private-test-api-secret',
    },
  })

  const result = await storage.checkAuthentication()
  assert.equal(pingCalls, 1)
  assert.equal(result.status, 'success')
  assert.match(result.checkedAt, /^\d{4}-\d{2}-\d{2}T/)
  assert.equal(storage.getConfigurationDiagnostic().authenticationVerified, true)
  assert.doesNotMatch(
    JSON.stringify(storage.getConfigurationDiagnostic()),
    /private-test-api-key|private-test-api-secret/,
  )
})

test('Cloudinary live authentication check distinguishes invalid credentials and network errors', async () => {
  for (const [error, expectedStatus] of [
    [Object.assign(new Error('Invalid API key and private-test-api-secret'), { http_code: 401 }), 'invalid_credentials'],
    [Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' }), 'network_error'],
  ]) {
    const storage = createCloudinaryImageStorage({
      client: {
        config() {},
        api: { async ping() { throw error } },
      },
      credentials: {
        cloudName: 'test-cloud',
        apiKey: 'private-test-api-key',
        apiSecret: 'private-test-api-secret',
      },
    })
    const originalError = console.error
    let logOutput = ''
    console.error = (...values) => { logOutput += JSON.stringify(values) }

    try {
      const result = await storage.checkAuthentication()
      assert.equal(result.status, expectedStatus)
      assert.equal(storage.getConfigurationDiagnostic().authenticationVerified, false)
      assert.doesNotMatch(
        JSON.stringify([result, storage.getConfigurationDiagnostic(), logOutput]),
        /private-test-api-key|private-test-api-secret/,
      )
    } finally {
      console.error = originalError
    }
  }
})

test('Cloudinary live authentication check reports configuration errors without calling Cloudinary', async () => {
  let pingCalls = 0
  const storage = createCloudinaryImageStorage({
    client: {
      config() {},
      api: { async ping() { pingCalls += 1; return { status: 'ok' } } },
    },
    credentials: null,
  })

  const result = await storage.checkAuthentication()
  assert.equal(result.status, 'configuration_error')
  assert.equal(pingCalls, 0)
})

test('Cloudinary storage rejects file content that is not an allowed image signature', async () => {
  const storage = createCloudinaryImageStorage({
    client: { config() {} },
    credentials: { cloudName: 'test', apiKey: 'key', apiSecret: 'secret' },
  })

  await assert.rejects(
    storage.upload({
      buffer: Buffer.from('not an image'),
      mimetype: 'image/png',
      size: 12,
    }, '12'),
    (error) => error.statusCode === 400 && error.code === 'INVALID_IMAGE_FILE',
  )
})

test('product image references must belong to the same configured Cloudinary product folder', () => {
  const storage = createCloudinaryImageStorage({
    client: { config() {} },
    credentials: { cloudName: 'rivelune-test', apiKey: 'key', apiSecret: 'secret' },
  })
  const imageId = '123e4567-e89b-12d3-a456-426614174000'

  assert.equal(
    storage.isProductImageReference(
      `https://res.cloudinary.com/rivelune-test/image/upload/v123/rivelune/products/12/${imageId}.jpg`,
      '12',
    ),
    true,
  )
  assert.equal(
    storage.isProductImageReference(
      `https://res.cloudinary.com/rivelune-test/image/upload/rivelune/products/13/${imageId}.jpg`,
      '12',
    ),
    false,
  )
  assert.equal(
    storage.isProductImageReference(`https://images.example.com/${imageId}.jpg`, '12'),
    false,
  )
})

test('Cloudinary upload errors are diagnosed without logging provider messages or secrets', async () => {
  const providerError = Object.assign(
    new Error('Invalid Signature with exposed-secret-token'),
    { http_code: 401, code: 'ECONNRESET' },
  )
  const client = {
    config() {},
    uploader: {
      upload_stream(_options, callback) {
        queueMicrotask(() => callback(providerError))
        return new Writable({ write(_chunk, _encoding, done) { done() } })
      },
    },
  }
  const storage = createCloudinaryImageStorage({
    client,
    credentials: { cloudName: 'test', apiKey: 'key', apiSecret: 'exposed-secret-token' },
    detectFileType: async () => ({ mime: 'image/png', ext: 'png' }),
  })
  const originalError = console.error
  let logOutput = ''
  console.error = (...values) => { logOutput += JSON.stringify(values) }

  try {
    await assert.rejects(
      storage.upload({
        buffer: Buffer.from('fake image'),
        mimetype: 'image/png',
        size: 10,
      }, '12'),
      (error) => error.statusCode === 503 && error.code === 'IMAGE_STORAGE_AUTH_FAILED',
    )
  } finally {
    console.error = originalError
  }

  assert.doesNotMatch(logOutput, /exposed-secret-token|Invalid Signature/)
  assert.match(logOutput, /providerStatus.*401/)
  assert.match(logOutput, /networkCode.*ECONNRESET/)
  assert.match(logOutput, /authenticationFailure.*invalid-signature/)
  assert.deepEqual(storage.getConfigurationDiagnostic().authenticationErrorCode, 401)
  assert.equal(
    storage.getConfigurationDiagnostic().authenticationFailure,
    'invalid-signature',
  )
})

test('Cloudinary network failures are distinct from invalid credentials and file errors', async () => {
  const client = {
    config() {},
    uploader: {
      upload_stream(_options, callback) {
        queueMicrotask(() => callback(Object.assign(new Error('Connection reset'), {
          code: 'ECONNRESET',
        })))
        return new Writable({ write(_chunk, _encoding, done) { done() } })
      },
    },
  }
  const storage = createCloudinaryImageStorage({
    client,
    credentials: { cloudName: 'test', apiKey: 'key', apiSecret: 'secret' },
    detectFileType: async () => ({ mime: 'image/png', ext: 'png' }),
  })
  const originalError = console.error
  console.error = () => {}

  try {
    await assert.rejects(
      storage.upload({
        buffer: Buffer.from('fake image'),
        mimetype: 'image/png',
        size: 10,
      }, '12'),
      (error) => error.statusCode === 502 &&
        error.code === 'IMAGE_PROVIDER_NETWORK_ERROR' &&
        /could not be reached/i.test(error.message),
    )
  } finally {
    console.error = originalError
  }
})

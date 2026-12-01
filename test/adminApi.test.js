import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AdminApiError,
  adminApi,
  getAdminImageUploadErrorMessage,
  getCloudinaryDiagnostics,
  runCloudinaryAuthenticationCheck,
  uploadAdminImage,
  uploadAdminImageDirect,
} from '../src/services/adminApi.js'

test('admin API includes same-origin cookies and the CSRF header', async () => {
  const previousFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return {
      ok: true,
      status: 200,
      async json() {
        return { admin: { id: '1' } }
      },
    }
  }

  try {
    const result = await adminApi('/admin/auth/me', {
      method: 'PATCH',
      body: { active: true },
      csrfToken: 'csrf-token',
    })
    assert.deepEqual(result, { admin: { id: '1' } })
    assert.equal(request.url, '/api/admin/auth/me')
    assert.equal(request.options.credentials, 'include')
    assert.equal(request.options.headers['X-CSRF-Token'], 'csrf-token')
    assert.equal(request.options.body, JSON.stringify({ active: true }))
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('Cloudinary dashboard diagnostics use the authenticated admin API client', async () => {
  const previousFetch = globalThis.fetch
  let request
  const diagnostic = {
    cloudNamePresent: true,
    apiKeyPresent: true,
    apiSecretPresent: true,
    sdkInitialized: true,
    authenticationErrorCode: null,
    authenticationFailure: null,
    serverEnvFileLoaded: true,
    serverEnvVariablesPresent: {
      CLOUDINARY_CLOUD_NAME: true,
      CLOUDINARY_API_KEY: true,
      CLOUDINARY_API_SECRET: true,
    },
    processEnvironmentOverrides: [],
    authenticationVerified: false,
    liveAuthenticationCheck: {
      status: 'not_performed',
      checkedAt: null,
      message: 'A live authentication check has not been performed.',
    },
  }
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return {
      ok: true,
      status: 200,
      async json() {
        return { diagnostic }
      },
    }
  }

  try {
    assert.deepEqual(await getCloudinaryDiagnostics(), diagnostic)
    assert.equal(request.url, '/api/admin/diagnostics/cloudinary')
    assert.equal(request.options.credentials, 'include')
    assert.equal(request.options.method, 'GET')
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('Cloudinary live authentication helper sends an authenticated CSRF-protected POST', async () => {
  const previousFetch = globalThis.fetch
  let request
  const check = {
    status: 'success',
    checkedAt: new Date().toISOString(),
    message: 'Cloudinary authentication succeeded.',
  }
  const diagnostic = {
    authenticationVerified: true,
    liveAuthenticationCheck: check,
  }
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return {
      ok: true,
      status: 200,
      async json() {
        return { check, diagnostic }
      },
    }
  }

  try {
    const result = await runCloudinaryAuthenticationCheck({ csrfToken: 'csrf-token' })
    assert.deepEqual(result, { check, diagnostic })
    assert.equal(request.url, '/api/admin/diagnostics/cloudinary/authentication-check')
    assert.equal(request.options.method, 'POST')
    assert.equal(request.options.credentials, 'include')
    assert.equal(request.options.headers['X-CSRF-Token'], 'csrf-token')
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('Cloudinary dashboard diagnostics reject malformed responses', async () => {
  const previousFetch = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { diagnostic: { cloudNamePresent: true } }
    },
  })

  try {
    await assert.rejects(
      getCloudinaryDiagnostics(),
      (error) => error instanceof AdminApiError && error.code === 'INVALID_RESPONSE',
    )
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('admin API reports HTTP and malformed response errors', async () => {
  const previousFetch = globalThis.fetch
  try {
    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      async json() {
        return { error: { code: 'ADMIN_AUTH_REQUIRED', message: 'Sign in required.' } }
      },
    })
    await assert.rejects(
      adminApi('/admin/auth/me'),
      (error) => error instanceof AdminApiError &&
        error.status === 401 &&
        error.code === 'ADMIN_AUTH_REQUIRED',
    )

    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        throw new Error('invalid JSON')
      },
    })
    await assert.rejects(
      adminApi('/admin/auth/me'),
      (error) => error instanceof AdminApiError && error.code === 'INVALID_RESPONSE',
    )
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('admin image upload sends a cookie-authenticated multipart request and reports progress', async () => {
  const events = []
  const request = {
    upload: {
      addEventListener(name, callback) {
        events.push([`upload:${name}`, callback])
      },
    },
    addEventListener(name, callback) {
      events.push([name, callback])
    },
    open(method, url) {
      this.method = method
      this.url = url
    },
    setRequestHeader(name, value) {
      this.headers = { ...this.headers, [name]: value }
    },
    send(body) {
      this.body = body
      const progress = events.find(([name]) => name === 'upload:progress')[1]
      progress({ lengthComputable: true, loaded: 50, total: 100 })
      this.status = 201
      this.responseText = JSON.stringify({ image: { id: '21' } })
      events.find(([name]) => name === 'load')[1]()
    },
  }
  const progressValues = []
  const file = new Blob(['image bytes'], { type: 'image/png' })
  Object.defineProperty(file, 'name', { value: 'sample.png' })
  const result = await uploadAdminImage('/admin/products/10/images/upload', {
    file,
    altText: 'Sample image',
    csrfToken: 'csrf-token',
    onProgress: (progress) => progressValues.push(progress),
    xhrFactory: () => request,
  })

  assert.deepEqual(result, { image: { id: '21' } })
  assert.equal(request.method, 'POST')
  assert.equal(request.url, '/api/admin/products/10/images/upload')
  assert.equal(request.withCredentials, true)
  assert.equal(request.headers.Accept, 'application/json')
  assert.equal(request.headers['X-CSRF-Token'], 'csrf-token')
  assert.equal(request.headers['Content-Type'], undefined)
  assert.deepEqual(progressValues, [50])
  assert.equal(request.body.get('image').name, 'sample.png')
  assert.equal(request.body.get('altText'), 'Sample image')
})

test('admin image upload returns safe HTTP errors', async () => {
  const request = {
    upload: { addEventListener() {} },
    addEventListener(name, callback) {
      if (name === 'load') this.load = callback
    },
    open() {},
    setRequestHeader() {},
    send() {
      this.status = 413
      this.responseText = JSON.stringify({
        error: { code: 'IMAGE_TOO_LARGE', message: 'Product images must be 5 MB or smaller.' },
      })
      this.load()
    },
  }
  const file = new Blob(['image bytes'], { type: 'image/png' })
  Object.defineProperty(file, 'name', { value: 'large.png' })

  await assert.rejects(
    uploadAdminImage('/admin/products/10/images/upload', {
      file,
      xhrFactory: () => request,
    }),
    (error) => error instanceof AdminApiError &&
      error.status === 413 &&
      error.code === 'IMAGE_TOO_LARGE',
  )
})

test('admin image upload errors explain session, permission, config, provider, and network failures', () => {
  assert.match(
    getAdminImageUploadErrorMessage(new AdminApiError('Unauthorized.', {
      status: 401,
      code: 'ADMIN_AUTH_REQUIRED',
    })),
    /session has expired/i,
  )
  assert.match(
    getAdminImageUploadErrorMessage(new AdminApiError('Forbidden.', {
      status: 403,
      code: 'CSRF_VALIDATION_FAILED',
    })),
    /could not be verified/i,
  )
  assert.match(
    getAdminImageUploadErrorMessage(new AdminApiError('Unavailable.', {
      status: 503,
      code: 'IMAGE_STORAGE_UNAVAILABLE',
    })),
    /not configured/i,
  )
  assert.match(
    getAdminImageUploadErrorMessage(new AdminApiError('Unavailable.', {
      status: 503,
      code: 'IMAGE_STORAGE_AUTH_FAILED',
    })),
    /Cloudinary rejected the server credentials/i,
  )
  assert.match(
    getAdminImageUploadErrorMessage(new AdminApiError('Network error.', {
      code: 'NETWORK_ERROR',
    })),
    /check your connection/i,
  )
  assert.match(
    getAdminImageUploadErrorMessage(new AdminApiError('Provider network error.', {
      status: 502,
      code: 'IMAGE_PROVIDER_NETWORK_ERROR',
    })),
    /server could not reach Cloudinary/i,
  )
})

test('admin image upload reports network failures without hiding their category', async () => {
  const request = {
    upload: { addEventListener() {} },
    addEventListener(name, callback) {
      if (name === 'error') this.error = callback
    },
    open() {},
    setRequestHeader() {},
    send() {
      this.error()
    },
  }
  const file = new Blob(['image bytes'], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: 'sample.jpg' })

  await assert.rejects(
    uploadAdminImage('/admin/products/10/images/upload', {
      file,
      xhrFactory: () => request,
    }),
    (error) => error instanceof AdminApiError &&
      error.code === 'NETWORK_ERROR' &&
      /could not be reached/i.test(error.message),
  )
})

test('direct product image upload uses scoped auth, sends progress to Cloudinary, and finalizes metadata', async () => {
  const upload = {
    cloudName: 'rivelune-test',
    apiKey: 'public-api-key',
    publicId: 'rivelune/products/10/123e4567-e89b-42d3-a456-426614174000',
    folder: 'rivelune/products/10',
    timestamp: 1800000000,
    signature: 'a'.repeat(40),
    context: 'company_id=1|target=product:10|upload_token=123e4567-e89b-42d3-a456-426614174000',
    type: 'upload',
    allowedFormats: ['jpg', 'png', 'webp'],
    overwrite: false,
    uniqueFilename: false,
    useFilename: false,
  }
  const apiRequests = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    apiRequests.push({ url: String(url), options })
    if (String(url).endsWith('/images/upload-authorization')) {
      return new Response(JSON.stringify({ upload }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    assert.ok(String(url).endsWith('/images/upload-complete'))
    assert.equal(options.headers['X-CSRF-Token'], 'csrf-token')
    assert.deepEqual(JSON.parse(options.body), {
      altText: 'Sample image',
      colorId: '4',
      uploadedImage: {
        publicId: upload.publicId,
        timestamp: upload.timestamp,
        signature: upload.signature,
        context: upload.context,
      },
    })
    return new Response(JSON.stringify({ image: { id: '21' } }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const uploadEvents = new Map()
  const requestEvents = new Map()
  let cloudinaryRequest
  const xhr = {
    upload: {
      addEventListener(name, callback) {
        uploadEvents.set(name, callback)
      },
    },
    addEventListener(name, callback) {
      requestEvents.set(name, callback)
    },
    open(method, url) {
      this.method = method
      this.url = url
    },
    send(body) {
      cloudinaryRequest = { method: this.method, url: this.url, body }
      uploadEvents.get('progress')({ lengthComputable: true, loaded: 100, total: 100 })
      this.status = 200
      requestEvents.get('load')()
    },
  }
  const file = new Blob(['image bytes'], { type: 'image/png' })
  Object.defineProperty(file, 'name', { value: 'sample.png' })
  const progressValues = []

  try {
    const result = await uploadAdminImageDirect('/admin/products/10/images/upload', {
      file,
      altText: 'Sample image',
      colorId: '4',
      csrfToken: 'csrf-token',
      onProgress: (progress) => progressValues.push(progress),
      xhrFactory: () => xhr,
    })
    assert.deepEqual(result, { image: { id: '21' } })
  } finally {
    globalThis.fetch = previousFetch
  }

  assert.equal(apiRequests.length, 2)
  assert.equal(cloudinaryRequest.method, 'POST')
  assert.match(cloudinaryRequest.url, /api\.cloudinary\.com\/v1_1\/rivelune-test\/image\/upload$/)
  assert.equal(cloudinaryRequest.body.get('api_key'), upload.apiKey)
  assert.equal(cloudinaryRequest.body.get('type'), 'upload')
  assert.equal(cloudinaryRequest.body.get('public_id'), upload.publicId.split('/').pop())
  assert.equal(cloudinaryRequest.body.has('api_secret'), false)
  assert.deepEqual(progressValues, [100])
})

test('direct brand image upload uses the company brand authorization and completion routes', async () => {
  const upload = {
    cloudName: 'rivelune-test',
    apiKey: 'public-api-key',
    publicId: 'rivelune/companies/7/123e4567-e89b-42d3-a456-426614174000',
    folder: 'rivelune/companies/7',
    timestamp: 1800000000,
    signature: 'a'.repeat(40),
    context: 'company_id=7|target=brand:logo|upload_token=123e4567-e89b-42d3-a456-426614174000',
    type: 'upload',
    allowedFormats: ['jpg', 'png', 'webp'],
    overwrite: false,
    uniqueFilename: false,
    useFilename: false,
  }
  const apiPaths = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    apiPaths.push(String(url))
    if (apiPaths.length === 1) {
      assert.deepEqual(JSON.parse(options.body), { brandType: 'logo' })
      return new Response(JSON.stringify({ upload }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    assert.ok(String(url).endsWith('/brand-image/upload-complete'))
    assert.deepEqual(JSON.parse(options.body), {
      brandType: 'logo',
      uploadedImage: {
        publicId: upload.publicId,
        timestamp: upload.timestamp,
        signature: upload.signature,
        context: upload.context,
      },
    })
    return new Response(JSON.stringify({ company: { logoUrl: 'https://res.cloudinary.com/test/logo.png' } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const xhrEvents = new Map()
  const xhr = {
    upload: { addEventListener() {} },
    addEventListener(name, callback) { xhrEvents.set(name, callback) },
    open(_method, url) { this.url = url },
    send() {
      this.status = 200
      xhrEvents.get('load')()
    },
  }
  const file = new Blob(['image bytes'], { type: 'image/png' })
  Object.defineProperty(file, 'name', { value: 'logo.png' })

  try {
    const result = await uploadAdminImageDirect('/admin/company/brand-image', {
      file,
      brandType: 'logo',
      csrfToken: 'csrf-token',
      xhrFactory: () => xhr,
    })
    assert.equal(result.company.logoUrl, 'https://res.cloudinary.com/test/logo.png')
  } finally {
    globalThis.fetch = previousFetch
  }

  assert.ok(apiPaths[0].endsWith('/brand-image/upload-authorization'))
  assert.ok(apiPaths[1].endsWith('/brand-image/upload-complete'))
  assert.match(xhr.url, /api\.cloudinary\.com\/v1_1\/rivelune-test\/image\/upload$/)
})

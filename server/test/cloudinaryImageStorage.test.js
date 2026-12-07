import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { createCloudinaryImageStorage } from '../src/services/cloudinaryImageStorage.js'

const credentials = {
  cloudName: 'rivelune-test',
  apiKey: 'test-api-key',
  apiSecret: 'test-api-secret',
}
const png = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489',
  'hex',
)

function createStorage({ resource, fetchRequest } = {}) {
  const calls = { signatures: [], resources: [], deletes: [], downloads: [] }
  const client = {
    config() {},
    api: {
      async resource(...args) {
        calls.resources.push(args)
        return typeof resource === 'function' ? resource(...args) : resource
      },
    },
    uploader: {
      async destroy(...args) {
        calls.deletes.push(args)
        return { result: 'ok' }
      },
    },
    utils: {
      api_sign_request(params, secret) {
        calls.signatures.push({ params, secret })
        return createHash('sha1').update(JSON.stringify(params) + secret).digest('hex')
      },
    },
  }
  const storage = createCloudinaryImageStorage({
    client,
    credentials,
    fetchRequest: fetchRequest ?? (async (url) => {
      calls.downloads.push(url)
      return new Response(png, { status: 200 })
    }),
  })
  return { storage, calls }
}

function directResource(upload, overrides = {}) {
  return {
    public_id: upload.publicId,
    resource_type: 'image',
    type: 'upload',
    format: 'png',
    bytes: png.length,
    width: 1,
    height: 1,
    secure_url: `https://res.cloudinary.com/rivelune-test/image/upload/${upload.publicId}.png`,
    ...overrides,
  }
}

test('creates tenant-bound public image authorization and verifies uploaded bytes', async () => {
  let resource
  const { storage, calls } = createStorage({
    resource: () => resource,
  })
  const upload = storage.createProductUploadAuthorization('7', '42')

  assert.equal(upload.type, 'upload')
  assert.equal(upload.resourceType, 'image')
  assert.equal(upload.folder, 'rivelune/products/42')
  assert.equal(upload.apiKey, credentials.apiKey)
  assert.equal(JSON.stringify(upload).includes(credentials.apiSecret), false)
  assert.equal(upload.context.split('|')[0], 'company_id=7')
  assert.equal(upload.context.split('|')[1], 'target=product:42')
  assert.deepEqual(calls.signatures[0].params, {
    timestamp: upload.timestamp,
    folder: 'rivelune/products/42',
    public_id: upload.publicId.split('/').pop(),
    type: 'upload',
    context: upload.context,
    overwrite: false,
    unique_filename: false,
    use_filename: false,
    allowed_formats: 'jpg,png,webp',
  })
  assert.equal(calls.signatures[0].secret, credentials.apiSecret)

  resource = directResource(upload)
  const metadata = await storage.saveUploadedProductImage(upload, '7', '42')
  assert.deepEqual(metadata, {
    url: resource.secure_url,
    storageProvider: 'cloudinary',
    storagePublicId: upload.publicId,
    format: 'png',
    bytes: png.length,
    width: 1,
    height: 1,
  })
  assert.deepEqual(calls.resources[0], [
    upload.publicId,
    { resource_type: 'image', type: 'upload' },
  ])
  assert.equal(calls.downloads[0], resource.secure_url)
})

test('keeps logo, favicon, and stamp uploads tenant-bound and independently replaceable', async () => {
  let resource
  const { storage } = createStorage({
    resource: () => resource,
  })
  const uploads = []
  for (const brandType of ['logo', 'favicon', 'stamp']) {
    const upload = storage.createBrandUploadAuthorization('7', brandType)
    assert.equal(upload.folder, 'rivelune/companies/7')
    assert.equal(upload.context.split('|')[0], 'company_id=7')
    assert.equal(upload.context.split('|')[1], `target=brand:${brandType}`)
    resource = directResource(upload)
    const metadata = await storage.saveUploadedBrandImage(upload, '7', brandType)
    assert.equal(metadata.storagePublicId, upload.publicId)
    uploads.push(upload)
  }

  const replacement = storage.createBrandUploadAuthorization('7', 'stamp')
  assert.notEqual(replacement.publicId, uploads[2].publicId)
  resource = directResource(replacement)
  const replacedStamp = await storage.saveUploadedBrandImage(replacement, '7', 'stamp')
  assert.equal(replacedStamp.storagePublicId, replacement.publicId)

  await assert.rejects(
    storage.saveUploadedBrandImage(replacement, '8', 'stamp'),
    { code: 'INVALID_IMAGE_FILE' },
  )
})

test('rejects invalid signatures and cross-tenant upload authorizations', async () => {
  const { storage, calls } = createStorage({
    resource: () => directResource({ publicId: 'unused' }),
  })
  const upload = storage.createProductUploadAuthorization('7', '42')

  await assert.rejects(
    storage.saveUploadedProductImage({ ...upload, signature: '0'.repeat(40) }, '7', '42'),
    { code: 'INVALID_IMAGE_FILE' },
  )
  await assert.rejects(
    storage.saveUploadedProductImage(upload, '8', '42'),
    { code: 'INVALID_IMAGE_FILE' },
  )
  assert.equal(calls.resources.length, 0)
  assert.equal(calls.deletes.length, 0)
})

test('cleans up direct Cloudinary assets that exceed image size limits', async () => {
  let resource
  const { storage, calls } = createStorage({
    resource: () => resource,
  })
  const upload = storage.createProductUploadAuthorization('7', '42')
  resource = directResource(upload, { bytes: 5 * 1024 * 1024 + 1 })

  await assert.rejects(
    storage.saveUploadedProductImage(upload, '7', '42'),
    { code: 'INVALID_IMAGE_FILE' },
  )
  assert.deepEqual(calls.deletes, [[
    upload.publicId,
    { resource_type: 'image', type: 'upload', invalidate: true },
  ]])
})

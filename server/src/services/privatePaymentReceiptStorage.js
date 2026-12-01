import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { Readable } from 'node:stream'
import { v2 as cloudinary } from 'cloudinary'
import { fileTypeFromBuffer } from 'file-type'
import { config } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'

const maximumReceiptSize = 5 * 1024 * 1024
const receiptFolder = 'rivelune/payment-receipts'
const signedUrlLifetimeSeconds = 300
const supportedTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])
const storageKeyPattern = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(jpg|png|webp)$/
const publicIdPattern = /^rivelune\/payment-receipts\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/
const supportedFormats = new Map([
  ['jpg', { extension: 'jpg', contentType: 'image/jpeg' }],
  ['jpeg', { extension: 'jpg', contentType: 'image/jpeg' }],
  ['png', { extension: 'png', contentType: 'image/png' }],
  ['webp', { extension: 'webp', contentType: 'image/webp' }],
])
const safeNetworkCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ETIMEDOUT',
])

function invalidReceipt() {
  return new ApiError(
    400,
    'INVALID_PAYMENT_RECEIPT',
    'Upload a JPEG, PNG, or WebP payment receipt no larger than 5 MB.',
  )
}

function missingReceipt() {
  return new ApiError(404, 'PAYMENT_RECEIPT_NOT_FOUND', 'Payment receipt was not found.')
}

function unavailableStorage() {
  return new ApiError(
    503,
    'PAYMENT_RECEIPT_STORAGE_UNAVAILABLE',
    'Payment receipt storage is not configured on this server.',
  )
}

function resolveStorageKey(storageKey) {
  if (typeof storageKey !== 'string') throw missingReceipt()
  const match = storageKeyPattern.exec(storageKey)
  if (!match) throw missingReceipt()
  return {
    publicId: `${receiptFolder}/${match[1]}`,
    format: match[2],
  }
}

function safeErrorCode(error) {
  const status = Number(
    error?.http_code ??
    error?.statusCode ??
    error?.error?.http_code ??
    error?.error?.statusCode,
  )
  if (Number.isInteger(status) && status >= 400 && status < 600) return status
  const code = error?.code ?? error?.cause?.code
  if (safeNetworkCodes.has(code)) return code
  return 'PROVIDER_ERROR'
}

function providerFailure(operation, error) {
  const status = Number(
    error?.http_code ??
    error?.statusCode ??
    error?.error?.http_code ??
    error?.error?.statusCode,
  )
  const code = safeErrorCode(error)
  console.error('Private payment receipt storage operation failed.', { operation, code })

  if (operation === 'read' && status === 404) return missingReceipt()
  if (safeNetworkCodes.has(error?.code) || safeNetworkCodes.has(error?.cause?.code)) {
    return new ApiError(
      502,
      'PAYMENT_RECEIPT_STORAGE_NETWORK_ERROR',
      'The payment receipt provider could not be reached. Please try again.',
    )
  }
  if (status === 401 || status === 403) {
    return new ApiError(
      503,
      'PAYMENT_RECEIPT_STORAGE_UNAVAILABLE',
      'Payment receipt storage is temporarily unavailable.',
    )
  }
  return new ApiError(
    502,
    'PAYMENT_RECEIPT_STORAGE_PROVIDER_ERROR',
    'The payment receipt provider could not complete the request. Please try again.',
  )
}

function uploadToCloudinary(client, buffer, options) {
  return new Promise((resolve, reject) => {
    let upload
    try {
      upload = client.uploader.upload_stream(options, (error, result) => {
        if (error) {
          reject(error)
          return
        }
        if (!result) {
          reject(new Error('Empty upload response'))
          return
        }
        resolve(result)
      })
      Readable.from([buffer]).pipe(upload)
    } catch (error) {
      reject(error)
    }
  })
}

function safeOriginalFilename(value) {
  const filename = String(value ?? 'receipt').replace(/\\/g, '/').split('/').pop()
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0)
      return code >= 32 && code !== 127
    })
    .join('')
    .slice(0, 255)
  return filename || 'receipt'
}

async function responseToBuffer(response) {
  const contentLength = Number(response.headers?.get?.('content-length'))
  if (Number.isFinite(contentLength) && contentLength > maximumReceiptSize) {
    throw new Error('Receipt response exceeds the permitted size')
  }
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > maximumReceiptSize) throw new Error('Receipt response exceeds the permitted size')
    return buffer
  }

  const reader = response.body.getReader()
  const chunks = []
  let totalSize = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      totalSize += value.byteLength
      if (totalSize > maximumReceiptSize) {
        await reader.cancel()
        throw new Error('Receipt response exceeds the permitted size')
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, totalSize)
}

export function createPrivatePaymentReceiptStorage({
  client = cloudinary,
  credentials = config.cloudinary,
  detectFileType = fileTypeFromBuffer,
  fetchRequest = globalThis.fetch,
} = {}) {
  if (credentials) {
    client.config({
      cloud_name: credentials.cloudName,
      api_key: credentials.apiKey,
      api_secret: credentials.apiSecret,
      secure: true,
    })
  }

  function requireConfiguration() {
    if (
      !credentials?.cloudName ||
      !credentials?.apiKey ||
      !credentials?.apiSecret ||
      typeof client?.uploader?.upload_stream !== 'function' ||
      typeof client?.uploader?.destroy !== 'function' ||
      typeof client?.api?.resource !== 'function' ||
      typeof client?.utils?.api_sign_request !== 'function' ||
      typeof client?.utils?.private_download_url !== 'function' ||
      typeof fetchRequest !== 'function'
    ) {
      throw unavailableStorage()
    }
  }

  function getSignedUploadParameters({ publicId, timestamp, context }) {
    return {
      timestamp,
      folder: receiptFolder,
      public_id: publicId,
      type: 'authenticated',
      context,
      overwrite: false,
      unique_filename: false,
      use_filename: false,
      allowed_formats: 'jpg,png,webp',
    }
  }

  function createUploadAuthorization(paymentId) {
    requireConfiguration()
    if (typeof paymentId !== 'string' || !/^[1-9]\d{0,19}$/.test(paymentId)) {
      throw invalidReceipt()
    }

    const publicId = randomUUID()
    const timestamp = Math.floor(Date.now() / 1000)
    const context = `payment_id=${paymentId}|upload_token=${randomUUID()}`
    const params = getSignedUploadParameters({
      publicId,
      timestamp,
      context,
    })
    let signature
    try {
      signature = client.utils.api_sign_request(params, credentials.apiSecret)
    } catch (error) {
      throw providerFailure('upload-authorization', error)
    }
    return {
      cloudName: credentials.cloudName,
      apiKey: credentials.apiKey,
      publicId: `${receiptFolder}/${publicId}`,
      folder: receiptFolder,
      timestamp,
      signature,
      context,
      type: 'authenticated',
      resourceType: 'image',
      allowedFormats: ['jpg', 'png', 'webp'],
      overwrite: false,
      uniqueFilename: false,
      useFilename: false,
    }
  }

  async function readBuffer(storageKey) {
    const { publicId, format } = resolveStorageKey(storageKey)
    requireConfiguration()
    let response
    try {
      const signedUrl = client.utils.private_download_url(publicId, format, {
        type: 'authenticated',
        resource_type: 'image',
        expires_at: Math.floor(Date.now() / 1000) + signedUrlLifetimeSeconds,
      })
      const parsedUrl = new URL(signedUrl)
      if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
        throw new Error('Invalid signed download URL')
      }
      response = await fetchRequest(parsedUrl.href, {
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
    } catch (error) {
      throw providerFailure('read', error)
    }
    if (response.status === 404) throw missingReceipt()
    if (!response.ok) {
      throw providerFailure('read', { statusCode: response.status })
    }
    try {
      return await responseToBuffer(response)
    } catch (error) {
      throw providerFailure('read', error)
    }
  }

  async function cleanupAsset(publicId) {
    try {
      await client.uploader.destroy(publicId, {
        resource_type: 'image',
        type: 'authenticated',
        invalidate: true,
      })
    } catch (cleanupError) {
      console.error('Private payment receipt cleanup failed.', {
        operation: 'upload-cleanup',
        code: safeErrorCode(cleanupError),
      })
    }
  }

  return {
    createUploadAuthorization(paymentId) {
      return createUploadAuthorization(paymentId)
    },

    async save(file) {
      if (
        !file ||
        !Buffer.isBuffer(file.buffer) ||
        !Number.isSafeInteger(file.size) ||
        file.size !== file.buffer.length ||
        file.size < 1 ||
        file.size > maximumReceiptSize
      ) {
        throw invalidReceipt()
      }

      let detectedType
      try {
        detectedType = await detectFileType(file.buffer)
      } catch {
        throw invalidReceipt()
      }
      const extension = detectedType && supportedTypes.get(detectedType.mime)
      if (!extension || detectedType.ext !== extension || file.mimetype !== detectedType.mime) {
        throw invalidReceipt()
      }
      requireConfiguration()

      const publicId = `${receiptFolder}/${randomUUID()}`
      const storageKey = `${publicId.slice(receiptFolder.length + 1)}.${extension}`
      const metadata = {
        storageKey,
        contentType: detectedType.mime,
        sizeBytes: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
        originalFilename: safeOriginalFilename(file.originalname),
      }

      try {
        const result = await uploadToCloudinary(client, file.buffer, {
          folder: receiptFolder,
          public_id: publicId.slice(receiptFolder.length + 1),
          resource_type: 'image',
          type: 'authenticated',
          allowed_formats: ['jpg', 'png', 'webp'],
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          flags: 'strip_profile',
        })
        if (result.public_id !== publicId || result.resource_type !== 'image' ||
          result.type !== 'authenticated') {
          throw new Error('Unexpected Cloudinary upload response')
        }
      } catch (error) {
        await cleanupAsset(publicId)
        throw providerFailure('upload', error)
      }

      return metadata
    },

    async saveUploaded(uploadAuthorization, paymentId) {
      requireConfiguration()
      const publicIdMatch = typeof uploadAuthorization?.publicId === 'string'
        ? publicIdPattern.exec(uploadAuthorization.publicId)
        : null
      const timestamp = uploadAuthorization?.timestamp
      const contextMatch = typeof uploadAuthorization?.context === 'string'
        ? new RegExp(
            `^payment_id=${paymentId}\\|upload_token=[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`,
          ).exec(
            uploadAuthorization.context,
          )
        : null
      if (
        !publicIdMatch ||
        typeof paymentId !== 'string' ||
        !/^[1-9]\d{0,19}$/.test(paymentId) ||
        !Number.isSafeInteger(timestamp) ||
        timestamp > Math.floor(Date.now() / 1000) + 30 ||
        timestamp < Math.floor(Date.now() / 1000) - signedUrlLifetimeSeconds ||
        !contextMatch ||
        typeof uploadAuthorization.signature !== 'string' ||
        !/^[0-9a-f]{40}$/i.test(uploadAuthorization.signature)
      ) {
        throw invalidReceipt()
      }

      const publicId = uploadAuthorization.publicId
      const params = getSignedUploadParameters({
        publicId: publicIdMatch[1],
        timestamp,
        context: uploadAuthorization.context,
      })
      let expectedSignature
      try {
        expectedSignature = client.utils.api_sign_request(params, credentials.apiSecret)
      } catch (error) {
        throw providerFailure('upload-verification', error)
      }
      const providedSignature = Buffer.from(uploadAuthorization.signature, 'hex')
      const expectedSignatureBuffer = Buffer.from(expectedSignature, 'hex')
      if (
        providedSignature.length !== expectedSignatureBuffer.length ||
        !timingSafeEqual(providedSignature, expectedSignatureBuffer)
      ) {
        throw invalidReceipt()
      }

      try {
        const resource = await client.api.resource(publicId, {
          resource_type: 'image',
          type: 'authenticated',
        })
        const format = supportedFormats.get(resource?.format)
        if (
          resource?.public_id !== publicId ||
          resource?.resource_type !== 'image' ||
          resource?.type !== 'authenticated' ||
          !format ||
          !Number.isSafeInteger(resource.bytes) ||
          resource.bytes < 1 ||
          resource.bytes > maximumReceiptSize
        ) {
          throw invalidReceipt()
        }

        const storageKey = `${publicIdMatch[1]}.${format.extension}`
        const buffer = await readBuffer(storageKey)
        let detectedType
        try {
          detectedType = await detectFileType(buffer)
        } catch {
          throw invalidReceipt()
        }
        if (
          buffer.length !== resource.bytes ||
          detectedType?.mime !== format.contentType ||
          detectedType?.ext !== format.extension
        ) {
          throw invalidReceipt()
        }
        return {
          storageKey,
          contentType: format.contentType,
          sizeBytes: buffer.length,
          sha256: createHash('sha256').update(buffer).digest('hex'),
          originalFilename: safeOriginalFilename(uploadAuthorization.originalFilename),
        }
      } catch (error) {
        await cleanupAsset(publicId)
        if (error instanceof ApiError) throw error
        throw providerFailure('upload-verification', error)
      }
    },

    async read(storageKey) {
      return readBuffer(storageKey)
    },

    async delete(storageKey) {
      const { publicId } = resolveStorageKey(storageKey)
      requireConfiguration()
      let result
      try {
        result = await client.uploader.destroy(publicId, {
          resource_type: 'image',
          type: 'authenticated',
          invalidate: true,
        })
      } catch (error) {
        if (Number(error?.http_code ?? error?.statusCode) === 404) return
        throw providerFailure('delete', error)
      }
      if (!['ok', 'not found'].includes(result?.result)) {
        throw providerFailure('delete', { code: 'INVALID_PROVIDER_RESPONSE' })
      }
    },
  }
}

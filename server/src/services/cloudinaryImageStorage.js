import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { v2 as cloudinary } from 'cloudinary'
import { fileTypeFromBuffer } from 'file-type'
import { cloudinaryEnvironmentDiagnostics, config } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'

const supportedImageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])

const safeNetworkCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ETIMEDOUT',
])

function authenticationFailureReason(error) {
  const providerMessage = [error?.message, error?.error?.message]
    .filter((message) => typeof message === 'string')
    .join(' ')
    .toLowerCase()

  if (/invalid.{0,20}signature|signature.{0,20}invalid/.test(providerMessage)) {
    return 'invalid-signature'
  }
  if (/(?:invalid|unknown|missing|must supply).{0,30}api.?key/.test(providerMessage)) {
    return 'api-key'
  }
  if (/(?:invalid|unknown|missing).{0,30}cloud.?name/.test(providerMessage)) {
    return 'cloud-name'
  }
  if (/timestamp|clock skew/.test(providerMessage)) return 'timestamp'
  return 'credentials-rejected'
}

function safeProviderCode(error) {
  const providerCode = error?.error?.code ?? error?.code
  if (Number.isSafeInteger(providerCode) && providerCode >= 0 && providerCode <= 9999) {
    return providerCode
  }
  if (typeof providerCode === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(providerCode)) {
    return providerCode
  }
  return null
}

function authenticationCheckResult(status, message) {
  return {
    status,
    checkedAt: new Date().toISOString(),
    message,
  }
}

function authenticationCheckFailure(error, diagnosticState) {
  const providerStatus = Number(
    error?.http_code ??
    error?.statusCode ??
    error?.error?.http_code ??
    error?.error?.statusCode,
  )
  const status = Number.isInteger(providerStatus) && providerStatus >= 400 && providerStatus < 600
    ? providerStatus
    : null
  const networkCode = safeNetworkCodes.has(error?.code) ? error.code : null
  const providerCode = safeProviderCode(error)
  const errorType = ['Error', 'ApiError', 'CloudinaryError'].includes(error?.name)
    ? error.name
    : 'ProviderError'
  const authenticationFailure = status === 401 || status === 403
    ? authenticationFailureReason(error)
    : null

  if (authenticationFailure) {
    diagnosticState.authenticationErrorCode = safeProviderCode({
      error: error?.error,
      code: error?.http_code ?? error?.statusCode,
    }) ?? status
    diagnosticState.authenticationFailure = authenticationFailure
  }

  const networkFailure = networkCode ||
    status === 408 ||
    status === 420 ||
    status === 429 ||
    (status !== null && status >= 500)
  const result = authenticationFailure
    ? authenticationCheckResult('invalid_credentials', 'Cloudinary rejected the configured credentials.')
    : networkFailure
      ? authenticationCheckResult('network_error', 'The server could not reach Cloudinary. Check the connection and retry.')
      : authenticationCheckResult('configuration_error', 'Cloudinary could not complete the authentication check. Verify the server configuration.')

  console.error('Cloudinary live authentication check failed.', {
    providerStatus: status,
    providerCode,
    networkCode,
    errorType,
    authenticationFailure,
    result: result.status,
  })
  return result
}

function providerFailure(operation, error, diagnosticState) {
  const providerStatus = Number(
    error?.http_code ??
    error?.statusCode ??
    error?.error?.http_code ??
    error?.error?.statusCode,
  )
  const status = Number.isInteger(providerStatus) && providerStatus >= 400 && providerStatus < 600
    ? providerStatus
    : null
  const networkCode = safeNetworkCodes.has(error?.code) ? error.code : null
  const providerCode = safeProviderCode(error)
  const errorType = ['Error', 'ApiError', 'CloudinaryError'].includes(error?.name)
    ? error.name
    : 'ProviderError'
  const authenticationFailure = status === 401 || status === 403
    ? authenticationFailureReason(error)
    : null

  if (authenticationFailure) {
    diagnosticState.authenticationErrorCode = safeProviderCode({
      error: error?.error,
      code: error?.http_code ?? error?.statusCode,
    }) ?? status
    diagnosticState.authenticationFailure = authenticationFailure
  }

  console.error('Cloudinary image operation failed.', {
    operation,
    providerStatus: status,
    providerCode,
    networkCode,
    errorType,
    authenticationFailure,
  })

  if (status === 401 || status === 403) {
    return new ApiError(
      503,
      'IMAGE_STORAGE_AUTH_FAILED',
      'Cloudinary rejected the server image-storage credentials. Ask an administrator to verify the server configuration.',
    )
  }
  if (status === 420 || status === 429) {
    return new ApiError(
      503,
      'IMAGE_PROVIDER_RATE_LIMITED',
      'Cloudinary is temporarily rate-limiting image requests. Please try again later.',
    )
  }
  if (networkCode) {
    return new ApiError(
      502,
      'IMAGE_PROVIDER_NETWORK_ERROR',
      'The image provider could not be reached. Check the server connection and try again.',
    )
  }
  return new ApiError(
    502,
    'IMAGE_PROVIDER_ERROR',
    'The image provider could not complete the request. Please try again.',
  )
}

function uploadToCloudinary(client, buffer, options) {
  return new Promise((resolve, reject) => {
    const upload = client.uploader.upload_stream(options, (error, result) => {
      if (error) {
        reject(error)
        return
      }
      if (!result) {
        reject(new Error('Cloudinary returned an empty upload response.'))
        return
      }
      resolve(result)
    })
    Readable.from([buffer]).pipe(upload)
  })
}

export function createCloudinaryImageStorage({
  client = cloudinary,
  credentials = config.cloudinary,
  detectFileType = fileTypeFromBuffer,
} = {}) {
  const diagnosticState = {
    sdkInitialized: false,
    authenticationErrorCode: null,
    authenticationFailure: null,
    liveAuthenticationCheck: {
      status: 'not_performed',
      checkedAt: null,
      message: 'A live authentication check has not been performed.',
    },
  }
  if (credentials) {
    client.config({
      cloud_name: credentials.cloudName,
      api_key: credentials.apiKey,
      api_secret: credentials.apiSecret,
      secure: true,
    })
    diagnosticState.sdkInitialized = true
  }

  return {
    getConfigurationDiagnostic() {
      return {
        cloudNamePresent: Boolean(credentials?.cloudName),
        apiKeyPresent: Boolean(credentials?.apiKey),
        apiSecretPresent: Boolean(credentials?.apiSecret),
        sdkInitialized: diagnosticState.sdkInitialized,
        authenticationErrorCode: diagnosticState.authenticationErrorCode,
        authenticationFailure: diagnosticState.authenticationFailure,
        liveAuthenticationCheck: { ...diagnosticState.liveAuthenticationCheck },
        serverEnvFileLoaded: cloudinaryEnvironmentDiagnostics.serverEnvFileLoaded,
        serverEnvVariablesPresent: { ...cloudinaryEnvironmentDiagnostics.serverEnvVariablesPresent },
        processEnvironmentOverrides: [...cloudinaryEnvironmentDiagnostics.processEnvironmentOverrides],
        authenticationVerified: diagnosticState.liveAuthenticationCheck.status === 'success',
      }
    },

    async checkAuthentication() {
      if (
        typeof credentials?.cloudName !== 'string' ||
        !credentials.cloudName.trim() ||
        typeof credentials?.apiKey !== 'string' ||
        !credentials.apiKey.trim() ||
        typeof credentials?.apiSecret !== 'string' ||
        !credentials.apiSecret.trim() ||
        !diagnosticState.sdkInitialized ||
        typeof client?.api?.ping !== 'function'
      ) {
        diagnosticState.liveAuthenticationCheck = authenticationCheckResult(
          'configuration_error',
          'Cloudinary credentials or the SDK ping method are not configured.',
        )
        return { ...diagnosticState.liveAuthenticationCheck }
      }

      try {
        const result = await client.api.ping()
        if (result?.status !== 'ok') {
          diagnosticState.liveAuthenticationCheck = authenticationCheckResult(
            'configuration_error',
            'Cloudinary returned an unexpected response to the authentication check.',
          )
          return { ...diagnosticState.liveAuthenticationCheck }
        }
        diagnosticState.liveAuthenticationCheck = authenticationCheckResult(
          'success',
          'Cloudinary authentication succeeded.',
        )
      } catch (error) {
        diagnosticState.liveAuthenticationCheck = authenticationCheckFailure(error, diagnosticState)
      }

      return { ...diagnosticState.liveAuthenticationCheck }
    },

    isProductImageReference(url, productId) {
      if (!credentials || !/^[1-9]\d{0,19}$/.test(String(productId))) return false
      try {
        const parsed = new URL(url)
        if (
          parsed.protocol !== 'https:' ||
          parsed.hostname !== 'res.cloudinary.com' ||
          parsed.username ||
          parsed.password ||
          parsed.search ||
          parsed.hash
        ) {
          return false
        }

        const segments = parsed.pathname.split('/').filter(Boolean)
        if (
          segments[0] !== credentials.cloudName ||
          segments[1] !== 'image' ||
          segments[2] !== 'upload'
        ) {
          return false
        }
        const assetPath = segments.slice(3)
        if (/^v\d+$/.test(assetPath[0] ?? '')) assetPath.shift()
        return assetPath.length === 4 &&
          assetPath[0] === 'rivelune' &&
          assetPath[1] === 'products' &&
          assetPath[2] === String(productId) &&
          /^[0-9a-f-]{36}\.(?:jpe?g|png|webp)$/i.test(assetPath[3])
      } catch {
        return false
      }
    },

    async upload(file, productId) {
      if (!credentials) {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Product image uploads are not configured on this server.',
        )
      }
      if (!file || !Buffer.isBuffer(file.buffer)) {
        throw new ApiError(400, 'IMAGE_REQUIRED', 'Choose an image file to upload.')
      }

      const detectedType = await detectFileType(file.buffer)
      const extension = detectedType && supportedImageTypes.get(detectedType.mime)
      if (!extension || detectedType.ext !== extension || file.mimetype !== detectedType.mime) {
        throw new ApiError(
          400,
          'INVALID_IMAGE_FILE',
          'Upload a valid JPEG, PNG, or WebP image file.',
        )
      }

      const publicId = randomUUID()
      let result
      try {
        result = await uploadToCloudinary(client, file.buffer, {
          folder: `rivelune/products/${productId}`,
          public_id: publicId,
          resource_type: 'image',
          allowed_formats: ['jpg', 'png', 'webp'],
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          flags: 'strip_profile',
        })
      } catch (error) {
        throw providerFailure('product-image-upload', error, diagnosticState)
      }

      let secureUrl
      try {
        secureUrl = new URL(result.secure_url)
      } catch {
        throw providerFailure('product-image-response', new Error('Invalid secure URL.'), diagnosticState)
      }
      if (secureUrl.protocol !== 'https:' || typeof result.public_id !== 'string') {
        throw providerFailure('product-image-response', new Error('Invalid image metadata.'), diagnosticState)
      }

      return {
        url: secureUrl.href,
        storageProvider: 'cloudinary',
        storagePublicId: result.public_id,
        format: typeof result.format === 'string' ? result.format : extension,
        bytes: Number.isSafeInteger(result.bytes) && result.bytes >= 0
          ? result.bytes
          : file.size,
        width: Number.isSafeInteger(result.width) && result.width > 0 ? result.width : null,
        height: Number.isSafeInteger(result.height) && result.height > 0 ? result.height : null,
      }
    },

    async uploadBrandImage(file, companyId, brandType) {
      if (!credentials) {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Brand image uploads are not configured on this server.',
        )
      }
      if (!file || !Buffer.isBuffer(file.buffer)) {
        throw new ApiError(400, 'IMAGE_REQUIRED', 'Choose an image file to upload.')
      }
      if (!/^[1-9]\d{0,19}$/.test(String(companyId)) || !['logo', 'favicon'].includes(brandType)) {
        throw new ApiError(400, 'INVALID_IMAGE_REFERENCE', 'The company image reference is invalid.')
      }

      const detectedType = await detectFileType(file.buffer)
      const extension = detectedType && supportedImageTypes.get(detectedType.mime)
      if (!extension || detectedType.ext !== extension || file.mimetype !== detectedType.mime) {
        throw new ApiError(
          400,
          'INVALID_IMAGE_FILE',
          'Upload a valid JPEG, PNG, or WebP image file.',
        )
      }

      const publicId = randomUUID()
      let result
      try {
        result = await uploadToCloudinary(client, file.buffer, {
          folder: `rivelune/companies/${companyId}`,
          public_id: publicId,
          resource_type: 'image',
          allowed_formats: ['jpg', 'png', 'webp'],
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          flags: 'strip_profile',
          context: { brand_type: brandType },
        })
      } catch (error) {
        throw providerFailure('company-brand-image-upload', error, diagnosticState)
      }

      let secureUrl
      try {
        secureUrl = new URL(result.secure_url)
      } catch {
        throw providerFailure('company-brand-image-response', new Error('Invalid secure URL.'), diagnosticState)
      }
      if (secureUrl.protocol !== 'https:' || typeof result.public_id !== 'string') {
        throw providerFailure('company-brand-image-response', new Error('Invalid image metadata.'), diagnosticState)
      }
      return {
        url: secureUrl.href,
        storageProvider: 'cloudinary',
        storagePublicId: result.public_id,
        format: typeof result.format === 'string' ? result.format : extension,
        bytes: Number.isSafeInteger(result.bytes) && result.bytes >= 0
          ? result.bytes
          : file.size,
        width: Number.isSafeInteger(result.width) && result.width > 0 ? result.width : null,
        height: Number.isSafeInteger(result.height) && result.height > 0 ? result.height : null,
      }
    },

    async delete(publicId) {
      if (!credentials) {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Product image storage is not configured on this server.',
        )
      }
      if (
        typeof publicId !== 'string' ||
        !/^rivelune\/(?:products|companies)\/[1-9]\d{0,19}\/[0-9a-f-]{36}$/i.test(publicId)
      ) {
        throw new ApiError(400, 'INVALID_IMAGE_REFERENCE', 'The stored image reference is invalid.')
      }

      let result
      try {
        result = await client.uploader.destroy(publicId, {
          resource_type: 'image',
          invalidate: true,
        })
      } catch (error) {
        throw providerFailure('image-delete', error, diagnosticState)
      }
      if (!['ok', 'not found'].includes(result?.result)) {
        throw providerFailure('image-delete-response', new Error('Invalid delete response.'), diagnosticState)
      }
    },
  }
}

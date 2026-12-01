import { CATALOG_API_BASE_URL } from './catalogApi.js'
import { getAdminCompanyHeader, getStoreRequestHeaders } from './storeContext.js'

export class AdminApiError extends Error {
  constructor(message, { status, code, cause } = {}) {
    super(message, { cause })
    this.name = 'AdminApiError'
    this.status = status
    this.code = code
  }
}

export function getAdminImageUploadErrorMessage(error) {
  switch (error?.code) {
    case 'ADMIN_AUTH_REQUIRED':
      return 'Your admin session has expired. Sign in again, then retry the upload.'
    case 'CSRF_VALIDATION_FAILED':
      return 'Your admin session could not be verified. Reload the page or sign in again.'
    case 'ADMIN_FORBIDDEN':
    case 'ORIGIN_DENIED':
      return 'Your account is not permitted to upload images for this store.'
    case 'IMAGE_TOO_LARGE':
      return 'This image exceeds the 5 MB limit. Choose a smaller file.'
    case 'INVALID_IMAGE_FILE':
      return 'Unsupported image. Choose a valid JPEG, JPG, PNG, or WebP file.'
    case 'IMAGE_STORAGE_UNAVAILABLE':
      return 'Product image uploads are not configured on the server. Contact your platform administrator.'
    case 'IMAGE_STORAGE_AUTH_FAILED':
      return 'Cloudinary rejected the server credentials. Ask your platform administrator to verify its configuration.'
    case 'IMAGE_PROVIDER_RATE_LIMITED':
      return 'Cloudinary is temporarily rate-limiting uploads. Please try again later.'
    case 'IMAGE_PROVIDER_ERROR':
      return 'Cloudinary could not save the image. Please retry or contact your platform administrator.'
    case 'IMAGE_PROVIDER_NETWORK_ERROR':
      return 'The server could not reach Cloudinary. Check the server network connection and retry.'
    case 'IMAGE_CLEANUP_FAILED':
      return 'The image reference was removed, but Cloudinary could not delete its stored file.'
    case 'NETWORK_ERROR':
      return 'The upload could not reach the server. Check your connection and try again.'
    default:
      if (error?.status === 401) {
        return 'Your admin session has expired. Sign in again, then retry the upload.'
      }
      if (error?.status === 403) {
        return 'Your account is not permitted to upload images for this store.'
      }
      return typeof error?.message === 'string' && error.message
        ? error.message
        : 'The image upload could not be completed. Please try again.'
  }
}

export async function adminApi(path, { method = 'GET', body, csrfToken, signal } = {}) {
  const headers = {
    Accept: 'application/json',
    ...getStoreRequestHeaders(),
    ...getAdminCompanyHeader(),
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken

  let response
  try {
    response = await fetch(`${CATALOG_API_BASE_URL}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new AdminApiError('The administration service could not be reached. Try again.', {
      code: 'NETWORK_ERROR',
      cause: error,
    })
  }

  if (response.status === 204) return null

  let payload
  try {
    payload = await response.json()
  } catch (error) {
    throw new AdminApiError('The administration service returned an invalid response.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      cause: error,
    })
  }

  if (!response.ok) {
    const apiError = payload?.error
    throw new AdminApiError(
      typeof apiError?.message === 'string'
        ? apiError.message
        : 'The administration request could not be completed.',
      {
        status: response.status,
        code: typeof apiError?.code === 'string' ? apiError.code : 'ADMIN_API_ERROR',
      },
    )
  }
  return payload
}

export async function getCloudinaryDiagnostics(options = {}) {
  const payload = await adminApi('/admin/diagnostics/cloudinary', options)
  const diagnostic = payload?.diagnostic
  if (
    !diagnostic ||
    typeof diagnostic.cloudNamePresent !== 'boolean' ||
    typeof diagnostic.apiKeyPresent !== 'boolean' ||
    typeof diagnostic.apiSecretPresent !== 'boolean' ||
    typeof diagnostic.sdkInitialized !== 'boolean' ||
    typeof diagnostic.serverEnvFileLoaded !== 'boolean' ||
    typeof diagnostic.authenticationVerified !== 'boolean' ||
    !diagnostic.liveAuthenticationCheck ||
    typeof diagnostic.liveAuthenticationCheck.status !== 'string' ||
    typeof diagnostic.liveAuthenticationCheck.message !== 'string' ||
    !Array.isArray(diagnostic.processEnvironmentOverrides)
  ) {
    throw new AdminApiError('The Cloudinary diagnostic returned an invalid response.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return diagnostic
}

export async function runCloudinaryAuthenticationCheck({ csrfToken, signal } = {}) {
  const payload = await adminApi('/admin/diagnostics/cloudinary/authentication-check', {
    method: 'POST',
    csrfToken,
    signal,
  })
  const check = payload?.check
  const diagnostic = payload?.diagnostic
  if (
    !check ||
    !['success', 'invalid_credentials', 'network_error', 'configuration_error'].includes(check.status) ||
    typeof check.checkedAt !== 'string' ||
    typeof check.message !== 'string' ||
    !diagnostic ||
    typeof diagnostic.authenticationVerified !== 'boolean' ||
    !diagnostic.liveAuthenticationCheck ||
    diagnostic.liveAuthenticationCheck.status !== check.status
  ) {
    throw new AdminApiError('The Cloudinary authentication check returned an invalid response.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return { check, diagnostic }
}

export async function fetchAdminReceipt(paymentId, receiptId) {
  let response
  try {
    response = await fetch(
      `${CATALOG_API_BASE_URL}/admin/payments/${paymentId}/receipts/${receiptId}`,
      {
        credentials: 'include',
        headers: {
          Accept: 'image/*',
          ...getStoreRequestHeaders(),
          ...getAdminCompanyHeader(),
        },
      },
    )
  } catch (error) {
    throw new AdminApiError('The receipt could not be reached. Try again.', {
      code: 'NETWORK_ERROR',
      cause: error,
    })
  }
  if (!response.ok) {
    let payload
    try {
      payload = await response.json()
    } catch (error) {
      throw new AdminApiError('The administration service returned an invalid response.', {
        status: response.status,
        code: 'INVALID_RESPONSE',
        cause: error,
      })
    }
    throw new AdminApiError(
      typeof payload?.error?.message === 'string'
        ? payload.error.message
        : 'The receipt could not be loaded.',
      {
        status: response.status,
        code: typeof payload?.error?.code === 'string' ? payload.error.code : 'ADMIN_API_ERROR',
      },
    )
  }
  const blob = await response.blob()
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) {
    throw new AdminApiError('The receipt has an unsupported image format.', {
      code: 'INVALID_RECEIPT',
    })
  }
  return blob
}

export function uploadAdminImage(path, {
  file,
  altText,
  colorId,
  brandType,
  csrfToken,
  onProgress = () => {},
  xhrFactory = () => new XMLHttpRequest(),
} = {}) {
  return new Promise((resolve, reject) => {
    const xhr = xhrFactory()
    const formData = new FormData()
    formData.append('image', file, file.name)
    if (altText) formData.append('altText', altText)
    if (colorId) formData.append('colorId', colorId)
    if (brandType) formData.append('brandType', brandType)

    xhr.open('POST', `${CATALOG_API_BASE_URL}${path}`)
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    for (const [name, value] of Object.entries({
      ...getStoreRequestHeaders(),
      ...getAdminCompanyHeader(),
    })) {
      xhr.setRequestHeader(name, value)
    }
    if (csrfToken) xhr.setRequestHeader('X-CSRF-Token', csrfToken)
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    })
    xhr.addEventListener('error', () => {
      reject(new AdminApiError('The administration service could not be reached. Try again.', {
        code: 'NETWORK_ERROR',
      }))
    })
    xhr.addEventListener('abort', () => {
      reject(new AdminApiError('The image upload was cancelled.', { code: 'UPLOAD_ABORTED' }))
    })
    xhr.addEventListener('load', () => {
      let payload
      try {
        payload = xhr.status === 204 ? null : JSON.parse(xhr.responseText)
      } catch (error) {
        reject(new AdminApiError('The administration service returned an invalid response.', {
          status: xhr.status,
          code: 'INVALID_RESPONSE',
          cause: error,
        }))
        return
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        const apiError = payload?.error
        reject(new AdminApiError(
          typeof apiError?.message === 'string'
            ? apiError.message
            : 'The image upload could not be completed.',
          {
            status: xhr.status,
            code: typeof apiError?.code === 'string' ? apiError.code : 'ADMIN_API_ERROR',
          },
        ))
        return
      }
      resolve(payload)
    })
    xhr.send(formData)
  })
}

function directUploadPaths(path) {
  if (path.endsWith('/images/upload')) {
    return {
      authorizationPath: `${path}-authorization`,
      completionPath: `${path}-complete`,
    }
  }
  if (path.endsWith('/brand-image')) {
    return {
      authorizationPath: `${path}/upload-authorization`,
      completionPath: `${path}/upload-complete`,
    }
  }
  throw new AdminApiError('This image upload route is not supported.', {
    code: 'INVALID_UPLOAD_ROUTE',
  })
}

function uploadImageToCloudinary(file, upload, onProgress, xhrFactory) {
  return new Promise((resolve, reject) => {
    const xhr = xhrFactory()
    const formData = new FormData()
    formData.append('file', file, file.name)
    formData.append('api_key', upload.apiKey)
    formData.append('timestamp', String(upload.timestamp))
    formData.append('signature', upload.signature)
    formData.append('folder', upload.folder)
    formData.append('public_id', upload.publicId.slice(upload.folder.length + 1))
    formData.append('type', upload.type)
    formData.append('context', upload.context)
    formData.append('overwrite', String(upload.overwrite))
    formData.append('unique_filename', String(upload.uniqueFilename))
    formData.append('use_filename', String(upload.useFilename))
    formData.append('allowed_formats', upload.allowedFormats.join(','))

    xhr.open(
      'POST',
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(upload.cloudName)}/image/upload`,
    )
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    })
    xhr.addEventListener('error', () => {
      reject(new AdminApiError('The image provider could not be reached. Try again.', {
        code: 'IMAGE_PROVIDER_NETWORK_ERROR',
      }))
    })
    xhr.addEventListener('abort', () => {
      reject(new AdminApiError('The image upload was cancelled.', { code: 'UPLOAD_ABORTED' }))
    })
    xhr.addEventListener('load', () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new AdminApiError('Cloudinary could not save the image. Please retry.', {
          status: xhr.status,
          code: 'IMAGE_PROVIDER_ERROR',
        }))
        return
      }
      resolve()
    })
    xhr.send(formData)
  })
}

export async function uploadAdminImageDirect(path, {
  file,
  altText,
  colorId,
  brandType,
  csrfToken,
  onProgress = () => {},
  xhrFactory = () => new XMLHttpRequest(),
} = {}) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1) {
    throw new AdminApiError('Choose an image file to upload.', { code: 'INVALID_IMAGE_FILE' })
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new AdminApiError('Product images must be 5 MB or smaller.', {
      status: 413,
      code: 'IMAGE_TOO_LARGE',
    })
  }
  const { authorizationPath, completionPath } = directUploadPaths(path)
  const metadata = {
    ...(altText ? { altText } : {}),
    ...(colorId ? { colorId } : {}),
    ...(brandType ? { brandType } : {}),
  }
  const authorizationPayload = await adminApi(authorizationPath, {
    method: 'POST',
    csrfToken,
    body: metadata,
  })
  const upload = authorizationPayload?.upload
  if (
    typeof upload?.cloudName !== 'string' ||
    !/^[a-z0-9-]+$/i.test(upload.cloudName) ||
    typeof upload.apiKey !== 'string' ||
    typeof upload.publicId !== 'string' ||
    typeof upload.folder !== 'string' ||
    typeof upload.timestamp !== 'number' ||
    typeof upload.signature !== 'string' ||
    typeof upload.context !== 'string' ||
    upload.type !== 'upload' ||
    !Array.isArray(upload.allowedFormats)
  ) {
    throw new AdminApiError('The server returned invalid image upload authorization.', {
      code: 'INVALID_RESPONSE',
    })
  }

  await uploadImageToCloudinary(file, upload, onProgress, xhrFactory)

  return adminApi(completionPath, {
    method: 'POST',
    csrfToken,
    body: {
      ...metadata,
      uploadedImage: {
        publicId: upload.publicId,
        timestamp: upload.timestamp,
        signature: upload.signature,
        context: upload.context,
      },
    },
  })
}

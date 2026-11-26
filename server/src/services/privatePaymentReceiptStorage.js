import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileTypeFromBuffer } from 'file-type'
import { config } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'

const maximumReceiptSize = 5 * 1024 * 1024
const supportedTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])
const storageKeyPattern = /^[0-9a-f-]{36}\.(?:jpg|png|webp)$/

function invalidReceipt() {
  return new ApiError(
    400,
    'INVALID_PAYMENT_RECEIPT',
    'Upload a JPEG, PNG, or WebP payment receipt no larger than 5 MB.',
  )
}

function resolveStorageKey(directory, storageKey) {
  if (!storageKeyPattern.test(storageKey)) {
    throw new ApiError(404, 'PAYMENT_RECEIPT_NOT_FOUND', 'Payment receipt was not found.')
  }
  const resolvedDirectory = path.resolve(directory)
  const resolvedFile = path.resolve(resolvedDirectory, storageKey)
  if (path.dirname(resolvedFile) !== resolvedDirectory) {
    throw new ApiError(404, 'PAYMENT_RECEIPT_NOT_FOUND', 'Payment receipt was not found.')
  }
  return resolvedFile
}

export function createPrivatePaymentReceiptStorage({
  directory = config.paymentReceiptDirectory,
  detectFileType = fileTypeFromBuffer,
} = {}) {
  return {
    async save(file) {
      if (!file || !Buffer.isBuffer(file.buffer) ||
        !Number.isSafeInteger(file.size) || file.size < 1 ||
        file.size > maximumReceiptSize) {
        throw invalidReceipt()
      }

      const detectedType = await detectFileType(file.buffer)
      const extension = detectedType && supportedTypes.get(detectedType.mime)
      if (!extension || detectedType.ext !== extension || file.mimetype !== detectedType.mime) {
        throw invalidReceipt()
      }

      const storageKey = `${randomUUID()}.${extension}`
      const destination = resolveStorageKey(directory, storageKey)
      await mkdir(directory, { recursive: true, mode: 0o700 })
      const fileHandle = await open(destination, 'wx', 0o600)
      try {
        await fileHandle.writeFile(file.buffer)
      } catch (error) {
        await fileHandle.close()
        try {
          await unlink(destination)
        } catch (cleanupError) {
          console.error('Unable to remove a partial private payment receipt.', {
            code: cleanupError?.code ?? 'RECEIPT_CLEANUP_FAILED',
          })
        }
        throw error
      }
      await fileHandle.close()

      const originalFilename = path.basename(String(file.originalname ?? 'receipt'))
        .split('')
        .filter((character) => {
          const code = character.charCodeAt(0)
          return code >= 32 && code !== 127
        })
        .join('')
        .slice(0, 255) || 'receipt'
      return {
        storageKey,
        contentType: detectedType.mime,
        sizeBytes: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
        originalFilename,
      }
    },

    async read(storageKey) {
      const filePath = resolveStorageKey(directory, storageKey)
      try {
        return await readFile(filePath)
      } catch (error) {
        if (error?.code === 'ENOENT') {
          throw new ApiError(404, 'PAYMENT_RECEIPT_NOT_FOUND', 'Payment receipt was not found.')
        }
        throw error
      }
    },

    async delete(storageKey) {
      const filePath = resolveStorageKey(directory, storageKey)
      try {
        await unlink(filePath)
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
    },
  }
}

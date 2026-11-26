import multer from 'multer'
import { ApiError } from '../utils/ApiError.js'

const maximumReceiptSize = 5 * 1024 * 1024
const acceptedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maximumReceiptSize,
    files: 1,
    fields: 3,
    fieldSize: 2048,
    parts: 4,
  },
  fileFilter(_request, file, callback) {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      callback(new ApiError(
        400,
        'INVALID_PAYMENT_RECEIPT',
        'Upload a JPEG, PNG, or WebP payment receipt no larger than 5 MB.',
      ))
      return
    }
    callback(null, true)
  },
})

export function receivePaymentReceipt(request, response, next) {
  upload.single('receipt')(request, response, (error) => {
    if (!error) return next()
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return next(new ApiError(
        413,
        'PAYMENT_RECEIPT_TOO_LARGE',
        'Payment receipts must be 5 MB or smaller.',
      ))
    }
    if (error instanceof multer.MulterError) {
      return next(new ApiError(
        400,
        'INVALID_PAYMENT_RECEIPT',
        'Provide one supported payment receipt image.',
      ))
    }
    return next(error)
  })
}

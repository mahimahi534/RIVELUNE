import multer from 'multer'
import { ApiError } from '../utils/ApiError.js'

const maximumImageSize = 5 * 1024 * 1024
const acceptedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maximumImageSize,
    files: 1,
    fields: 2,
    fieldSize: 1024,
    parts: 3,
  },
  fileFilter(_request, file, callback) {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      callback(new ApiError(400, 'INVALID_IMAGE_FILE', 'Upload a JPEG, PNG, or WebP image file.'))
      return
    }
    callback(null, true)
  },
})

export function receiveProductImage(request, response, next) {
  upload.single('image')(request, response, (error) => {
    if (!error) return next()
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return next(
        new ApiError(413, 'IMAGE_TOO_LARGE', 'Product images must be 5 MB or smaller.'),
      )
    }
    if (error instanceof multer.MulterError) {
      return next(
        new ApiError(400, 'INVALID_IMAGE_UPLOAD', 'Provide one image file with optional alternative text and colour.'),
      )
    }
    return next(error)
  })
}

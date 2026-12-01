import { useEffect, useRef, useState } from 'react'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import {
  adminApi,
  getAdminImageUploadErrorMessage,
  uploadAdminImageDirect,
} from '../../services/adminApi.js'

function AdminProductImages({ product, onRefresh }) {
  const { csrfToken } = useAdminAuth()
  const [url, setUrl] = useState('')
  const [altText, setAltText] = useState('')
  const [colorId, setColorId] = useState('')
  const [selectedFiles, setSelectedFiles] = useState([])
  const [previewUrls, setPreviewUrls] = useState([])
  const [uploadProgress, setUploadProgress] = useState(null)
  const [replaceImageId, setReplaceImageId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)
  const colorIdRef = useRef('')

  useEffect(
    () => () => previewUrls.forEach((previewUrl) => URL.revokeObjectURL(previewUrl)),
    [previewUrls],
  )

  function clearSelection() {
    setSelectedFiles([])
    setPreviewUrls([])
  }

  function selectFiles(event) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (replaceImageId && files.length !== 1) {
      setError('Select one image when replacing an existing image.')
      clearSelection()
      return
    }
    const invalidFile = files.find((file) =>
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 5 * 1024 * 1024,
    )
    if (invalidFile) {
      setError(
        invalidFile.size > 5 * 1024 * 1024
          ? 'Each product image must be 5 MB or smaller.'
          : 'Select JPEG, PNG, or WebP images.',
      )
      clearSelection()
      return
    }

    setError('')
    setMessage('')
    setSelectedFiles(files)
    setPreviewUrls(files.map((file) => URL.createObjectURL(file)))
  }

  function setUploadColor(nextColorId) {
    colorIdRef.current = nextColorId
    setColorId(nextColorId)
  }

  function openColorPicker(nextColorId, imageId = '') {
    setUploadColor(nextColorId)
    setReplaceImageId(imageId)
    fileInputRef.current?.click()
  }

  async function uploadSelectedFiles() {
    if (selectedFiles.length === 0) return
    setBusy(true)
    setMessage('')
    setError('')
    let uploadedCount = 0
    let replacedImage = null
    try {
      let uploadError = null
      try {
        for (let index = 0; index < selectedFiles.length; index += 1) {
          setUploadProgress({ index, total: selectedFiles.length, percent: 0 })
          const response = await uploadAdminImageDirect(`/admin/products/${product.id}/images/upload`, {
            file: selectedFiles[index],
            altText,
            colorId: colorIdRef.current,
            csrfToken,
            onProgress(percent) {
              setUploadProgress({ index, total: selectedFiles.length, percent })
            },
          })
          if (replaceImageId) replacedImage = response.image
          uploadedCount += 1
        }
      } catch (requestError) {
        uploadError = requestError
      }

      if (uploadError) {
        const uploadMessage = getAdminImageUploadErrorMessage(uploadError)
        setError(uploadedCount > 0
          ? `${uploadedCount} image${uploadedCount === 1 ? '' : 's'} uploaded; the next upload failed. ${uploadMessage}`
          : uploadMessage)
        if (uploadedCount > 0) {
          const remainingFiles = selectedFiles.slice(uploadedCount)
          setSelectedFiles(remainingFiles)
          setPreviewUrls(remainingFiles.map((file) => URL.createObjectURL(file)))
          try {
            await onRefresh()
          } catch (refreshError) {
            setError(`${uploadMessage} The product image list could not refresh. ${refreshError.message}`)
          }
        }
        return
      }

      if (replaceImageId) {
        const previousImage = product.images.find((image) => image.id === replaceImageId)
        try {
          await adminApi(`/admin/products/${product.id}/images/${replaceImageId}`, {
            method: 'DELETE',
            csrfToken,
          })
          if (previousImage?.isPrimary) {
            await adminApi(`/admin/products/${product.id}/images/order`, {
              method: 'PATCH',
              csrfToken,
              body: {
                imageIds: product.images.map((image) =>
                  image.id === replaceImageId ? replacedImage.id : image.id,
                ),
                primaryImageId: replacedImage.id,
              },
            })
          }
          if (previousImage?.isColorPrimary) {
            await adminApi(`/admin/products/${product.id}/images/color-order`, {
              method: 'PATCH',
              csrfToken,
              body: {
                colorId: colorIdRef.current || null,
                imageIds: colorGroups
                  .find((group) => group.id === colorIdRef.current)
                  .images.map((image) =>
                    image.id === replaceImageId ? replacedImage.id : image.id,
                  ),
                primaryImageId: replacedImage.id,
              },
            })
          }
        } catch (requestError) {
          clearSelection()
          setReplaceImageId('')
          setError(`The replacement image uploaded, but the previous image could not be fully replaced. ${getAdminImageUploadErrorMessage(requestError)}`)
          try {
            await onRefresh()
          } catch (refreshError) {
            setError(`The replacement image uploaded, but the previous image could not be fully replaced. ${getAdminImageUploadErrorMessage(requestError)} The image list could not refresh. ${refreshError.message}`)
          }
          return
        }
      }

      clearSelection()
      setReplaceImageId('')
      setMessage(replacedImage
        ? 'Image replaced and saved.'
        : `${uploadedCount} product image${uploadedCount === 1 ? '' : 's'} uploaded and saved.`)
      try {
        await onRefresh()
      } catch (refreshError) {
        setError(`Images saved, but the product image list could not refresh. ${refreshError.message}`)
      }
    } finally {
      setUploadProgress(null)
      setBusy(false)
    }
  }

  async function addImage(event) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/images`, {
        method: 'POST',
        csrfToken,
        body: { url, altText: altText || null, colorId: colorId || null },
      })
      setUrl('')
      setAltText('')
      setMessage('Image reference added.')
      await onRefresh()
    } catch (requestError) {
      setError(getAdminImageUploadErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function updateOrder(images, primaryImageId) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/images/order`, {
        method: 'PATCH',
        csrfToken,
        body: {
          imageIds: images.map((image) => image.id),
          primaryImageId,
        },
      })
      setMessage('Image order saved.')
      await onRefresh()
    } catch (requestError) {
      setError(getAdminImageUploadErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function updateColorOrder(groupColorId, images, primaryImageId) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/images/color-order`, {
        method: 'PATCH',
        csrfToken,
        body: {
          colorId: groupColorId || null,
          imageIds: images.map((image) => image.id),
          primaryImageId,
        },
      })
      setMessage('Colour image order and primary image saved.')
      await onRefresh()
    } catch (requestError) {
      setError(getAdminImageUploadErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function removeImage(imageId) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/images/${imageId}`, {
        method: 'DELETE',
        csrfToken,
      })
      setMessage('Image reference removed.')
      await onRefresh()
    } catch (requestError) {
      setError(getAdminImageUploadErrorMessage(requestError))
      if (requestError.code === 'IMAGE_CLEANUP_FAILED') {
        try {
          await onRefresh()
        } catch (refreshError) {
          setError(`${getAdminImageUploadErrorMessage(requestError)} Product image list could not refresh. ${refreshError.message}`)
        }
      }
    } finally {
      setBusy(false)
    }
  }

  function moveImage(images, colorGroupId, index, direction) {
    const next = [...images]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    const primaryImageId = next.find((image) => image.isColorPrimary)?.id ?? next[0].id
    void updateColorOrder(colorGroupId, next, primaryImageId)
  }

  const colorGroups = [
    ...(product.colors ?? []).map((color) => ({
      id: color.id,
      name: color.name,
      hex: color.hex,
      images: product.images
        .filter((image) => image.colorId === color.id)
        .sort((first, second) =>
          Number(first.colorSortOrder ?? first.sortOrder) -
          Number(second.colorSortOrder ?? second.sortOrder),
        ),
    })),
    {
      id: '',
      name: 'General images',
      hex: null,
      images: product.images.filter((image) => !image.colorId),
    },
  ].filter((group) => group.images.length > 0 || group.id)

  return (
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div>
          <p className="admin-eyebrow">Product imagery</p>
          <h2>Product images</h2>
        </div>
      </div>
      <p className="admin-help">
        Upload JPEG, JPG, PNG, or WebP files up to 5 MB each. Existing image references must belong to this product in Cloudinary.
        Private payment receipts are never handled here.
      </p>
      <div className="admin-image-upload">
        <label className="admin-image-upload__picker">
          Select product images{colorId ? ` · ${product.colors.find((color) => color.id === colorId)?.name ?? ''}` : ''}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,.jpg,image/png,image/webp"
            multiple
            disabled={busy}
            onCancel={() => setReplaceImageId('')}
            onChange={selectFiles}
          />
        </label>
        <label>
          Alternative text
          <input maxLength={255} value={altText} onChange={(event) => setAltText(event.target.value)} />
        </label>
        {(product.colors ?? []).length > 0 && (
          <label>
            Assign to colour
            <select value={colorId} onChange={(event) => setUploadColor(event.target.value)}>
              <option value="">All colours / general image</option>
              {product.colors.map((color) => (
                <option key={color.id} value={color.id}>{color.name}</option>
              ))}
            </select>
          </label>
        )}
        {previewUrls.length > 0 && (
          <ul className="admin-image-previews" aria-label="Selected image previews">
            {previewUrls.map((previewUrl, index) => (
              <li key={previewUrl}>
                <img src={previewUrl} alt={`Preview ${index + 1}: ${selectedFiles[index].name}`} />
                <span>{selectedFiles[index].name}</span>
              </li>
            ))}
          </ul>
        )}
        {uploadProgress && (
          <div className="admin-image-upload__progress" role="status">
            <span>Uploading image {uploadProgress.index + 1} of {uploadProgress.total}: {uploadProgress.percent}%</span>
            <progress max="100" value={uploadProgress.percent}>{uploadProgress.percent}%</progress>
          </div>
        )}
        <button
          className="admin-button admin-button--primary"
          type="button"
          disabled={busy || selectedFiles.length === 0}
          onClick={uploadSelectedFiles}
        >
          {busy
            ? 'Uploading…'
            : `Upload ${selectedFiles.length || ''} selected image${selectedFiles.length === 1 ? '' : 's'}`}
        </button>
      </div>

      <div className="admin-form--separated">
        <h3 className="admin-image-upload__fallback-title">Or add an existing Cloudinary image for this product</h3>
        <form className="admin-form admin-form--grid" onSubmit={addImage}>
          <label className="admin-form__wide">
            Cloudinary image URL
            <input
              type="url"
              required
              maxLength={2048}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://res.cloudinary.com/..."
            />
          </label>
          <div className="admin-form__wide">
            <button className="admin-button admin-button--outline" type="submit" disabled={busy}>
              Add image reference
            </button>
          </div>
        </form>
      </div>

      {colorGroups.length > 0 ? (
        <div className="admin-product-image-groups">
          {colorGroups.map((group) => (
            <section className="admin-product-image-group" key={group.id || 'general'}>
              <h3>
                {group.hex && <i style={{ backgroundColor: group.hex }} aria-hidden="true" />}
                {group.name}
                <small>{group.images.length} image{group.images.length === 1 ? '' : 's'}</small>
              </h3>
              <button
                className="admin-button admin-button--outline admin-product-image-group__upload"
                type="button"
                disabled={busy}
                onClick={() => openColorPicker(group.id)}
              >
                Upload images for {group.name}
              </button>
              {group.images.length > 0 ? (
                <ol className="admin-image-list">
                  {group.images.map((image, index) => (
            <li key={image.id}>
              <img src={image.url} alt={image.altText || ''} loading="lazy" />
              <div>
                <strong>{image.isPrimary ? 'Primary image' : `Image ${index + 1}`}</strong>
                {image.colorName && <small>Colour: {image.colorName}</small>}
                <small>{image.altText || 'No alternative text'}</small>
                {image.storageProvider === 'cloudinary' && (
                  <small>
                    Cloudinary · {image.format?.toUpperCase() ?? 'image'}
                    {image.bytes ? ` · ${(image.bytes / 1024).toFixed(0)} KB` : ''}
                    {image.width && image.height ? ` · ${image.width} × ${image.height}` : ''}
                  </small>
                )}
                <a href={image.url} target="_blank" rel="noreferrer">Open image reference</a>
              </div>
              <div className="admin-button-row">
                <button className="admin-button admin-button--outline" type="button" disabled={busy || index === 0} onClick={() => moveImage(group.images, group.id, index, -1)} aria-label={`Move ${group.name} image ${index + 1} up`}>↑</button>
                <button className="admin-button admin-button--outline" type="button" disabled={busy || index === group.images.length - 1} onClick={() => moveImage(group.images, group.id, index, 1)} aria-label={`Move ${group.name} image ${index + 1} down`}>↓</button>
                <button className="admin-button admin-button--outline" type="button" disabled={busy} onClick={() => openColorPicker(group.id, image.id)}>
                  Replace
                </button>
                {!image.isColorPrimary && (
                  <button className="admin-button admin-button--outline" type="button" disabled={busy} onClick={() => updateColorOrder(group.id, group.images, image.id)}>
                    Make primary for {group.name}
                  </button>
                )}
                {!image.isPrimary && (
                  <button className="admin-button admin-button--outline" type="button" disabled={busy} onClick={() => updateOrder(product.images, image.id)}>
                    Make primary
                  </button>
                )}
                <button className="admin-button admin-button--quiet" type="button" disabled={busy} onClick={() => removeImage(image.id)}>
                  Remove
                </button>
              </div>
            </li>
                  ))}
                </ol>
              ) : (
                <p className="admin-empty-copy">No images assigned to this colour yet.</p>
              )}
            </section>
          ))}
        </div>
      ) : (
        <p className="admin-empty-copy">No image references have been added.</p>
      )}
      {error && <p className="admin-inline-error" role="alert">{error}</p>}
      {message && <p className="admin-success" role="status">{message}</p>}
    </section>
  )
}

export default AdminProductImages

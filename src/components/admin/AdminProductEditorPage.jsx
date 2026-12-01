import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import AdminMessage from './AdminMessage.jsx'
import AdminProductImages from './AdminProductImages.jsx'
import AdminProductVariants from './AdminProductVariants.jsx'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import {
  adminApi,
  getAdminImageUploadErrorMessage,
  uploadAdminImageDirect,
} from '../../services/adminApi.js'

const emptyForm = {
  name: '',
  slug: '',
  sku: '',
  description: '',
  categoryId: '',
  price: '',
  salePrice: '',
  status: 'draft',
  attributes: {
    fabric: '',
    fit: '',
    pattern: '',
    season: '',
    occasion: '',
    careInstructions: '',
    sizeGuide: '',
  },
}

function formFromProduct(product) {
  return {
    ...emptyForm,
    name: product.name,
    slug: product.slug,
    sku: product.sku,
    description: product.description,
    categoryId: product.category?.id ?? '',
    price: product.price,
    salePrice: product.salePrice ?? '',
    status: product.status,
    attributes: Object.fromEntries(
      Object.keys(emptyForm.attributes).map((field) => [
        field,
        product.attributes?.[field] ?? '',
      ]),
    ),
  }
}

function AdminProductEditorPage() {
  const { id } = useParams()
  return <ProductEditor key={id ?? 'new'} id={id} />
}

function ProductEditor({ id }) {
  const { csrfToken } = useAdminAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState(emptyForm)
  const [draftColors, setDraftColors] = useState([])
  const [draftSizes, setDraftSizes] = useState([])
  const [draftStock, setDraftStock] = useState({})
  const [draftImages, setDraftImages] = useState([])
  const previewUrls = useRef(new Set())
  const [categoriesState, setCategoriesState] = useState({ key: '', categories: [], error: null })
  const [productState, setProductState] = useState({ key: '', product: null, error: null })
  const [saving, setSaving] = useState(false)
  const [currency, setCurrency] = useState('PKR')
  const [statusSaving, setStatusSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const requestKey = id ?? 'new'
  const currentCategories = categoriesState.key === requestKey
  const currentProduct = !id || productState.key === requestKey
  const product = id && currentProduct ? productState.product : null
  const loadError = categoriesState.key === requestKey
    ? categoriesState.error
    : null
  const productLoadError = id && productState.key === requestKey
    ? productState.error
    : null

  useEffect(() => {
    if (!location.state?.editorNotice) return
    setMessage(location.state.editorNotice)
    navigate(location.pathname, { replace: true, state: null })
  }, [location.pathname, location.state, navigate])

  useEffect(() => () => {
    for (const previewUrl of previewUrls.current) URL.revokeObjectURL(previewUrl)
    previewUrls.current.clear()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    adminApi('/admin/company', { signal: controller.signal })
      .then(({ company }) => setCurrency(company.currency))
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const requests = [adminApi('/admin/categories', { signal: controller.signal })]
    if (id) requests.push(adminApi(`/admin/products/${id}`, { signal: controller.signal }))
    Promise.all(requests)
      .then(([{ categories }, productResponse]) => {
        setCategoriesState({ key: requestKey, categories, error: null })
        if (id) {
          setProductState({ key: requestKey, product: productResponse.product, error: null })
          setForm(formFromProduct(productResponse.product))
        }
      })
      .catch((requestError) => {
        if (requestError?.name === 'AbortError') return
        setCategoriesState({ key: requestKey, categories: [], error: requestError })
        if (id) setProductState({ key: requestKey, product: null, error: requestError })
      })
    return () => controller.abort()
  }, [id, requestKey])

  const refreshProduct = useCallback(async () => {
    if (!id) return
    const { product: freshProduct } = await adminApi(`/admin/products/${id}`)
    setProductState({ key: requestKey, product: freshProduct, error: null })
  }, [id, requestKey])

  function setField(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  function setAttribute(field, value) {
    setForm((current) => ({
      ...current,
      attributes: { ...current.attributes, [field]: value },
    }))
  }

  function selectDraftImages(event) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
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
      return
    }
    if (files.length + draftImages.length > 100) {
      setError('A product can have up to 100 images.')
      return
    }

    setError('')
    setDraftImages((current) => [
      ...current,
      ...files.map((file) => {
        const previewUrl = URL.createObjectURL(file)
        previewUrls.current.add(previewUrl)
        return { file, previewUrl, altText: '', colorIndex: '' }
      }),
    ])
  }

  function updateDraftImage(index, field, value) {
    setDraftImages((current) => current.map((image, imageIndex) =>
      imageIndex === index ? { ...image, [field]: value } : image,
    ))
  }

  function removeDraftImage(index) {
    const image = draftImages[index]
    if (image) {
      URL.revokeObjectURL(image.previewUrl)
      previewUrls.current.delete(image.previewUrl)
    }
    setDraftImages((current) => current.filter((_, imageIndex) => imageIndex !== index))
  }

  function removeDraftColor(index) {
    setDraftColors((current) => current.filter((_, colorIndex) => colorIndex !== index))
    setDraftImages((current) => current.map((image) => ({
      ...image,
      colorIndex: image.colorIndex === ''
        ? ''
        : Number(image.colorIndex) === index
          ? ''
          : Number(image.colorIndex) > index
            ? String(Number(image.colorIndex) - 1)
            : image.colorIndex,
    })))
    setDraftStock((current) => Object.fromEntries(
      Object.entries(current).flatMap(([key, quantity]) => {
        const [colorIndex, sizeIndex] = key.split(':').map(Number)
        if (colorIndex === index) return []
        return [[`${colorIndex > index ? colorIndex - 1 : colorIndex}:${sizeIndex}`, quantity]]
      }),
    ))
  }

  function removeDraftSize(index) {
    setDraftSizes((current) => current.filter((_, sizeIndex) => sizeIndex !== index))
    setDraftStock((current) => Object.fromEntries(
      Object.entries(current).flatMap(([key, quantity]) => {
        const [colorIndex, sizeIndex] = key.split(':').map(Number)
        if (sizeIndex === index) return []
        return [[`${colorIndex}:${sizeIndex > index ? sizeIndex - 1 : sizeIndex}`, quantity]]
      }),
    ))
  }

  function updateDraftColor(index, field, value) {
    setDraftColors((current) => current.map((color, colorIndex) =>
      colorIndex === index ? { ...color, [field]: value } : color,
    ))
  }

  async function saveProduct(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setSaving(true)
    const body = {
      name: form.name,
      slug: form.slug,
      sku: form.sku,
      description: form.description,
      categoryId: form.categoryId || null,
      price: form.price,
      salePrice: form.salePrice || null,
      attributes: Object.fromEntries(
        Object.entries(form.attributes).map(([field, value]) => [field, value || null]),
      ),
    }

    let createdProduct = null
    try {
      if (id) {
        const { product: updatedProduct } = await adminApi(`/admin/products/${id}`, {
          method: 'PATCH',
          csrfToken,
          body,
        })
        setProductState({ key: requestKey, product: updatedProduct, error: null })
        setForm(formFromProduct(updatedProduct))
        setMessage('Product details saved.')
      } else {
        const colors = draftColors.map((color) => ({
          name: color.name.trim(),
          colorHex: color.hex,
        }))
        const sizes = draftSizes.map((size) => size.trim()).filter(Boolean)
        const colorNames = colors.map((color) => color.name.toLowerCase())
        const sizeNames = sizes.map((size) => size.toLowerCase())

        if (colors.some((color) => !color.name || !/^#[0-9a-fA-F]{6}$/.test(color.colorHex))) {
          throw new Error('Enter a name and a valid HEX value for every product colour.')
        }
        if (new Set(colorNames).size !== colorNames.length) {
          throw new Error('Each product colour name must be unique.')
        }
        if (draftSizes.some((size) => !size.trim())) {
          throw new Error('Complete or remove every size field before saving.')
        }
        if (new Set(sizeNames).size !== sizeNames.length) {
          throw new Error('Each product size must be unique.')
        }
        if (sizes.length > 0 && colors.length === 0) {
          throw new Error('Add at least one product colour before adding sizes.')
        }
        for (const colorIndex of colors.keys()) {
          for (const [sizeIndex] of sizes.entries()) {
            const quantity = Number(draftStock[`${colorIndex}:${sizeIndex}`] ?? 0)
            if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1000000) {
              throw new Error('Variant stock must be a whole number between 0 and 1,000,000.')
            }
          }
        }

        const { product: newProduct } = await adminApi('/admin/products', {
          method: 'POST',
          csrfToken,
          body: { ...body, status: form.status },
        })
        createdProduct = newProduct
        const savedColors = []
        for (const color of colors) {
          const { color: savedColor } = await adminApi(
            `/admin/products/${newProduct.id}/colors`,
            { method: 'POST', csrfToken, body: color },
          )
          savedColors.push(savedColor)
        }

        for (const [colorIndex, color] of savedColors.entries()) {
          for (const [sizeIndex, size] of sizes.entries()) {
            await adminApi(`/admin/products/${newProduct.id}/variants`, {
              method: 'POST',
              csrfToken,
              body: {
                sku: `${newProduct.sku}-C${colorIndex + 1}-S${sizeIndex + 1}`,
                size,
                colorId: color.id,
                quantity: Number(draftStock[`${colorIndex}:${sizeIndex}`] ?? 0),
                lowStockThreshold: 5,
              },
            })
          }
        }

        const uploadedImages = []
        for (const image of draftImages) {
          const { image: savedImage } = await uploadAdminImageDirect(
            `/admin/products/${newProduct.id}/images/upload`,
            {
              file: image.file,
              altText: image.altText,
              colorId: image.colorIndex === ''
                ? undefined
                : savedColors[Number(image.colorIndex)]?.id,
              csrfToken,
            },
          )
          uploadedImages.push(savedImage)
        }
        if (uploadedImages.length > 0) {
          await adminApi(`/admin/products/${newProduct.id}/images/order`, {
            method: 'PATCH',
            csrfToken,
            body: {
              imageIds: uploadedImages.map((image) => image.id),
              primaryImageId: uploadedImages[0].id,
            },
          })
        }

        navigate(`/admin/products/${newProduct.id}/edit`, {
          replace: true,
          state: { editorNotice: 'Product, colors, sizes, stock, and selected images were saved.' },
        })
      }
    } catch (requestError) {
      const message = createdProduct
        ? `Product ${createdProduct.name} was created, but some details may still need saving. ${requestError.code ? getAdminImageUploadErrorMessage(requestError) : requestError.message}`
        : requestError.message
      if (createdProduct) {
        navigate(`/admin/products/${createdProduct.id}/edit`, {
          replace: true,
          state: { editorNotice: message },
        })
      } else {
        setError(message)
      }
    } finally {
      setSaving(false)
    }
  }

  async function updateStatus(status) {
    if (!product) return
    setError('')
    setMessage('')
    setStatusSaving(true)
    try {
      const { product: updated } = await adminApi(`/admin/products/${id}/status`, {
        method: 'PATCH',
        csrfToken,
        body: { status },
      })
      setProductState((current) => ({
        ...current,
        product: { ...current.product, status: updated.status },
      }))
      setMessage(`Product status changed to ${updated.status}.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setStatusSaving(false)
    }
  }

  if (!currentCategories || (id && !currentProduct)) {
    return <div className="admin-loading" role="status">Loading product details…</div>
  }
  if (loadError || productLoadError) {
    return (
      <AdminMessage
        title="The product editor could not be loaded."
        description={(loadError ?? productLoadError).message}
      />
    )
  }
  if (id && productState.key === requestKey && !product) {
    return <AdminMessage title="Product not found." description="This product may have been removed." />
  }

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">{id ? 'Edit catalogue entry' : 'New catalogue entry'}</p>
          <h1>{id ? product?.name ?? 'Edit product' : 'Create a product'}</h1>
          <p>Product changes are saved to the RIVELUNE database.</p>
        </div>
        <Link className="admin-button admin-button--outline" to="/admin/products">Back to products</Link>
      </header>

      <section className="admin-panel">
        {id && product && (
          <div className="admin-status-editor">
            <div>
              <span className="admin-eyebrow">Publication status</span>
              <span className={`admin-status admin-status--${product.status}`}>{product.status}</span>
            </div>
            <label>
              Change status
              <select value={product.status} disabled={statusSaving} onChange={(event) => updateStatus(event.target.value)}>
                <option value="draft">Draft · not public</option>
                <option value="active">Published · public</option>
                <option value="archived">Archived · not public</option>
              </select>
            </label>
          </div>
        )}

        <form className="admin-form admin-form--grid" onSubmit={saveProduct}>
          <label>
            Product name
            <input required maxLength={180} value={form.name} onChange={(event) => setField('name', event.target.value)} />
          </label>
          <label>
            Slug
            <input required maxLength={200} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={form.slug} onChange={(event) => setField('slug', event.target.value)} />
          </label>
          <label>
            Product SKU
            <input required maxLength={80} value={form.sku} onChange={(event) => setField('sku', event.target.value)} />
          </label>
          <label>
            Category
            <select value={form.categoryId} onChange={(event) => setField('categoryId', event.target.value)}>
              <option value="">Uncategorised</option>
              {categoriesState.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.parentCategory ? `${category.parentCategory.name} / ` : ''}{category.name}
                  {!category.isActive ? ' · inactive' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Regular price · {currency}
            <input required type="text" inputMode="decimal" pattern="\d{1,10}(?:\.\d{1,2})?" placeholder="12900.00" value={form.price} onChange={(event) => setField('price', event.target.value)} />
          </label>
          <label>
            Sale price · optional
            <input type="text" inputMode="decimal" pattern="\d{1,10}(?:\.\d{1,2})?" placeholder="Leave blank for no sale" value={form.salePrice} onChange={(event) => setField('salePrice', event.target.value)} />
          </label>
          {!id && (
            <label>
              Initial status
              <select value={form.status} onChange={(event) => setField('status', event.target.value)}>
                <option value="draft">Save as draft</option>
                <option value="active">Publish now</option>
              </select>
            </label>
          )}
          <label className="admin-form__wide">
            Description
            <textarea required rows={5} maxLength={20000} value={form.description} onChange={(event) => setField('description', event.target.value)} />
          </label>
          <label>Fabric<input maxLength={160} value={form.attributes.fabric} onChange={(event) => setAttribute('fabric', event.target.value)} /></label>
          <label>Fit<input maxLength={160} value={form.attributes.fit} onChange={(event) => setAttribute('fit', event.target.value)} /></label>
          <label>Pattern<input maxLength={120} value={form.attributes.pattern} onChange={(event) => setAttribute('pattern', event.target.value)} /></label>
          <label>Season<input maxLength={120} value={form.attributes.season} onChange={(event) => setAttribute('season', event.target.value)} /></label>
          <label>Occasion<input maxLength={160} value={form.attributes.occasion} onChange={(event) => setAttribute('occasion', event.target.value)} /></label>
          <label className="admin-form__wide">Care instructions<textarea rows={2} maxLength={5000} value={form.attributes.careInstructions} onChange={(event) => setAttribute('careInstructions', event.target.value)} /></label>
          <label className="admin-form__wide">Size guide<textarea rows={2} maxLength={5000} value={form.attributes.sizeGuide} onChange={(event) => setAttribute('sizeGuide', event.target.value)} /></label>
          {!id && (
            <>
              <section className="admin-product-options admin-form__wide" aria-labelledby="create-colors-heading">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-eyebrow">Product-specific options</p>
                    <h2 id="create-colors-heading">Colors</h2>
                  </div>
                  <button
                    className="admin-button admin-button--outline"
                    type="button"
                    onClick={() => setDraftColors((current) => [...current, { name: '', hex: '#000000' }])}
                  >
                    Add Color
                  </button>
                </div>
                {draftColors.length === 0 ? (
                  <p className="admin-empty-copy">Add colors for this product. They are not shared with other products.</p>
                ) : draftColors.map((color, index) => (
                  <div className="admin-product-option-row" key={`color-${index}`}>
                    <label>
                      Color name
                      <input
                        required
                        maxLength={80}
                        value={color.name}
                        onChange={(event) => updateDraftColor(index, 'name', event.target.value)}
                      />
                    </label>
                    <label>
                      HEX color
                      <input
                        type="text"
                        required
                        pattern="#[0-9a-fA-F]{6}"
                        maxLength={7}
                        value={color.hex}
                        onChange={(event) => updateDraftColor(index, 'hex', event.target.value)}
                      />
                    </label>
                    <label>
                      Choose color
                      <input
                        aria-label={`Choose HEX for color ${index + 1}`}
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(color.hex) ? color.hex : '#000000'}
                        onChange={(event) => updateDraftColor(index, 'hex', event.target.value)}
                      />
                    </label>
                    <button
                      className="admin-button admin-button--quiet"
                      type="button"
                      aria-label={`Remove color ${color.name || index + 1}`}
                        onClick={() => removeDraftColor(index)}
                    >
                      Remove Color
                    </button>
                  </div>
                ))}
              </section>

              <section className="admin-product-options admin-form__wide" aria-labelledby="create-sizes-heading">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-eyebrow">Product-specific options</p>
                    <h2 id="create-sizes-heading">Sizes</h2>
                  </div>
                  <button
                    className="admin-button admin-button--outline"
                    type="button"
                    onClick={() => setDraftSizes((current) => [...current, ''])}
                    disabled={draftColors.length === 0}
                  >
                    Add Size
                  </button>
                </div>
                {draftColors.length === 0 && (
                  <p className="admin-help">Add at least one color before defining size variants.</p>
                )}
                {draftSizes.map((size, index) => (
                  <div className="admin-product-option-row" key={`size-${index}`}>
                    <label>
                      Size (standard or custom)
                      <input
                        required
                        maxLength={50}
                        value={size}
                        onChange={(event) => setDraftSizes((current) =>
                          current.map((item, sizeIndex) =>
                            sizeIndex === index ? event.target.value : item,
                          ),
                        )}
                      />
                    </label>
                    <button
                      className="admin-button admin-button--quiet"
                      type="button"
                      aria-label={`Remove size ${size || index + 1}`}
                      onClick={() => removeDraftSize(index)}
                    >
                      Remove Size
                    </button>
                  </div>
                ))}
                {draftColors.length > 0 && draftSizes.length > 0 && (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead><tr><th>Color</th><th>Size</th><th>Opening stock</th></tr></thead>
                      <tbody>
                        {draftColors.flatMap((color, colorIndex) => draftSizes.map((size, sizeIndex) => (
                          <tr key={`${colorIndex}:${sizeIndex}`}>
                            <td>{color.name || `Color ${colorIndex + 1}`}</td>
                            <td>{size || `Size ${sizeIndex + 1}`}</td>
                            <td>
                              <input
                                aria-label={`${color.name || `Color ${colorIndex + 1}`} ${size || `size ${sizeIndex + 1}`} opening stock`}
                                type="number"
                                min="0"
                                max="1000000"
                                step="1"
                                value={draftStock[`${colorIndex}:${sizeIndex}`] ?? '0'}
                                onChange={(event) => setDraftStock((current) => ({
                                  ...current,
                                  [`${colorIndex}:${sizeIndex}`]: event.target.value,
                                }))}
                              />
                            </td>
                          </tr>
                        )))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="admin-product-options admin-form__wide" aria-labelledby="create-images-heading">
                <div className="admin-panel-heading">
                  <div>
                    <p className="admin-eyebrow">Product imagery</p>
                    <h2 id="create-images-heading">Product Images</h2>
                  </div>
                </div>
                <p className="admin-help">Choose JPEG, PNG, or WebP files up to 5 MB each. Images upload to the configured private product-image provider after the product is created.</p>
                <label>
                  Upload images from your computer
                  <input
                    type="file"
                    accept="image/jpeg,.jpg,image/png,image/webp"
                    multiple
                    disabled={saving}
                    onChange={selectDraftImages}
                  />
                </label>
                {draftImages.length > 0 && (
                  <ol className="admin-image-previews" aria-label="Product image previews">
                    {draftImages.map((image, index) => (
                      <li key={image.previewUrl}>
                        <img src={image.previewUrl} alt={`Preview ${index + 1}`} />
                        <label>
                          Alternative text
                          <input
                            maxLength={255}
                            value={image.altText}
                            onChange={(event) => updateDraftImage(index, 'altText', event.target.value)}
                          />
                        </label>
                        {draftColors.length > 0 && (
                          <label>
                            Assign to color (optional)
                            <select
                              value={image.colorIndex}
                              onChange={(event) => updateDraftImage(index, 'colorIndex', event.target.value)}
                            >
                              <option value="">All colors / general image</option>
                              {draftColors.map((color, colorIndex) => (
                                <option key={colorIndex} value={colorIndex}>
                                  {color.name || `Color ${colorIndex + 1}`}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label className="admin-image-primary-choice">
                          <input
                            type="radio"
                            name="primary-product-image"
                            checked={index === 0}
                            onChange={() => setDraftImages((current) => {
                              const selected = current[index]
                              return [selected, ...current.filter((_, imageIndex) => imageIndex !== index)]
                            })}
                          />
                          Primary product image
                        </label>
                        <button
                          className="admin-button admin-button--quiet"
                          type="button"
                          onClick={() => removeDraftImage(index)}
                        >
                          Remove image
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}
          {error && <p className="admin-inline-error admin-form__wide" role="alert">{error}</p>}
          {message && <p className="admin-success admin-form__wide" role="status">{message}</p>}
          <div className="admin-form__wide">
            <button className="admin-button admin-button--primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : id ? 'Save product changes' : 'Create product'}
            </button>
          </div>
        </form>
      </section>

      {product && (
        <>
          <AdminProductImages product={product} onRefresh={refreshProduct} />
          <AdminProductVariants product={product} onRefresh={refreshProduct} />
        </>
      )}
    </section>
  )
}

export default AdminProductEditorPage

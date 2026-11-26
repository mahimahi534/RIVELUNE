function colorName(selection) {
  return typeof selection === 'object' && selection !== null
    ? selection.name
    : selection
}

function sameColor(first, second) {
  return String(colorName(first) ?? '').trim().toLowerCase() ===
    String(colorName(second) ?? '').trim().toLowerCase()
}

export function getColorVariants(product, selectedColor) {
  return (product?.variants ?? []).filter((variant) => {
    if (variant.colorId != null && selectedColor?.id != null) {
      return String(variant.colorId) === String(selectedColor.id)
    }
    return sameColor(variant.color, selectedColor)
  })
}

export function getAvailableColor(product) {
  const colors = product?.colors ?? []
  return colors.find((color) =>
    color.available !== false &&
    getColorVariants(product, color).some((variant) => variant.stock > 0),
  ) ?? colors[0] ?? null
}

function imageMatchesColor(image, selectedColor) {
  if (image.colorId != null && selectedColor?.id != null) {
    return String(image.colorId) === String(selectedColor.id)
  }
  return image.colorId == null && image.colorName &&
    sameColor(image.colorName, selectedColor)
}

function colorImageOrder(first, second) {
  return Number(Boolean(second.isColorPrimary)) - Number(Boolean(first.isColorPrimary)) ||
    Number(first.colorSortOrder ?? first.sortOrder ?? 0) -
      Number(second.colorSortOrder ?? second.sortOrder ?? 0)
}

function generalImageOrder(first, second) {
  return Number(Boolean(second.isPrimary)) - Number(Boolean(first.isPrimary)) ||
    Number(first.sortOrder ?? 0) - Number(second.sortOrder ?? 0)
}

export function getColorImages(product, selectedColor) {
  const images = product?.images ?? []
  const colorImages = images.filter((image) => imageMatchesColor(image, selectedColor))
  if (colorImages.length > 0) return [...colorImages].sort(colorImageOrder)
  return images
    .filter((image) => image.colorId == null && !image.colorName)
    .sort(generalImageOrder)
}

export function getVariantImage(product, variant) {
  const images = product?.images ?? []
  const selectedColor = { id: variant?.colorId, name: variant?.color }
  const colorImage = getColorImages(product, selectedColor)[0]
  if (colorImage) return colorImage
  const hasColorTaggedImages = images.some((image) => image.colorId != null || image.colorName)
  return hasColorTaggedImages ? null : images[0] ?? null
}

export function getSelectedVariant(product, selectedColor, size) {
  return getColorVariants(product, selectedColor).find((variant) =>
    variant.size === size && variant.stock > 0,
  ) ?? null
}

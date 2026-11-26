const imageUrl = (photoId, width = 900) =>
  `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=${width}&q=85`

const createVariants = (sku, sizes, colors, stockCounts) =>
  colors.flatMap((color, colorIndex) =>
    sizes.map((size, sizeIndex) => {
      const stock = stockCounts[colorIndex * sizes.length + sizeIndex]
      const variantSku = `${sku}-${color.name}-${size}`
        .replace(/[^a-z0-9-]/gi, '')
        .toUpperCase()

      return {
        sku: variantSku,
        size,
        color: color.name,
        stock,
      }
    }),
  )

const createProduct = (definition) => {
  const images = definition.photoIds.map((photoId, index) => ({
    src: imageUrl(photoId, index === 0 ? 1200 : 900),
    alt:
      definition.imageAlts[index] ??
      `Alternate illustrative fashion image for ${definition.name}`,
  }))

  return {
    ...definition,
    slug: definition.id,
    image: images[0].src,
    imageAlt: images[0].alt,
    images,
    variants: createVariants(
      definition.sku,
      definition.sizes,
      definition.colors,
      definition.stockCounts,
    ),
  }
}

const productDefinitions = [
  {
    id: 'the-relaxed-tee',
    sku: 'RL-WT-001',
    name: 'The Relaxed Tee',
    gender: 'women',
    category: 'Tops',
    label: 'WOMEN · EVERYDAY ESSENTIALS',
    price: 12900,
    description:
      'An easy everyday shape with a softly relaxed silhouette. A versatile starting point for the pieces already in your wardrobe.',
    fabric: 'Cotton jersey',
    fit: 'Relaxed fit · designed for easy movement',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['XS', 'S', 'M', 'L'],
    colors: [
      { name: 'Oat', hex: '#d8cbb7' },
      { name: 'Ink', hex: '#272a29' },
    ],
    stockCounts: [8, 10, 7, 5, 6, 0, 4, 2],
    photoIds: [
      'photo-1503342217505-b0a15ec3261c',
      'photo-1515886657613-9f3515b0c78f',
      'photo-1529139574466-a303027c1d8b',
    ],
    imageAlts: [
      'Model in a relaxed T-shirt and denim',
      'Illustrative street-style look in an easy silhouette',
      'Illustrative contemporary fashion look',
    ],
    tag: 'DEMO STYLE',
    createdAt: '2026-10-12',
  },
  {
    id: 'soft-structure-blazer',
    sku: 'RL-WO-004',
    name: 'Soft Structure Blazer',
    gender: 'women',
    category: 'Outerwear',
    label: 'WOMEN · MODERN TAILORING',
    price: 32900,
    description:
      'A considered layer with clean lines and a little room to make it your own. Shown with an illustrative editorial outfit.',
    fabric: 'Demo fabric: cotton blend',
    fit: 'Easy tailored fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['S', 'M', 'L'],
    colors: [
      { name: 'Sand', hex: '#c9baa5' },
      { name: 'Slate', hex: '#727b7a' },
    ],
    stockCounts: [2, 1, 1, 0, 1, 0],
    photoIds: [
      'photo-1539109136881-3be0616acf4b',
      'photo-1515886657613-9f3515b0c78f',
      'photo-1529139574466-a303027c1d8b',
    ],
    imageAlts: [
      'Model in a modern tailored look',
      'Illustrative street-style fashion look',
      'Illustrative contemporary fashion look',
    ],
    tag: '',
    createdAt: '2026-09-22',
  },
  {
    id: 'the-classic-shirt',
    sku: 'RL-MS-002',
    name: 'The Classic Shirt',
    gender: 'men',
    category: 'Shirts',
    label: 'MEN · MODERN TAILORING',
    price: 18900,
    description:
      'A clean, versatile shirt for the days that call for a little polish. Layer it, wear it open, or keep things classic.',
    fabric: 'Demo fabric: cotton poplin',
    fit: 'Regular fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['S', 'M', 'L', 'XL'],
    colors: [
      { name: 'White', hex: '#f1f0eb' },
      { name: 'Navy', hex: '#293d50' },
    ],
    stockCounts: [12, 9, 7, 5, 11, 8, 2, 1],
    photoIds: [
      'photo-1598033129183-c4f50c736f10',
      'photo-1519085360753-af0119f7cbe7',
      'photo-1617137968427-85924c800a22',
    ],
    imageAlts: [
      'A crisp white shirt styled with a dark tie',
      'Illustrative modern menswear look',
      'Illustrative contemporary tailored look',
    ],
    tag: 'DEMO STYLE',
    createdAt: '2026-11-02',
  },
  {
    id: 'relaxed-straight-trouser',
    sku: 'RL-UT-006',
    name: 'Relaxed Straight Trouser',
    gender: 'unisex',
    category: 'Trousers',
    label: 'UNISEX · MODERN TAILORING',
    price: 21500,
    description:
      'A straight, relaxed shape with an easy feel from morning plans to late ones. This inclusive fit is part of the demo collection.',
    fabric: 'Demo fabric: twill blend',
    fit: 'Relaxed straight fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['XS', 'S', 'M', 'L'],
    colors: [
      { name: 'Olive', hex: '#777c62' },
      { name: 'Stone', hex: '#b5aa98' },
    ],
    stockCounts: [7, 8, 5, 2, 6, 2, 1, 0],
    photoIds: [
      'photo-1617137968427-85924c800a22',
      'photo-1490481651871-ab68de25d43d',
      'photo-1512436991641-6745cdb1723f',
    ],
    imageAlts: [
      'Contemporary tailoring in a muted palette',
      'Illustrative wardrobe styling in natural tones',
      'Illustrative ready-to-wear collection',
    ],
    tag: '',
    createdAt: '2026-10-04',
  },
  {
    id: 'the-golden-hour-set',
    sku: 'RL-WC-007',
    name: 'The Golden Hour Set',
    gender: 'women',
    category: 'Co-ords',
    label: 'WOMEN · EASY LAYERS',
    price: 29800,
    description:
      'A matching look that brings a little colour to everyday dressing. All product photography and availability here are illustrative.',
    fabric: 'Demo fabric: lightweight cotton blend',
    fit: 'Relaxed matching set',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['S', 'M', 'L'],
    colors: [
      { name: 'Marigold', hex: '#dba91f' },
      { name: 'Ink', hex: '#272a29' },
    ],
    stockCounts: [3, 1, 0, 2, 0, 0],
    photoIds: [
      'photo-1515886657613-9f3515b0c78f',
      'photo-1503342217505-b0a15ec3261c',
      'photo-1529139574466-a303027c1d8b',
    ],
    imageAlts: [
      'Model wearing a bright yellow matching look',
      'Illustrative everyday fashion look',
      'Illustrative city-ready fashion look',
    ],
    tag: 'NEW · DEMO',
    createdAt: '2026-11-18',
  },
  {
    id: 'daylight-carryall',
    sku: 'RL-UA-008',
    name: 'Daylight Carryall',
    gender: 'unisex',
    category: 'Accessories',
    label: 'ACCESSORIES · EVERYDAY',
    price: 24500,
    description:
      'An illustrative everyday carryall from the RIVELUNE demo edit. Colour and sizing options are examples, not live inventory.',
    fabric: 'Demo material: textured synthetic',
    fit: 'One size',
    care: 'Demo product details · refer to the product label for real care guidance.',
    sizes: ['One Size'],
    colors: [
      { name: 'Tomato', hex: '#c94b3f' },
      { name: 'Espresso', hex: '#493b34' },
    ],
    stockCounts: [0, 0],
    photoIds: [
      'photo-1584917865442-de89df76afd3',
      'photo-1475180098004-ca77a66827be',
      'photo-1490481651871-ab68de25d43d',
    ],
    imageAlts: [
      'Structured red carryall shown as an illustrative product image',
      'Illustrative accessory styling',
      'Illustrative wardrobe styling',
    ],
    tag: 'NEW · DEMO',
    createdAt: '2026-11-15',
  },
  {
    id: 'the-column-dress',
    sku: 'RL-WD-009',
    name: 'The Column Dress',
    gender: 'women',
    category: 'Dresses',
    label: 'WOMEN · OCCASION',
    price: 28900,
    description:
      'A fluid occasion silhouette with a simple, unfussy point of view. The images and product details are for preview only.',
    fabric: 'Demo fabric: viscose blend',
    fit: 'Easy column fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['XS', 'S', 'M', 'L'],
    colors: [
      { name: 'Floral', hex: '#caa9a2' },
      { name: 'Midnight', hex: '#303b4a' },
    ],
    stockCounts: [4, 9, 3, 7, 1, 0, 2, 0],
    photoIds: [
      'photo-1496747611176-843222e1e57c',
      'photo-1539109136881-3be0616acf4b',
      'photo-1503342217505-b0a15ec3261c',
    ],
    imageAlts: [
      'Model in a flowing contemporary dress',
      'Illustrative fashion portrait',
      'Illustrative everyday fashion look',
    ],
    tag: 'NEW · DEMO',
    createdAt: '2026-11-10',
  },
  {
    id: 'the-color-block-layer',
    sku: 'RL-WO-010',
    name: 'The Color-Block Layer',
    gender: 'women',
    category: 'Outerwear',
    label: 'WOMEN · EASY LAYERS',
    price: 19800,
    description:
      'A relaxed statement layer for a little contrast in the everyday. Shown here with illustrative editorial imagery.',
    fabric: 'Demo fabric: cotton blend',
    fit: 'Relaxed fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['S', 'M', 'L'],
    colors: [
      { name: 'Red', hex: '#b3483f' },
      { name: 'Black', hex: '#292b2a' },
    ],
    stockCounts: [5, 3, 1, 4, 2, 1],
    photoIds: [
      'photo-1529139574466-a303027c1d8b',
      'photo-1539109136881-3be0616acf4b',
      'photo-1515886657613-9f3515b0c78f',
    ],
    imageAlts: [
      'A bold, city-ready look in red and black',
      'Illustrative modern fashion look',
      'Illustrative street-style look',
    ],
    tag: 'NEW · DEMO',
    createdAt: '2026-11-06',
  },
  {
    id: 'the-everyday-shirt',
    sku: 'RL-WT-011',
    name: 'The Everyday Shirt',
    gender: 'women',
    category: 'Tops',
    label: 'WOMEN · EVERYDAY',
    price: 14500,
    description:
      'A versatile wardrobe staple with a light, easy feel. It is an illustrative demo listing, not a live product offer.',
    fabric: 'Demo fabric: cotton poplin',
    fit: 'Regular fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['XS', 'S', 'M', 'L'],
    colors: [
      { name: 'White', hex: '#f1f0eb' },
      { name: 'Oat', hex: '#d8cbb7' },
    ],
    stockCounts: [10, 8, 2, 9, 4, 1, 0, 0],
    photoIds: [
      'photo-1490481651871-ab68de25d43d',
      'photo-1598033129183-c4f50c736f10',
      'photo-1503342217505-b0a15ec3261c',
    ],
    imageAlts: [
      'Carefully styled everyday wardrobe pieces',
      'Illustrative shirt styling',
      'Illustrative everyday fashion look',
    ],
    tag: 'DEMO FAVOURITE',
    createdAt: '2026-08-20',
  },
  {
    id: 'the-weekend-layer',
    sku: 'RL-MK-012',
    name: 'The Weekend Layer',
    gender: 'men',
    category: 'Knitwear',
    label: 'MEN · EASY LAYERS',
    price: 17200,
    description:
      'A soft-looking layer for easy days and cooler evenings. The listed fabric and stock are illustrative demo values.',
    fabric: 'Demo fabric: cotton knit',
    fit: 'Easy regular fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['S', 'M', 'L', 'XL'],
    colors: [
      { name: 'Stone', hex: '#b5aa98' },
      { name: 'Olive', hex: '#777c62' },
    ],
    stockCounts: [2, 2, 1, 0, 1, 2, 0, 0],
    photoIds: [
      'photo-1512436991641-6745cdb1723f',
      'photo-1618354691373-d851c5c3a990',
      'photo-1519085360753-af0119f7cbe7',
    ],
    imageAlts: [
      'A rail of easy layers in neutral tones',
      'Illustrative casual menswear look',
      'Illustrative modern menswear look',
    ],
    tag: 'DEMO FAVOURITE',
    createdAt: '2026-07-14',
  },
  {
    id: 'the-everywhere-trouser',
    sku: 'RL-WT-013',
    name: 'The Everywhere Trouser',
    gender: 'women',
    category: 'Trousers',
    label: 'WOMEN · MODERN TAILORING',
    price: 18500,
    description:
      'An easy-to-style tailored shape for days that move between plans. Demo variants are shown for preview only.',
    fabric: 'Demo fabric: twill blend',
    fit: 'Straight fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['XS', 'S', 'M', 'L'],
    colors: [
      { name: 'Ink', hex: '#272a29' },
      { name: 'Cocoa', hex: '#806452' },
    ],
    stockCounts: [6, 8, 2, 5, 3, 1, 0, 0],
    photoIds: [
      'photo-1483985988355-763728e1935b',
      'photo-1490481651871-ab68de25d43d',
      'photo-1539109136881-3be0616acf4b',
    ],
    imageAlts: [
      'A polished, wearable contemporary fashion look',
      'Illustrative wardrobe styling',
      'Illustrative tailored fashion look',
    ],
    tag: 'DEMO FAVOURITE',
    createdAt: '2026-06-08',
  },
  {
    id: 'the-tailored-jacket',
    sku: 'RL-MO-014',
    name: 'The Tailored Jacket',
    gender: 'men',
    category: 'Outerwear',
    label: 'MEN · MODERN TAILORING',
    price: 22900,
    description:
      'A considered finishing layer with a clean, modern profile. This demo listing is not connected to real stock.',
    fabric: 'Demo fabric: structured cotton blend',
    fit: 'Regular tailored fit',
    care: 'Demo product details · follow the care label on a real garment.',
    sizes: ['S', 'M', 'L'],
    colors: [
      { name: 'Ink', hex: '#272a29' },
      { name: 'Taupe', hex: '#9b8974' },
    ],
    stockCounts: [9, 6, 4, 7, 4, 2],
    photoIds: [
      'photo-1519085360753-af0119f7cbe7',
      'photo-1617137968427-85924c800a22',
      'photo-1598033129183-c4f50c736f10',
    ],
    imageAlts: [
      'Modern tailored jacket in a warm neutral tone',
      'Illustrative contemporary menswear look',
      'Illustrative classic menswear styling',
    ],
    tag: 'DEMO FAVOURITE',
    createdAt: '2026-05-01',
  },
].map(createProduct)

const productById = new Map(productDefinitions.map((product) => [product.id, product]))

const completeLookProductIds = {
  'the-relaxed-tee': ['the-everywhere-trouser', 'soft-structure-blazer'],
  'soft-structure-blazer': ['the-relaxed-tee', 'the-everywhere-trouser'],
  'the-classic-shirt': ['the-tailored-jacket', 'the-weekend-layer'],
  'relaxed-straight-trouser': ['the-classic-shirt', 'the-tailored-jacket'],
  'the-golden-hour-set': ['the-everywhere-trouser', 'the-relaxed-tee'],
  'daylight-carryall': ['the-column-dress', 'the-everyday-shirt'],
  'the-column-dress': ['daylight-carryall', 'the-tailored-jacket'],
  'the-color-block-layer': ['the-everyday-shirt', 'the-everywhere-trouser'],
  'the-everyday-shirt': ['the-everywhere-trouser', 'daylight-carryall'],
  'the-weekend-layer': ['the-classic-shirt', 'relaxed-straight-trouser'],
  'the-everywhere-trouser': ['the-relaxed-tee', 'the-golden-hour-set'],
  'the-tailored-jacket': ['the-classic-shirt', 'the-weekend-layer'],
}

const selectProducts = (ids) =>
  ids.map((id) => {
    const product = productById.get(id)
    if (!product) {
      throw new Error(`Homepage demo product "${id}" is missing from the catalogue.`)
    }

    return product
  })

export const allProducts = productDefinitions
export const getCompleteLookProducts = (product) =>
  (completeLookProductIds[product.id] ?? []).map((id) => {
    const recommended = productById.get(id)
    if (!recommended) {
      throw new Error(`Complete the Look demo product "${id}" is missing from the catalogue.`)
    }

    return recommended
  })

export const featuredWomen = selectProducts(['the-relaxed-tee', 'soft-structure-blazer'])
export const featuredMen = selectProducts(['the-classic-shirt', 'relaxed-straight-trouser'])
export const newArrivals = selectProducts([
  'the-golden-hour-set',
  'daylight-carryall',
  'the-column-dress',
  'the-color-block-layer',
])
export const bestSellers = selectProducts([
  'the-everyday-shirt',
  'the-weekend-layer',
  'the-everywhere-trouser',
  'the-tailored-jacket',
])

export const formatPrice = (amount, currency = 'PKR') =>
  `${currency} ${new Intl.NumberFormat(currency === 'PKR' ? 'en-PK' : 'en', {
    maximumFractionDigits: 2,
  }).format(amount)}`

export const getProductAvailability = (product) => {
  const totalStock = product.variants.reduce((total, variant) => total + variant.stock, 0)
  if (totalStock === 0) return 'out-of-stock'
  if (totalStock <= 6) return 'low-stock'
  return 'in-stock'
}

export const getVariantAvailability = (variant) => {
  if (!variant || variant.stock === 0) return 'out-of-stock'
  if (variant.stock <= 3) return 'low-stock'
  return 'in-stock'
}

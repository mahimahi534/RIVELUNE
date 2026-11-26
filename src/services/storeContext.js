const configuredRootDomain = import.meta.env?.VITE_STOREFRONT_ROOT_DOMAIN
const rootDomain = typeof configuredRootDomain === 'string'
  ? configuredRootDomain.trim().toLowerCase()
  : ''

function selectedStoreSlug() {
  try {
    const slug = window.localStorage.getItem('rivelune-store-slug')
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug ?? '') ? slug : null
  } catch {
    return null
  }
}

export function getStoreRequestHeaders() {
  if (typeof window === 'undefined') return {}
  const hostname = window.location.hostname.toLowerCase().replace(/\.$/, '')
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (isLocal) {
    const slug = selectedStoreSlug()
    return slug ? { 'X-Store-Slug': slug } : {}
  }

  if (rootDomain && hostname.endsWith(`.${rootDomain}`)) {
    const subdomain = hostname.slice(0, -(rootDomain.length + 1))
    if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain) &&
      !['www', 'api'].includes(subdomain)) {
      return { 'X-Store-Slug': subdomain }
    }
  }
  if (rootDomain && hostname === rootDomain) {
    const slug = selectedStoreSlug()
    return slug ? { 'X-Store-Slug': slug } : {}
  }
  return { 'X-Store-Domain': hostname }
}

export function getAdminCompanyHeader() {
  try {
    const companyId = window.localStorage.getItem('rivelune-admin-company')
    return /^[1-9]\d{0,19}$/.test(companyId ?? '')
      ? { 'X-Company-ID': companyId }
      : {}
  } catch {
    return {}
  }
}

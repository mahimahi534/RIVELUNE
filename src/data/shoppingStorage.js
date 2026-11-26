const DEFAULT_STORAGE_KEY = 'rivelune-shopping-v1'

export function getShoppingStorageKey(subdomain) {
  if (subdomain === 'rivelune') return DEFAULT_STORAGE_KEY
  return `${DEFAULT_STORAGE_KEY}:${subdomain}`
}

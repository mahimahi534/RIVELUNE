function isValidQuote(quote) {
  return Boolean(
    quote &&
    Array.isArray(quote.items) &&
    quote.totals &&
    typeof quote.currency === 'string',
  )
}

export function getCheckoutQuoteView(quoteState, quoteRequestKey, quoteNeeded) {
  const matchingQuoteState = quoteNeeded && quoteState.key === quoteRequestKey
  const hasSuccessfulResponse = matchingQuoteState && quoteState.status === 'success'
  const currentQuote = hasSuccessfulResponse && isValidQuote(quoteState.value)
    ? quoteState.value
    : null
  const quoteError = matchingQuoteState && quoteState.status === 'error'
    ? quoteState.error || 'We could not calculate your checkout quote. Please retry.'
    : hasSuccessfulResponse && !currentQuote
      ? 'The store did not return a valid checkout quote. Please retry.'
      : ''
  const quoteLoading = quoteNeeded && (
    !matchingQuoteState || quoteState.status === 'idle' || quoteState.status === 'loading'
  )

  return { currentQuote, quoteError, quoteLoading }
}

export function canSubmitCheckout({
  currentQuote,
  quoteLoading,
  quoteError,
  previewItems,
  requestItems,
  selectedOption,
}) {
  return Boolean(
    currentQuote &&
    !quoteLoading &&
    !quoteError &&
    previewItems.length === 0 &&
    requestItems.length > 0 &&
    selectedOption,
  )
}

import { useRef, useState } from 'react'
import { submitGuestPaymentProof } from '../services/checkoutApi.js'

const maximumReceiptSize = 5 * 1024 * 1024
const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

function PaymentProofForm({ orderNumber, phone, onSubmitted }) {
  const [reference, setReference] = useState('')
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const formRef = useRef(null)

  function chooseFile(event) {
    const selected = event.target.files?.[0] ?? null
    setError('')
    setSubmitted(false)
    if (selected && (!acceptedTypes.has(selected.type) || selected.size > maximumReceiptSize)) {
      setFile(null)
      event.target.value = ''
      setError('Choose a JPEG, PNG, or WebP image no larger than 5 MB.')
      return
    }
    setFile(selected)
  }

  async function submit(event) {
    event.preventDefault()
    if (!file) {
      setError('Choose an image of your transfer receipt.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const payment = await submitGuestPaymentProof({
        orderNumber,
        phone,
        transactionReference: reference,
      }, file)
      setSubmitted(true)
      setFile(null)
      setReference('')
      formRef.current?.reset()
      onSubmitted?.(payment)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="payment-proof-form" onSubmit={submit} ref={formRef}>
      <label>
        <span>Transaction reference</span>
        <input
          autoComplete="off"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          minLength={3}
          maxLength={120}
          required
        />
      </label>
      <label>
        <span>Transfer receipt image</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={chooseFile}
          required
        />
        <small>JPEG, PNG, or WebP · 5 MB maximum. Do not upload a PIN or OTP.</small>
      </label>
      {error && <p className="checkout-error" role="alert">{error}</p>}
      {submitted && (
        <p className="payment-proof-success" role="status">
          Proof submitted. Your payment is pending administrator verification.
        </p>
      )}
      <button className="button button--dark" type="submit" disabled={saving || submitted}>
        {saving ? 'Submitting proof…' : submitted ? 'Proof submitted' : 'Submit payment proof'}
      </button>
    </form>
  )
}

export default PaymentProofForm

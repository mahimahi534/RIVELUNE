import { useState } from 'react'
import ArrowIcon from './ArrowIcon.jsx'
import { useStore } from '../context/StoreContext.jsx'
import { subscribeToNewsletter } from '../services/newsletterApi.js'

function Newsletter() {
  const store = useStore()
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState('idle')

  async function handleSubmit(event) {
    event.preventDefault()
    setMessage('')
    setStatus('submitting')
    try {
      const result = await subscribeToNewsletter(email)
      setEmail('')
      setStatus(result.alreadySubscribed ? 'duplicate' : 'success')
      setMessage(result.alreadySubscribed
        ? 'This email is already subscribed.'
        : 'Thanks for subscribing. Your email has been added to the newsletter list.')
    } catch (error) {
      setStatus('error')
      setMessage(error.message)
    }
  }

  return (
    <section className="newsletter" id="newsletter">
      <div className="newsletter__inner">
        <div className="newsletter__copy">
          <p className="eyebrow">A NOTE FROM {store.storeName}</p>
          <h2>A little more you, in your inbox.</h2>
          <p>New edits, thoughtful details, and the occasional note from {store.storeName}.</p>
        </div>
        <form className="newsletter__form" onSubmit={handleSubmit}>
          <label className="sr-only" htmlFor="newsletter-email">
            Email address
          </label>
          <div className="newsletter__field">
            <input
              id="newsletter-email"
              type="email"
              name="email"
              autoComplete="email"
              maxLength={254}
              placeholder="Your email address"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setMessage('')
                setStatus('idle')
              }}
              disabled={status === 'submitting'}
              required
            />
            <button
              type="submit"
              aria-label={status === 'submitting'
                ? 'Joining newsletter'
                : `Subscribe to the ${store.storeName} newsletter`}
              disabled={status === 'submitting'}
            >
              {status === 'submitting'
                ? <span aria-hidden="true">…</span>
                : <><span className="sr-only">Subscribe</span><ArrowIcon className="link-arrow" /></>}
            </button>
          </div>
          <p
            className={`newsletter__message newsletter__message--${status}`}
            aria-live={status === 'error' ? 'assertive' : 'polite'}
            role={status === 'error' ? 'alert' : 'status'}
          >
            {message || `Sign up for notes and news from ${store.storeName}.`}
          </p>
        </form>
      </div>
    </section>
  )
}

export default Newsletter

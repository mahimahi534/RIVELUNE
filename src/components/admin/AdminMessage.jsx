function AdminMessage({ title, description, onRetry, children, tone = 'error' }) {
  return (
    <section className={`admin-message admin-message--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
        {children}
      </div>
      {onRetry && (
        <button className="admin-button admin-button--outline" type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </section>
  )
}

export default AdminMessage

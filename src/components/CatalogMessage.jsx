function CatalogMessage({
  eyebrow,
  title,
  description,
  onRetry,
  retryLabel = 'Try again',
  role = 'status',
}) {
  return (
    <div className="catalogue-state catalogue-empty-state" role={role}>
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      <p>{description}</p>
      {onRetry && (
        <button className="button button--dark" type="button" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  )
}

export default CatalogMessage

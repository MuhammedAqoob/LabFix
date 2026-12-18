export function InlineAlert({ children, tone = 'error', role }) {
  if (!children) return null
  const isError = tone === 'error'
  return <div className={`ui-alert ${isError ? 'ui-alert-error' : 'ui-alert-success'}`} role={role || (isError ? 'alert' : 'status')}>
    {children}
  </div>
}

export function LoadingState({ children }) {
  return <p className="ui-loading" role="status"><span className="ui-loading-dot" aria-hidden="true" />{children}</p>
}

export function EmptyState({ title, children, action }) {
  return <section className="ui-empty-state"><h2>{title}</h2>{children && <p>{children}</p>}{action}</section>
}

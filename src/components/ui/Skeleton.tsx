type SkeletonProps = {
  variant?: 'text' | 'value' | 'row'
  width?: string
  count?: number
  className?: string
}

/** Placeholder de carregamento com o reflexo diagonal dos painéis. */
export function Skeleton({
  variant = 'text',
  width,
  count = 1,
  className = '',
}: SkeletonProps) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`skeleton skeleton-${variant} ${className}`.trim()}
          style={width ? { width } : undefined}
        />
      ))}
    </>
  )
}

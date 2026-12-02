import { formatBytes } from '@/utils/formatBytes'

interface ExportStatsProps {
  /** Total size of the photos waiting to be saved. */
  bytes: number
  /** The format actually produced (Safari turns WebP into PNG). */
  format: string
  width?: number
  height?: number
}

/** Three quiet facts on the done screen, so the result can be trusted at a glance. */
export default function ExportStats({ bytes, format, width, height }: ExportStatsProps) {
  const facts = [
    { label: 'Total size', value: formatBytes(bytes) },
    { label: 'Format', value: format },
    ...(width && height ? [{ label: 'Each photo', value: `${width} × ${height}` }] : []),
  ]

  return (
    <dl className="export-stats">
      {facts.map(fact => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

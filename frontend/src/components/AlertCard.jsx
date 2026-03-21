export default function AlertCard({ alert }) {
  const tone = alert.risk_level === 'High' ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-700'

  return (
    <div className={`rounded-2xl border px-4 py-3 ${tone}`}>
      <p className="text-sm font-semibold uppercase tracking-[0.25em]">{alert.risk_level} Risk</p>
      <p className="mt-2 text-base font-medium">{alert.message}</p>
    </div>
  )
}

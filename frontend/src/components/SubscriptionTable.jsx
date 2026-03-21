import { calculateRiskScore, classifyRisk } from '../lib/risk'

export default function SubscriptionTable({ subscriptions }) {
  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-panel">
      <table className="min-w-full text-left">
        <thead className="bg-slate-100 text-xs uppercase tracking-[0.3em] text-slate-500">
          <tr>
            <th className="px-6 py-4">Service</th>
            <th className="px-6 py-4">Amount</th>
            <th className="px-6 py-4">Billing cycle</th>
            <th className="px-6 py-4">Next date</th>
            <th className="px-6 py-4">Status</th>
            <th className="px-6 py-4">Risk badge</th>
          </tr>
        </thead>
        <tbody>
          {subscriptions.map((subscription) => {
            const riskScore = calculateRiskScore(subscription)
            const risk = classifyRisk(riskScore)
            return (
              <tr key={subscription.id} className="border-t border-slate-100">
                <td className="px-6 py-5">
                  <p className="font-semibold">{subscription.name}</p>
                  <p className="text-sm text-slate-500">{subscription.category}</p>
                </td>
                <td className="px-6 py-5 font-semibold">₹{subscription.amount}</td>
                <td className="px-6 py-5 text-slate-600">{subscription.billing_cycle}</td>
                <td className="px-6 py-5 text-slate-600">{subscription.next_billing_date}</td>
                <td className="px-6 py-5">
                  <span className={`rounded-full px-3 py-1 text-sm font-medium ${subscription.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                    {subscription.status}
                  </span>
                </td>
                <td className="px-6 py-5">
                  <span className={`rounded-full px-3 py-1 text-sm font-semibold ${risk === 'High' ? 'bg-red-50 text-red-700' : risk === 'Medium' ? 'bg-amber-50 text-amber-700' : 'bg-violet-50 text-violet-700'}`}>
                    {risk} · {riskScore}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

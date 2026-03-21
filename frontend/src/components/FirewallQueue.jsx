import Card from './Card'
import { calculateRiskScore, classifyRisk } from '../lib/risk'

export default function FirewallQueue({ items, subscriptions }) {
  return (
    <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
      {items.map((item) => {
        const subscription = subscriptions.find((entry) => entry.name === item.subscription)
        const score = subscription ? calculateRiskScore(subscription) : 42
        const risk = classifyRisk(score)

        return (
          <Card key={item.id} className="p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Autopay interception</p>
                <h3 className="mt-2 text-3xl font-black">{item.subscription}</h3>
                <p className="mt-2 text-slate-500">Scheduled for: {item.due}</p>
              </div>
              <div className="rounded-full bg-violet-50 px-4 py-2 text-sm font-bold text-violet-700">{risk} risk · {score}/100</div>
            </div>
            <div className="mt-6 rounded-3xl border border-red-100 bg-slate-50 p-5">
              <p className="text-sm font-semibold uppercase tracking-[0.25em] text-slate-500">Intelligence insight</p>
              <p className="mt-3 text-lg text-slate-700">{item.insight}</p>
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <button className="rounded-2xl bg-slate-900 px-5 py-3 font-semibold text-white">Pause</button>
              <button className="rounded-2xl bg-slate-100 px-5 py-3 font-semibold text-slate-700">Allow</button>
              <button className="rounded-2xl bg-violet-100 px-5 py-3 font-semibold text-violet-700">Remind</button>
            </div>
          </Card>
        )
      })}
    </div>
  )
}

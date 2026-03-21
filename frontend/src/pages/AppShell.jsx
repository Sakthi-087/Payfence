import { useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import AlertCard from '../components/AlertCard'
import Card from '../components/Card'
import FirewallQueue from '../components/FirewallQueue'
import Navbar from '../components/Navbar'
import Sidebar from '../components/Sidebar'
import SubscriptionTable from '../components/SubscriptionTable'
import { alerts, categoryData, spendTrend, subscriptions, upcomingPayments } from '../data/mockData'
import { calculateRiskScore } from '../lib/risk'

function DashboardPage() {
  const totalSpend = subscriptions.reduce((sum, item) => sum + item.amount, 0)
  const healthScore = Math.max(0, 1000 - Math.round(totalSpend / 8))

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[1.1fr_1.4fr]">
        <Card className="p-8">
          <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Financial Health Score</p>
          <p className="mt-4 text-6xl font-black">{healthScore}<span className="text-2xl font-medium text-slate-400">/1000</span></p>
          <p className="mt-8 text-lg text-slate-600">Your defense strengthened by focusing on high-risk autopay charges before renewal.</p>
        </Card>
        <Card className="p-8">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Monthly Spend Chart</p>
              <h2 className="mt-2 text-4xl font-black">Subscription Burn Rate</h2>
            </div>
          </div>
          <div className="mt-6 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={spendTrend}>
                <defs>
                  <linearGradient id="spend" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" stroke="#64748b" />
                <YAxis stroke="#64748b" />
                <Tooltip />
                <Area type="monotone" dataKey="spend" stroke="#0f172a" fill="url(#spend)" strokeWidth={3} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Card className="bg-indigo-950 p-8 text-white">
          <p className="text-sm uppercase tracking-[0.35em] text-indigo-200">AI Recommendations</p>
          <h3 className="mt-4 text-4xl font-black">Redundant Armor</h3>
          <p className="mt-4 text-lg text-indigo-100">Payfence detected overlapping streaming services. Consolidating bundles can save ₹899/month.</p>
          <button className="mt-8 rounded-2xl bg-white px-5 py-4 font-semibold text-slate-900">Execute Recommendation</button>
        </Card>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-3xl font-black">Upcoming Payments</h3>
            <span className="text-sm uppercase tracking-[0.3em] text-slate-500">Review queue</span>
          </div>
          <div className="space-y-4">
            {upcomingPayments.map((item) => (
              <Card key={item.id} className="flex items-center justify-between p-5">
                <div>
                  <p className="text-2xl font-bold">{item.subscription}</p>
                  <p className="mt-1 text-slate-500">{item.due} • {item.insight}</p>
                </div>
                <div className="text-right">
                  <p className="text-3xl font-black">₹{item.amount}</p>
                  <button className="mt-3 rounded-2xl bg-slate-900 px-4 py-2 font-semibold text-white">Review</button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function InsightsPage() {
  return (
    <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
      <Card className="p-8">
        <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Category spending</p>
        <h2 className="mt-3 text-4xl font-black">Spend distribution</h2>
        <div className="mt-6 h-80">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={categoryData} dataKey="value" nameKey="name" innerRadius={70} outerRadius={110} fill="#4f46e5" paddingAngle={4} />
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <div className="space-y-6">
        <Card className="p-8">
          <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Waste detection</p>
          <h3 className="mt-3 text-3xl font-black">Shadow subscriptions: 3</h3>
          <p className="mt-4 text-slate-600">Detected duplicate entertainment spending and inactive design tooling across the last 90 days.</p>
        </Card>
        <Card className="p-8">
          <p className="text-sm uppercase tracking-[0.35em] text-slate-500">AI summary</p>
          <p className="mt-4 text-lg leading-8 text-slate-600">Your highest savings opportunity is intervention on upcoming renewals above ₹900 with low recent utilization. Actioning the Netflix pause alert alone improves the monthly health score by 46 points.</p>
        </Card>
        <div className="space-y-3">
          {alerts.map((alert) => <AlertCard key={alert.id} alert={alert} />)}
        </div>
      </div>
    </div>
  )
}

function SettingsPage() {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="p-8">
        <h3 className="text-3xl font-black">Profile</h3>
        <div className="mt-6 space-y-4 text-slate-600">
          <p>Name: Bastion User</p>
          <p>Email: user@payfence.app</p>
          <p>Plan: Pro</p>
        </div>
      </Card>
      <Card className="p-8">
        <h3 className="text-3xl font-black">Billing & Notifications</h3>
        <div className="mt-6 space-y-4 text-slate-600">
          <p>Billing: ₹199/month</p>
          <p>Channels: Email, Push</p>
          <p>Daily alert cron: 08:00 UTC</p>
        </div>
      </Card>
    </div>
  )
}

export default function AppShell({ active, onSelect }) {
  const pages = useMemo(() => ({
    Dashboard: <DashboardPage />,
    Subscriptions: <SubscriptionTable subscriptions={subscriptions} />,
    'Autopay Firewall': <FirewallQueue items={upcomingPayments} subscriptions={subscriptions} />,
    Insights: <InsightsPage />,
    Settings: <SettingsPage />,
  }), [])

  const riskPreview = subscriptions
    .map((item) => ({ ...item, risk: calculateRiskScore(item) }))
    .sort((a, b) => b.risk - a.risk)[0]

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar active={active} onSelect={onSelect} />
      <div className="flex-1">
        <Navbar />
        <main className="p-6 md:p-8">
          <div className="mb-8 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Subscription Intelligence + Payment Decision System</p>
              <h1 className="mt-2 text-5xl font-black tracking-tight">{active}</h1>
              <p className="mt-3 max-w-3xl text-lg text-slate-600">We don’t track subscriptions. We stop unnecessary payments. Current highest-risk charge: {riskPreview.name} at ₹{riskPreview.amount}.</p>
            </div>
            <div className="rounded-3xl bg-white px-5 py-4 shadow-panel">
              <p className="text-sm uppercase tracking-[0.3em] text-slate-500">Demo trigger</p>
              <p className="mt-2 text-xl font-bold">₹999 Netflix tomorrow — High Risk</p>
            </div>
          </div>
          {pages[active]}
        </main>
      </div>
    </div>
  )
}

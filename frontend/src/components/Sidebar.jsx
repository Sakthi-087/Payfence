import { BarChart3, CreditCard, Home, Lightbulb, Settings, Shield } from 'lucide-react'

const navItems = [
  { label: 'Dashboard', icon: Home },
  { label: 'Subscriptions', icon: CreditCard },
  { label: 'Autopay Firewall', icon: Shield },
  { label: 'Insights', icon: Lightbulb },
  { label: 'Settings', icon: Settings },
]

export default function Sidebar({ active, onSelect }) {
  return (
    <aside className="sticky top-0 flex h-screen w-72 flex-col border-r border-slate-200 bg-white px-5 py-6">
      <div>
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-slate-900 p-3 text-white">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <p className="text-3xl font-black tracking-tight">PAYFENCE</p>
            <p className="text-xs uppercase tracking-[0.35em] text-slate-500">The Intelligent Bastion</p>
          </div>
        </div>
        <nav className="mt-10 space-y-2">
          {navItems.map(({ label, icon: Icon }) => (
            <button
              key={label}
              onClick={() => onSelect(label)}
              className={`flex w-full items-center gap-3 rounded-2xl px-4 py-4 text-left text-lg ${
                active === label ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-auto space-y-4">
        <div className="rounded-3xl bg-indigo-950 p-5 text-white">
          <p className="text-xs uppercase tracking-[0.3em] text-indigo-200">Defense Score</p>
          <p className="mt-2 text-4xl font-black">98.2</p>
          <p className="mt-3 text-sm text-indigo-200">Subscriptions monitored before autopay executes.</p>
        </div>
        <button className="flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-4 font-semibold text-white">
          <BarChart3 className="h-5 w-5" /> Secure Account
        </button>
      </div>
    </aside>
  )
}

import { ArrowRight, Shield } from 'lucide-react'
import Card from '../components/Card'
import { marketingFeatures } from '../data/mockData'

export default function MarketingSite({ onEnterApp }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6">
        <div>
          <p className="text-3xl font-black tracking-tight">PAYFENCE</p>
          <p className="text-xs uppercase tracking-[0.35em] text-slate-500">Subscription Intelligence + Payment Decision System</p>
        </div>
        <nav className="hidden gap-8 text-sm text-slate-600 md:flex">
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <a href="#how-it-works">How It Works</a>
          <button onClick={onEnterApp}>Login / Signup</button>
        </nav>
      </header>

      <section className="mx-auto grid max-w-7xl gap-10 px-6 py-16 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
        <div>
          <span className="rounded-full bg-violet-100 px-4 py-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-700">Autopay firewall active</span>
          <h1 className="mt-6 max-w-3xl text-5xl font-black tracking-tight md:text-7xl">Stop subscriptions before they drain your money</h1>
          <p className="mt-6 max-w-2xl text-lg text-slate-600">Payfence detects subscriptions, evaluates payment risk, and intervenes before autopay hits your account.</p>
          <div className="mt-8 flex flex-wrap gap-4">
            <button onClick={onEnterApp} className="rounded-2xl bg-slate-900 px-6 py-4 font-semibold text-white">Get Started</button>
            <a href="#how-it-works" className="rounded-2xl bg-white px-6 py-4 font-semibold text-slate-700 shadow-panel">See How It Works</a>
          </div>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {['₹1.2Cr protected spend', '12k alerts prevented', '89% intervention acceptance'].map((item) => (
              <div key={item} className="rounded-2xl border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-600 shadow-sm">{item}</div>
            ))}
          </div>
        </div>
        <Card className="overflow-hidden p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-3xl bg-white p-5 shadow-panel md:col-span-2">
              <div className="flex items-center justify-between">
                <Shield className="h-6 w-6 text-slate-900" />
                <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-semibold text-violet-700">Product preview</span>
              </div>
              <p className="mt-10 text-xs uppercase tracking-[0.3em] text-slate-500">Tomorrow’s payment at risk</p>
              <p className="mt-3 text-4xl font-black">₹999.00</p>
              <p className="mt-4 text-sm text-slate-500">Netflix Premium · Renewal due tomorrow</p>
            </div>
            <div className="rounded-3xl bg-slate-900 p-6 text-white">
              <p className="text-xs uppercase tracking-[0.3em] text-slate-400">AI verdict</p>
              <p className="mt-10 text-2xl font-bold">Intervention Required</p>
            </div>
            <div className="rounded-3xl bg-red-50 p-6">
              <div className="h-1 w-20 rounded-full bg-red-500" />
              <p className="mt-4 text-xs uppercase tracking-[0.3em] text-red-500">Risk alert</p>
            </div>
            <div className="rounded-3xl bg-slate-100 p-5 md:col-span-2">
              <p className="font-semibold">Netflix Premium</p>
              <p className="text-sm text-slate-500">Your usage dropped 40% this month. Pause before ₹999 charge tomorrow.</p>
            </div>
          </div>
        </Card>
      </section>

      <section id="features" className="mx-auto max-w-7xl px-6 py-16">
        <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Features</p>
        <div className="mt-4 flex items-end justify-between gap-4">
          <h2 className="text-4xl font-black">Detection. Intelligence. Intervention.</h2>
          <p className="max-w-xl text-slate-500">The system is built to stop unnecessary payments, not just list subscriptions on a dashboard.</p>
        </div>
        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {marketingFeatures.map((feature) => (
            <Card key={feature.title} className="p-6">
              <p className="text-sm uppercase tracking-[0.3em] text-violet-700">{feature.title}</p>
              <h3 className="mt-4 text-2xl font-bold">{feature.title} Engine</h3>
              <p className="mt-4 text-slate-600">{feature.description}</p>
            </Card>
          ))}
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-7xl px-6 py-16">
        <Card className="grid gap-8 p-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <span className="rounded-full bg-violet-100 px-4 py-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-700">Autopay Firewall Preview</span>
            <h2 className="mt-5 text-4xl font-black">Intervene before autopay executes.</h2>
            <p className="mt-4 text-lg text-slate-600">Payfence checks subscriptions due in the next 24 hours, generates a risk score, sends an alert, and gives you a fast action: Pause, Allow, or Remind.</p>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {['1. Detect recurring charges', '2. Evaluate payment risk', '3. Intervene before debit'].map((step) => (
                <div key={step} className="rounded-2xl bg-slate-100 p-4 font-semibold text-slate-700">{step}</div>
              ))}
            </div>
          </div>
          <div className="rounded-[2rem] bg-indigo-950 p-8 text-white">
            <p className="text-sm uppercase tracking-[0.3em] text-indigo-200">Live demo moment</p>
            <p className="mt-6 text-3xl font-black">“₹999 Netflix tomorrow — High Risk”</p>
            <button className="mt-8 inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3 font-semibold text-slate-900">Pause <ArrowRight className="h-4 w-4" /></button>
          </div>
        </Card>
      </section>

      <section id="pricing" className="mx-auto max-w-5xl px-6 py-16 text-center">
        <h2 className="text-4xl font-black">Simple pricing</h2>
        <p className="mt-4 text-slate-500">Start with manual tracking, then upgrade to automated intelligence and intervention.</p>
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <Card className="p-8 text-left">
            <p className="text-sm uppercase tracking-[0.35em] text-slate-500">Free</p>
            <p className="mt-4 text-5xl font-black">₹0</p>
            <ul className="mt-6 space-y-3 text-slate-600">
              <li>Manual tracking</li>
              <li>Basic alerts</li>
            </ul>
            <button className="mt-8 w-full rounded-2xl bg-slate-100 px-5 py-4 font-semibold text-slate-700">Get Started</button>
          </Card>
          <Card className="bg-slate-900 p-8 text-left text-white">
            <p className="text-sm uppercase tracking-[0.35em] text-violet-200">Pro</p>
            <p className="mt-4 text-5xl font-black">₹199<span className="text-lg font-medium text-slate-300">/month</span></p>
            <ul className="mt-6 space-y-3 text-slate-300">
              <li>Smart insights</li>
              <li>Risk scoring</li>
              <li>AI recommendations</li>
            </ul>
            <button className="mt-8 w-full rounded-2xl bg-white px-5 py-4 font-semibold text-slate-900">Go Pro</button>
          </Card>
        </div>
      </section>

      <footer className="border-t border-slate-200 px-6 py-10 text-sm text-slate-500">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 md:flex-row">
          <p>PAYFENCE © 2026</p>
          <p>We don’t track subscriptions. We stop unnecessary payments.</p>
        </div>
      </footer>
    </div>
  )
}

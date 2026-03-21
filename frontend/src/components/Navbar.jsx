import { Bell, Search, Shield, UserCircle2 } from 'lucide-react'

export default function Navbar() {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-slate-50/90 px-6 py-4 backdrop-blur">
      <div className="flex items-center gap-3 rounded-full bg-white px-4 py-3 shadow-sm w-full max-w-md">
        <Search className="h-5 w-5 text-slate-400" />
        <input
          className="w-full border-none bg-transparent text-sm outline-none"
          placeholder="Search subscriptions, alerts, or insights..."
        />
      </div>
      <div className="ml-6 flex items-center gap-4 text-slate-600">
        <Bell className="h-5 w-5" />
        <Shield className="h-5 w-5" />
        <UserCircle2 className="h-8 w-8" />
      </div>
    </header>
  )
}

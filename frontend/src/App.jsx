import { useState } from 'react'
import AppShell from './pages/AppShell'
import MarketingSite from './pages/MarketingSite'

export default function App() {
  const [activePage, setActivePage] = useState('Dashboard')
  const [authenticated, setAuthenticated] = useState(false)

  if (!authenticated) {
    return <MarketingSite onEnterApp={() => setAuthenticated(true)} />
  }

  return <AppShell active={activePage} onSelect={setActivePage} />
}

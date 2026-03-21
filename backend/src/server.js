import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { createClient } from '@supabase/supabase-js'
import crypto from 'node:crypto'

const app = express()
const port = process.env.PORT || 4000

app.use(cors())
app.use(express.json())

const mockUsers = []
const mockSubscriptions = [
  {
    id: 1,
    user_id: 'demo-user',
    name: 'Netflix Premium',
    amount: 999,
    billing_cycle: 'Monthly',
    next_billing_date: '2026-03-22',
    status: 'active',
    category: 'Entertainment',
    risk_score: 70,
    user_flagged: true,
  },
  {
    id: 2,
    user_id: 'demo-user',
    name: 'Adobe Creative Cloud',
    amount: 2499,
    billing_cycle: 'Annual',
    next_billing_date: '2026-04-02',
    status: 'active',
    category: 'Design',
    risk_score: 60,
    user_flagged: false,
  },
]
const mockAlerts = []

const supabaseUrl = process.env.SUPABASE_URL
const supabaseKey = process.env.SUPABASE_ANON_KEY
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null

const amountWeight = 45
const frequencyWeight = 35
const manualFlagWeight = 20
const frequencyMap = { Monthly: 1, Annual: 0.65, Quarterly: 0.8 }

function calculateRiskScore(subscription) {
  const normalizedAmount = Math.min(subscription.amount / 3000, 1)
  const billingFrequency = frequencyMap[subscription.billing_cycle] ?? 0.5
  const userFlagged = subscription.user_flagged ? 1 : 0

  return Math.round(
    Math.min(
      amountWeight * normalizedAmount + frequencyWeight * billingFrequency + manualFlagWeight * userFlagged,
      100,
    ),
  )
}

function classifyRisk(score) {
  if (score <= 30) return 'Low'
  if (score <= 70) return 'Medium'
  return 'High'
}

function generateUpcomingAlerts() {
  const now = new Date('2026-03-21T00:00:00Z')
  const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000)

  const generated = mockSubscriptions
    .filter((subscription) => {
      const billDate = new Date(`${subscription.next_billing_date}T00:00:00Z`)
      return billDate >= now && billDate <= next24h
    })
    .map((subscription) => {
      const riskScore = calculateRiskScore(subscription)
      return {
        id: mockAlerts.length + 1,
        user_id: subscription.user_id,
        subscription_id: subscription.id,
        message: `₹${subscription.amount} ${subscription.name} tomorrow — ${classifyRisk(riskScore)} Risk`,
        risk_level: classifyRisk(riskScore),
        created_at: new Date().toISOString(),
      }
    })

  mockAlerts.splice(0, mockAlerts.length, ...generated)
  return generated
}

app.get('/', (_req, res) => {
  res.json({
    name: 'Payfence API',
    stack: 'Node.js + Express + Supabase',
    supabaseConfigured: Boolean(supabase),
  })
})

app.post('/auth/signup', (req, res) => {
  const user = { id: crypto.randomUUID(), ...req.body }
  mockUsers.push(user)
  res.status(201).json({ user, mode: supabase ? 'supabase-ready' : 'mock' })
})

app.post('/auth/login', (req, res) => {
  res.json({ token: 'demo-token', user: { email: req.body.email ?? 'user@payfence.app' } })
})

app.get('/subscriptions', (_req, res) => {
  res.json(mockSubscriptions.map((subscription) => ({ ...subscription, risk_score: calculateRiskScore(subscription) })))
})

app.post('/subscriptions', (req, res) => {
  const payload = { id: mockSubscriptions.length + 1, user_id: 'demo-user', ...req.body }
  payload.risk_score = calculateRiskScore(payload)
  mockSubscriptions.push(payload)
  res.status(201).json(payload)
})

app.put('/subscriptions/:id', (req, res) => {
  const subscription = mockSubscriptions.find((item) => item.id === Number(req.params.id))
  if (!subscription) return res.status(404).json({ error: 'Subscription not found' })
  Object.assign(subscription, req.body)
  subscription.risk_score = calculateRiskScore(subscription)
  return res.json(subscription)
})

app.delete('/subscriptions/:id', (req, res) => {
  const index = mockSubscriptions.findIndex((item) => item.id === Number(req.params.id))
  if (index === -1) return res.status(404).json({ error: 'Subscription not found' })
  mockSubscriptions.splice(index, 1)
  return res.status(204).send()
})

app.get('/alerts', (_req, res) => {
  if (mockAlerts.length === 0) generateUpcomingAlerts()
  res.json(mockAlerts)
})

app.post('/alerts/generate', (_req, res) => {
  const alerts = generateUpcomingAlerts()
  res.status(201).json(alerts)
})

app.get('/dashboard/summary', (_req, res) => {
  const totalSpend = mockSubscriptions.reduce((sum, item) => sum + item.amount, 0)
  const upcomingPayments = mockSubscriptions.filter((item) => item.status === 'active')
  res.json({
    financial_health_score: Math.max(0, 1000 - Math.round(totalSpend / 8)),
    monthly_spend: totalSpend,
    upcoming_payments: upcomingPayments,
    ai_recommendations: [
      'Pause low-usage entertainment subscriptions before next billing.',
      'Investigate annual tools with infrequent usage before renewal.',
    ],
  })
})

app.listen(port, () => {
  console.log(`Payfence API listening on port ${port}`)
})

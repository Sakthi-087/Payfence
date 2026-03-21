export const marketingFeatures = [
  {
    title: 'Detection',
    description: 'Auto-detect recurring charges, hidden renewals, and duplicated services before they stack up.',
  },
  {
    title: 'Intelligence',
    description: 'Score every subscription using amount, billing frequency, and user risk flags.',
  },
  {
    title: 'Intervention',
    description: 'Pause, allow, or remind yourself before autopay fires and money leaves your account.',
  },
]

export const subscriptions = [
  {
    id: 1,
    name: 'Netflix Premium',
    amount: 999,
    billing_cycle: 'Monthly',
    next_billing_date: '2026-03-22',
    status: 'active',
    category: 'Entertainment',
    user_flagged: true,
  },
  {
    id: 2,
    name: 'Adobe Creative Cloud',
    amount: 2499,
    billing_cycle: 'Annual',
    next_billing_date: '2026-04-02',
    status: 'active',
    category: 'Design',
    user_flagged: false,
  },
  {
    id: 3,
    name: 'Spotify Premium',
    amount: 119,
    billing_cycle: 'Monthly',
    next_billing_date: '2026-03-26',
    status: 'paused',
    category: 'Music',
    user_flagged: false,
  },
  {
    id: 4,
    name: 'ChatGPT Plus',
    amount: 1660,
    billing_cycle: 'Monthly',
    next_billing_date: '2026-03-24',
    status: 'active',
    category: 'Productivity',
    user_flagged: true,
  },
]

export const upcomingPayments = [
  {
    id: 'nf',
    subscription: 'Netflix Premium',
    amount: 999,
    due: 'Tomorrow, 09:00 AM',
    insight: 'Usage dropped 40% this month while effective cost per viewing hour tripled.',
    actionState: 'pause',
  },
  {
    id: 'gpt',
    subscription: 'ChatGPT Plus',
    amount: 1660,
    due: 'In 3 days',
    insight: 'Price increase detected with overlapping usage across team tools.',
    actionState: 'remind',
  },
  {
    id: 'adobe',
    subscription: 'Adobe Creative Cloud',
    amount: 2499,
    due: 'In 12 days',
    insight: 'Annual renewal is large, but project usage remains consistent.',
    actionState: 'allow',
  },
]

export const spendTrend = [
  { name: 'Jan', spend: 2100 },
  { name: 'Feb', spend: 2280 },
  { name: 'Mar', spend: 2410 },
  { name: 'Apr', spend: 1980 },
  { name: 'May', spend: 2520 },
  { name: 'Jun', spend: 2190 },
]

export const categoryData = [
  { name: 'Entertainment', value: 1118 },
  { name: 'Productivity', value: 4159 },
  { name: 'Utilities', value: 899 },
  { name: 'Fitness', value: 599 },
]

export const alerts = [
  {
    id: 1,
    message: '₹999 Netflix tomorrow — High Risk',
    risk_level: 'High',
    created_at: '2026-03-21T08:30:00Z',
  },
  {
    id: 2,
    message: 'Adobe Creative Cloud annual renewal is approaching.',
    risk_level: 'Medium',
    created_at: '2026-03-21T06:00:00Z',
  },
]

const amountWeight = 45
const frequencyWeight = 35
const manualFlagWeight = 20

const frequencyMap = {
  Monthly: 1,
  Annual: 0.65,
  Quarterly: 0.8,
}

export function calculateRiskScore(subscription) {
  const normalizedAmount = Math.min(subscription.amount / 3000, 1)
  const billingFrequency = frequencyMap[subscription.billing_cycle] ?? 0.5
  const userFlagged = subscription.user_flagged ? 1 : 0

  const score =
    amountWeight * normalizedAmount +
    frequencyWeight * billingFrequency +
    manualFlagWeight * userFlagged

  return Math.round(Math.min(score, 100))
}

export function classifyRisk(score) {
  if (score <= 30) return 'Low'
  if (score <= 70) return 'Medium'
  return 'High'
}

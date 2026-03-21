# Payfence

Payfence is a subscription intelligence + payment decision system built with React + Vite + Tailwind on the frontend and Node.js + Express on the backend, with Supabase-ready configuration for auth and storage.

## Product Scope

- Marketing site with landing page, features, pricing, and how-it-works sections.
- Authenticated app with Dashboard, Subscriptions, Autopay Firewall, Insights, and Settings.
- MVP risk scoring algorithm and alert generation flow for payments due in the next 24 hours.
- REST endpoints for auth, subscriptions, alerts, and dashboard summary.

## Getting Started

```bash
npm install
npm run dev
```

Frontend runs on `http://localhost:5173` and backend on `http://localhost:4000`.

## API Endpoints

- `POST /auth/login`
- `POST /auth/signup`
- `GET /subscriptions`
- `POST /subscriptions`
- `PUT /subscriptions/:id`
- `DELETE /subscriptions/:id`
- `GET /alerts`
- `POST /alerts/generate`
- `GET /dashboard/summary`

## Database Schema

Supabase schema expected by the app:

- `users(id, email, name)`
- `subscriptions(id, user_id, name, amount, billing_cycle, next_billing_date, status, category, risk_score)`
- `alerts(id, user_id, subscription_id, message, risk_level, created_at)`

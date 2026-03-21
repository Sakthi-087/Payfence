create table if not exists users (
  id uuid primary key,
  email text not null unique,
  name text
);

create table if not exists subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid references users(id),
  name text not null,
  amount numeric not null,
  billing_cycle text not null,
  next_billing_date date not null,
  status text check (status in ('active', 'paused')) not null default 'active',
  category text,
  risk_score integer not null default 0
);

create table if not exists alerts (
  id bigint generated always as identity primary key,
  user_id uuid references users(id),
  subscription_id bigint references subscriptions(id),
  message text not null,
  risk_level text not null,
  created_at timestamptz not null default now()
);

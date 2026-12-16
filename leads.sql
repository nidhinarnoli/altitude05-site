-- Run this once in Supabase: SQL Editor > New query > paste > Run.
create table if not exists public.leads (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name       text not null,
  phone      text,
  email      text,
  based      text,
  budget     text,
  message    text,
  status     text not null default 'new' check (status in ('new','contacted','won','lost')),
  source     text default 'website',
  notes      text
);

-- Lock the table: nobody on the internet can read or write it directly.
-- Only your server function (which uses the service_role key) can add leads.
alter table public.leads enable row level security;

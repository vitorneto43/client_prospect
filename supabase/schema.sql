-- Client Prospect — estrutura do banco (Supabase / Postgres)
-- Cole tudo no Supabase: SQL Editor → New query → Run.
-- Cada usuário só enxerga os próprios dados (Row Level Security).

create extension if not exists pgcrypto;

-- Configurações da empresa do usuário (usadas pela IA para escrever as abordagens)
create table if not exists public.settings (
  user_id     uuid primary key default auth.uid() references auth.users on delete cascade,
  company     text,
  offer       text,
  tone        text default 'profissional e amigável',
  updated_at  timestamptz default now()
);

-- Empresas prospectadas (leads) e clientes
create table if not exists public.leads (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  name          text not null,
  niche         text,
  city          text,
  state         text,
  address       text,
  phone         text,
  whatsapp      text,
  email         text,
  website       text,
  instagram     text,
  facebook      text,
  rating        numeric,
  reviews       integer,
  maps_url      text,
  source        text,
  source_id     text,
  stage         text not null default 'novo',   -- novo | contatado | negociando | proposta | ganho | perdido
  value         numeric default 0,              -- valor estimado do negócio
  ai_score      integer,
  ai_summary    text,
  ai_message    text,
  is_client     boolean not null default false, -- virou cliente da empresa do usuário
  client_since  timestamptz,
  next_action   date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, source, source_id)
);
create index if not exists leads_user_stage on public.leads (user_id, stage);
create index if not exists leads_user_client on public.leads (user_id, is_client);

-- Histórico de contatos e vendas de cada empresa
create table if not exists public.activities (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  lead_id     uuid not null references public.leads on delete cascade,
  type        text not null,          -- nota | ligacao | whatsapp | email | reuniao | venda | etapa
  content     text,
  amount      numeric,                -- valor, quando for venda
  created_at  timestamptz not null default now()
);
create index if not exists activities_lead on public.activities (lead_id, created_at desc);

-- Atualiza updated_at automaticamente
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists leads_touch on public.leads;
create trigger leads_touch before update on public.leads for each row execute function public.touch_updated_at();

-- Segurança: cada usuário só lê e escreve o que é dele
alter table public.settings   enable row level security;
alter table public.leads      enable row level security;
alter table public.activities enable row level security;

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own leads" on public.leads;
create policy "own leads" on public.leads for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own activities" on public.activities;
create policy "own activities" on public.activities for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create extension if not exists "pgcrypto";

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  unit text not null check (unit in ('Unidad 1', 'Unidad 2', 'Unidad 3', 'Unidad 4')),
  category text not null,
  question text not null,
  option_a text not null,
  option_b text not null,
  option_c text not null,
  option_d text not null,
  correct_index integer not null check (correct_index between 0 and 3),
  explanation text default '',
  difficulty text default 'media',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists questions_set_updated_at on public.questions;
create trigger questions_set_updated_at
before update on public.questions
for each row
execute function public.set_updated_at();

alter table public.questions enable row level security;

drop policy if exists "Questions are readable by anon" on public.questions;
create policy "Questions are readable by anon"
on public.questions for select
to anon
using (active = true);

-- La app de Render debe escribir usando SUPABASE_SERVICE_ROLE_KEY como variable de entorno.
-- No cree politicas anon de insert/update/delete si no desea edicion publica desde el navegador.

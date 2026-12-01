-- =============================================================================
-- Deepak Electronics — Inventory & Estimate Manager
-- Complete PostgreSQL / Supabase Schema
-- Run the ENTIRE file once in Supabase Dashboard > SQL Editor.
-- Idempotent and safe to re-run.
-- =============================================================================

-- 0. Extensions ---------------------------------------------------------------
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- 1. Administrator Allowlist --------------------------------------------------
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
revoke all on public.app_admins from public, anon, authenticated;
-- No RLS policies on purpose: no API client can read or modify app_admins.
-- Add authorized administrator UUIDs exclusively via Supabase SQL Editor:
--   insert into public.app_admins (user_id) values ('YOUR-ADMIN-USER-UUID');

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_admins
    where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 2. Shared Utility Functions -------------------------------------------------
create or replace function public.normalize_name(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')));
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 3. Inventory Items Table ----------------------------------------------------
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_norm text generated always as (public.normalize_name(name)) stored,
  sale_price numeric(12, 2) not null,
  purchase_price numeric(12, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint items_name_not_empty check (length(btrim(name)) > 0),
  constraint items_name_max_len check (length(name) <= 300),
  constraint items_sale_price_nonneg check (sale_price >= 0),
  constraint items_purchase_price_nonneg check (purchase_price is null or purchase_price >= 0)
);

create unique index if not exists items_name_norm_unique_idx on public.items (name_norm);
create index if not exists items_name_trgm_idx on public.items using gin (name extensions.gin_trgm_ops);
create index if not exists items_name_sort_idx on public.items (lower(name), id);

drop trigger if exists items_set_updated_at on public.items;
create trigger items_set_updated_at
  before update on public.items
  for each row execute function public.set_updated_at();

alter table public.items enable row level security;
revoke all on public.items from public, anon;
grant select, insert, update, delete on public.items to authenticated;

drop policy if exists items_admin_all on public.items;
create policy items_admin_all on public.items
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- 4. Application Settings Table (Singleton) -----------------------------------
create table if not exists public.app_settings (
  id integer primary key default 1,
  business_name text not null default 'DEEPAK ELECTRONICS',
  show_business_name_on_estimate boolean not null default false,
  default_estimate_heading text not null default 'Estimate',
  default_unit text not null default 'Nos',
  date_format text not null default 'DD-MM-YYYY',
  time_format text not null default '12h',
  timezone text not null default 'Asia/Kolkata',
  paper_size text not null default 'A5',
  paper_orientation text not null default 'portrait',
  show_estimate_number boolean not null default false,
  show_day boolean not null default true,
  show_time boolean not null default true,
  compact_print_spacing boolean not null default false,
  estimate_number_prefix text not null default 'EST',
  pdf_filename_pattern text not null default 'Estimate_{PARTY}_{DATE}',
  appearance_theme text not null default 'system',
  updated_at timestamptz not null default now(),
  constraint app_settings_singleton check (id = 1),
  constraint app_settings_business_name_len check (length(btrim(business_name)) between 1 and 120),
  constraint app_settings_heading_len check (length(btrim(default_estimate_heading)) between 1 and 60),
  constraint app_settings_unit_len check (length(btrim(default_unit)) between 1 and 20),
  constraint app_settings_prefix_len check (length(btrim(estimate_number_prefix)) between 1 and 15),
  constraint app_settings_theme_valid check (appearance_theme in ('light', 'dark', 'system')),
  constraint app_settings_paper_valid check (paper_size in ('A5')),
  constraint app_settings_orientation_valid check (paper_orientation in ('portrait'))
);

drop trigger if exists app_settings_set_updated_at on public.app_settings;
create trigger app_settings_set_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

alter table public.app_settings enable row level security;
revoke all on public.app_settings from public, anon;
grant select, insert, update on public.app_settings to authenticated;

drop policy if exists app_settings_admin_all on public.app_settings;
create policy app_settings_admin_all on public.app_settings
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Seed default singleton settings row (matches reference photograph defaults)
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- 5. Estimates & Estimate Line Items Tables -----------------------------------
create sequence if not exists public.estimate_number_seq start 1;

create table if not exists public.estimates (
  id uuid primary key default gen_random_uuid(),
  estimate_number text not null unique,
  party_name text not null,
  party_name_norm text generated always as (public.normalize_name(party_name)) stored,
  estimate_date date not null,
  estimate_time text not null,
  status text not null default 'saved',
  subtotal numeric(14, 2) not null default 0,
  total numeric(14, 2) not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint estimates_status_valid check (status in ('draft', 'saved')),
  constraint estimates_party_len check (length(party_name) <= 200),
  constraint estimates_saved_requires_party check (status = 'draft' or length(btrim(party_name)) > 0),
  constraint estimates_subtotal_nonneg check (subtotal >= 0),
  constraint estimates_total_nonneg check (total >= 0)
);

create index if not exists estimates_status_updated_idx on public.estimates (status, updated_at desc);
create index if not exists estimates_date_idx on public.estimates (estimate_date desc, created_at desc);
create index if not exists estimates_party_norm_idx on public.estimates (party_name_norm);
create index if not exists estimates_party_trgm_idx on public.estimates using gin (party_name extensions.gin_trgm_ops);
create index if not exists estimates_number_trgm_idx on public.estimates using gin (estimate_number extensions.gin_trgm_ops);

drop trigger if exists estimates_set_updated_at on public.estimates;
create trigger estimates_set_updated_at
  before update on public.estimates
  for each row execute function public.set_updated_at();

alter table public.estimates enable row level security;
revoke all on public.estimates from public, anon;
grant select, insert, update, delete on public.estimates to authenticated;

drop policy if exists estimates_admin_all on public.estimates;
create policy estimates_admin_all on public.estimates
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create table if not exists public.estimate_items (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references public.estimates(id) on delete cascade,
  inventory_item_id uuid references public.items(id) on delete set null,
  item_name text not null,
  quantity numeric(12, 3) not null,
  unit text not null default 'Nos',
  rate numeric(12, 2) not null,
  amount numeric(14, 2) not null,
  is_amount_overridden boolean not null default false,
  is_custom_item boolean not null default false,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint estimate_items_name_not_empty check (length(btrim(item_name)) > 0 and length(item_name) <= 300),
  constraint estimate_items_qty_pos check (quantity > 0),
  constraint estimate_items_unit_not_empty check (length(btrim(unit)) > 0 and length(unit) <= 20),
  constraint estimate_items_rate_nonneg check (rate >= 0),
  constraint estimate_items_amount_nonneg check (amount >= 0),
  constraint estimate_items_order_nonneg check (display_order >= 0)
);

create index if not exists estimate_items_estimate_order_idx
  on public.estimate_items (estimate_id, display_order asc);

alter table public.estimate_items enable row level security;
revoke all on public.estimate_items from public, anon;
grant select, insert, update, delete on public.estimate_items to authenticated;

drop policy if exists estimate_items_admin_all on public.estimate_items;
create policy estimate_items_admin_all on public.estimate_items
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- 6. Restricted RPC Functions -------------------------------------------------

-- 6a. Check if normalized item name already exists
create or replace function public.name_exists(p_name text, p_exclude uuid default null)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return exists (
    select 1
    from public.items i
    where i.name_norm = public.normalize_name(p_name)
      and (p_exclude is null or i.id <> p_exclude)
  );
end;
$$;

-- 6b. Batched DB-side duplicate detection (supports inventories of any size)
create or replace function public.existing_name_indexes(p_names text[])
returns integer[]
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if coalesce(array_length(p_names, 1), 0) > 2000 then
    raise exception 'Batch exceeds maximum size of 2000 names';
  end if;
  return (
    select coalesce(array_agg((t.i - 1)::integer order by t.i), '{}'::integer[])
    from unnest(p_names) with ordinality as t(n, i)
    where exists (
      select 1
      from public.items x
      where x.name_norm = public.normalize_name(t.n)
    )
  );
end;
$$;

-- 6c. Add New Items Import Mode (preserves existing inventory, skips duplicates)
create or replace function public.import_add_items(p_rows jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
  v_added integer;
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Import payload must be a JSON array';
  end if;

  v_total := jsonb_array_length(p_rows);
  if v_total = 0 then
    return jsonb_build_object('received', 0, 'added', 0, 'duplicates_skipped', 0);
  end if;
  if v_total > 2000 then
    raise exception 'Maximum 2000 rows per batch';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as r(name text, sale_price numeric, purchase_price numeric)
    where r.name is null
       or length(btrim(r.name)) = 0
       or length(r.name) > 300
       or r.sale_price is null
       or r.sale_price < 0
       or (r.purchase_price is not null and r.purchase_price < 0)
  ) then
    raise exception 'Invalid row detected in import batch';
  end if;

  with src as (
    select r.*, row_number() over () as rn
    from jsonb_to_recordset(p_rows) as r(name text, sale_price numeric, purchase_price numeric)
  ),
  dedup as (
    select distinct on (public.normalize_name(name))
      btrim(name) as name,
      round(sale_price, 2) as sale_price,
      case when purchase_price is null then null else round(purchase_price, 2) end as purchase_price
    from src
    order by public.normalize_name(name), rn
  ),
  ins as (
    insert into public.items (name, sale_price, purchase_price)
    select name, sale_price, purchase_price from dedup
    on conflict (name_norm) do nothing
    returning 1
  )
  select count(*) into v_added from ins;

  return jsonb_build_object(
    'received', v_total,
    'added', v_added,
    'duplicates_skipped', v_total - v_added
  );
end;
$$;

-- 6d. Atomic Replace Existing Inventory Mode (single transaction; estimates remain untouched)
create or replace function public.import_replace_inventory(p_rows jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
  v_deleted integer;
  v_inserted integer;
  v_in_file_dupes integer;
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Replacement dataset must be a JSON array';
  end if;

  v_total := jsonb_array_length(p_rows);
  if v_total = 0 then
    raise exception 'Replacement dataset cannot be empty';
  end if;
  if v_total > 50000 then
    raise exception 'Replacement dataset exceeds maximum limit of 50000 rows';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as r(name text, sale_price numeric, purchase_price numeric)
    where r.name is null
       or length(btrim(r.name)) = 0
       or length(r.name) > 300
       or r.sale_price is null
       or r.sale_price < 0
       or (r.purchase_price is not null and r.purchase_price < 0)
  ) then
    raise exception 'Replacement dataset contains invalid rows; transaction rolled back';
  end if;

  -- Delete all current inventory inside the same transaction.
  -- estimate_items.inventory_item_id uses ON DELETE SET NULL, preserving all estimates.
  with del as (
    delete from public.items returning 1
  )
  select count(*) into v_deleted from del;

  with src as (
    select r.*, row_number() over () as rn
    from jsonb_to_recordset(p_rows) as r(name text, sale_price numeric, purchase_price numeric)
  ),
  dedup as (
    select distinct on (public.normalize_name(name))
      btrim(name) as name,
      round(sale_price, 2) as sale_price,
      case when purchase_price is null then null else round(purchase_price, 2) end as purchase_price
    from src
    order by public.normalize_name(name), rn
  ),
  ins as (
    insert into public.items (name, sale_price, purchase_price)
    select name, sale_price, purchase_price from dedup
    returning 1
  )
  select count(*) into v_inserted from ins;

  v_in_file_dupes := v_total - v_inserted;

  return jsonb_build_object(
    'received', v_total,
    'deleted', v_deleted,
    'inserted', v_inserted,
    'duplicates_skipped', v_in_file_dupes
  );
end;
$$;

-- 6e. Generate unique formatted estimate reference number
create or replace function public.next_estimate_number()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text;
  v_seq bigint;
  v_year text;
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select coalesce(nullif(btrim(estimate_number_prefix), ''), 'EST')
  into v_prefix
  from public.app_settings
  where id = 1;

  v_prefix := coalesce(v_prefix, 'EST');
  v_seq := nextval('public.estimate_number_seq');
  v_year := to_char(now() at time zone 'Asia/Kolkata', 'YYYY');

  return v_prefix || '-' || v_year || '-' || lpad(v_seq::text, 4, '0');
end;
$$;

-- 6f. Atomic save/update of an estimate and all its line items
create or replace function public.save_estimate_atomic(
  p_estimate jsonb,
  p_items jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_estimate_number text;
  v_party_name text;
  v_estimate_date date;
  v_estimate_time text;
  v_status text;
  v_subtotal numeric(14, 2) := 0;
  v_item_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_estimate is null or jsonb_typeof(p_estimate) <> 'object' then
    raise exception 'Estimate header must be an object';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Estimate items must be an array';
  end if;

  v_id := nullif(p_estimate->>'id', '')::uuid;
  v_party_name := btrim(coalesce(p_estimate->>'party_name', ''));
  v_estimate_date := (p_estimate->>'estimate_date')::date;
  v_estimate_time := btrim(coalesce(p_estimate->>'estimate_time', ''));
  v_status := coalesce(nullif(p_estimate->>'status', ''), 'saved');

  if v_status not in ('draft', 'saved') then
    raise exception 'Invalid estimate status';
  end if;
  if v_status = 'saved' and length(v_party_name) = 0 then
    raise exception 'Party name is required to save an estimate';
  end if;
  if length(v_party_name) > 200 then
    raise exception 'Party name exceeds maximum length of 200 characters';
  end if;
  if v_estimate_date is null then
    raise exception 'Estimate date is required';
  end if;
  if length(v_estimate_time) = 0 then
    raise exception 'Estimate time is required';
  end if;

  v_item_count := jsonb_array_length(p_items);
  if v_status = 'saved' and v_item_count = 0 then
    raise exception 'Add at least one item before saving an estimate';
  end if;
  if v_item_count > 500 then
    raise exception 'Maximum 500 line items per estimate';
  end if;

  -- Validate every line item and compute server-authoritative subtotal
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as r(
      item_name text,
      quantity numeric,
      unit text,
      rate numeric,
      amount numeric,
      is_amount_overridden boolean
    )
    where r.item_name is null
       or length(btrim(r.item_name)) = 0
       or length(r.item_name) > 300
       or r.quantity is null
       or r.quantity <= 0
       or r.unit is null
       or length(btrim(r.unit)) = 0
       or length(r.unit) > 20
       or r.rate is null
       or r.rate < 0
       or r.amount is null
       or r.amount < 0
  ) then
    raise exception 'One or more line items contain invalid values';
  end if;

  select coalesce(sum(
    case
      when coalesce(r.is_amount_overridden, false) then round(r.amount, 2)
      else round(r.quantity * r.rate, 2)
    end
  ), 0)
  into v_subtotal
  from jsonb_to_recordset(p_items) as r(
    quantity numeric,
    rate numeric,
    amount numeric,
    is_amount_overridden boolean
  );

  if v_id is not null and exists (select 1 from public.estimates where id = v_id) then
    update public.estimates
    set party_name = v_party_name,
        estimate_date = v_estimate_date,
        estimate_time = v_estimate_time,
        status = v_status,
        subtotal = v_subtotal,
        total = v_subtotal
    where id = v_id
    returning estimate_number into v_estimate_number;
  else
    v_estimate_number := public.next_estimate_number();
    insert into public.estimates (
      id,
      estimate_number,
      party_name,
      estimate_date,
      estimate_time,
      status,
      subtotal,
      total,
      created_by
    )
    values (
      coalesce(v_id, gen_random_uuid()),
      v_estimate_number,
      v_party_name,
      v_estimate_date,
      v_estimate_time,
      v_status,
      v_subtotal,
      v_subtotal,
      (select auth.uid())
    )
    returning id, estimate_number into v_id, v_estimate_number;
  end if;

  -- Replace line items atomically in the same transaction
  delete from public.estimate_items where estimate_id = v_id;

  if v_item_count > 0 then
    insert into public.estimate_items (
      estimate_id,
      inventory_item_id,
      item_name,
      quantity,
      unit,
      rate,
      amount,
      is_amount_overridden,
      is_custom_item,
      display_order
    )
    select
      v_id,
      case
        when r.inventory_item_id is not null
         and exists (select 1 from public.items i where i.id = r.inventory_item_id)
        then r.inventory_item_id
        else null
      end,
      btrim(r.item_name),
      round(r.quantity, 3),
      btrim(r.unit),
      round(r.rate, 2),
      case
        when coalesce(r.is_amount_overridden, false) then round(r.amount, 2)
        else round(r.quantity * r.rate, 2)
      end,
      coalesce(r.is_amount_overridden, false),
      coalesce(r.is_custom_item, false),
      (t.ord - 1)::integer
    from jsonb_array_elements(p_items) with ordinality as t(elem, ord)
    cross join lateral jsonb_to_record(t.elem) as r(
      inventory_item_id uuid,
      item_name text,
      quantity numeric,
      unit text,
      rate numeric,
      amount numeric,
      is_amount_overridden boolean,
      is_custom_item boolean
    );
  end if;

  return jsonb_build_object(
    'id', v_id,
    'estimate_number', v_estimate_number,
    'subtotal', v_subtotal,
    'total', v_subtotal,
    'status', v_status,
    'item_count', v_item_count
  );
end;
$$;

-- 6g. Case-insensitive party name suggestions from saved estimates
create or replace function public.suggest_party_names(
  p_query text default '',
  p_limit integer default 8
)
returns table (party_name text, last_used timestamptz)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_clean text;
  v_lim integer;
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  v_clean := btrim(coalesce(p_query, ''));
  v_lim := greatest(1, least(coalesce(p_limit, 8), 25));

  return query
  with ranked as (
    select distinct on (e.party_name_norm)
      e.party_name,
      e.updated_at as last_used
    from public.estimates e
    where length(btrim(e.party_name)) > 0
      and (v_clean = '' or e.party_name ilike '%' || v_clean || '%')
    order by e.party_name_norm, e.updated_at desc
  )
  select r.party_name, r.last_used
  from ranked r
  order by r.last_used desc
  limit v_lim;
end;
$$;

-- 7. Function Execute Permissions ---------------------------------------------
revoke all on function public.name_exists(text, uuid) from public, anon;
grant execute on function public.name_exists(text, uuid) to authenticated;

revoke all on function public.existing_name_indexes(text[]) from public, anon;
grant execute on function public.existing_name_indexes(text[]) to authenticated;

revoke all on function public.import_add_items(jsonb) from public, anon;
grant execute on function public.import_add_items(jsonb) to authenticated;

revoke all on function public.import_replace_inventory(jsonb) from public, anon;
grant execute on function public.import_replace_inventory(jsonb) to authenticated;

revoke all on function public.next_estimate_number() from public, anon;
grant execute on function public.next_estimate_number() to authenticated;

revoke all on function public.save_estimate_atomic(jsonb, jsonb) from public, anon;
grant execute on function public.save_estimate_atomic(jsonb, jsonb) to authenticated;

revoke all on function public.suggest_party_names(text, integer) from public, anon;
grant execute on function public.suggest_party_names(text, integer) to authenticated;

revoke all on sequence public.estimate_number_seq from public, anon;
grant usage, select on sequence public.estimate_number_seq to authenticated;

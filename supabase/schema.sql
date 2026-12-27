-- =====================================================================
-- WEH-MEMS · Watany Eye Hospital · Medical Equipment Management System
-- Supabase / PostgreSQL schema
-- Run this whole file ONCE in Supabase → SQL Editor → New query → Run.
-- Safe to re-run: it uses IF NOT EXISTS / OR REPLACE where possible.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Enums ----------
do $$ begin
  create type equipment_status as enum
    ('operational','under_maintenance','out_of_service','under_installation','decommissioned');
exception when duplicate_object then null; end $$;

do $$ begin
  create type user_role as enum ('super_admin','manager','technician','viewer');
exception when duplicate_object then null; end $$;

-- ---------- Branches ----------
create table if not exists public.branches (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z]{2,5}$'),
  name_ar     text not null,
  name_en     text not null,
  address     text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Categories (hospital-wide) ----------
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name_en     text not null unique,
  name_ar     text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.categories add column if not exists section text not null default 'medical';

-- ---------- Departments (per branch) ----------
create table if not exists public.departments (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branches(id),
  name_en     text not null,
  name_ar     text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (branch_id, name_en)
);

-- ---------- Floors (per branch) ----------
create table if not exists public.floors (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branches(id),
  code        text not null,                 -- UG, G, 1, 2 …
  name_ar     text not null,
  name_en     text not null,
  sort_order  int  not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (branch_id, code)
);

-- ---------- Place types (hospital-wide): clinic, exam room, OR … ----------
create table if not exists public.room_types (
  id          uuid primary key default gen_random_uuid(),
  name_en     text not null unique,
  name_ar     text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- Rooms / places (on a floor) ----------
create table if not exists public.rooms (
  id             uuid primary key default gen_random_uuid(),
  branch_id      uuid not null references public.branches(id),
  floor_id       uuid not null references public.floors(id),
  room_type_id   uuid references public.room_types(id),
  department_id  uuid references public.departments(id),
  name           text not null,               -- e.g. Clinic 4 / عيادة 4
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (floor_id, name)
);

-- ---------- App settings (key → JSON), e.g. label layout ----------
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- ---------- User profiles ----------
create table if not exists public.profiles (
  id                 uuid primary key references auth.users(id) on delete cascade,
  email              text,
  full_name          text,
  role               user_role not null default 'viewer',
  branch_ids         uuid[],               -- NULL = all branches
  can_add            boolean not null default false,  -- technician may register equipment
  can_change_status  boolean not null default false,  -- technician may change status
  is_active          boolean not null default false,  -- admin must activate new users
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.profiles add column if not exists can_manage_users boolean not null default false; -- manager may create users
alter table public.profiles add column if not exists can_report_faults boolean not null default true;  -- may send fault reports
alter table public.profiles add column if not exists notify_faults boolean;
alter table public.profiles add column if not exists sections text[];
alter table public.profiles add column if not exists perms text[];        -- exact permission list; null = role defaults
alter table public.profiles add column if not exists valid_until date;    -- account stops working after this day (null = no limit)
alter table public.profiles add column if not exists job_title text;   -- medical / it / general — null = all sections                            -- gets new-fault alerts (null = engineering team)

-- ---------- ECN settings (single row) ----------
create table if not exists public.ecn_settings (
  id          int primary key default 1 check (id = 1),
  prefix      text not null default 'WEH' check (prefix ~ '^[A-Z0-9]{1,10}$'),
  separator   text not null default '-'   check (separator in ('-','/','_','.')),
  digits      int  not null default 4     check (digits between 3 and 8),
  updated_at  timestamptz not null default now()
);
insert into public.ecn_settings (id) values (1) on conflict do nothing;

-- One counter per branch and section. Only ever goes up: numbers are never reused.
create table if not exists public.ecn_sequences (
  branch_id    uuid not null references public.branches(id),
  section      text not null default 'medical',
  last_number  int not null default 0,
  primary key (branch_id, section)
);
alter table public.ecn_sequences add column if not exists section text not null default 'medical';
do $$ begin   -- older databases: key was the branch only
  if exists (select 1 from information_schema.key_column_usage k join information_schema.table_constraints c using (constraint_name, table_schema)
             where c.table_schema = 'public' and c.table_name = 'ecn_sequences' and c.constraint_type = 'PRIMARY KEY'
             group by c.constraint_name having count(*) = 1) then
    execute (select 'alter table public.ecn_sequences drop constraint ' || constraint_name from information_schema.table_constraints
             where table_schema = 'public' and table_name = 'ecn_sequences' and constraint_type = 'PRIMARY KEY');
    alter table public.ecn_sequences add primary key (branch_id, section);
  end if;
end $$;

-- ---------- Equipment ----------
create table if not exists public.equipment (
  id                 uuid primary key default gen_random_uuid(),
  ecn                text not null unique,
  ecn_branch_id      uuid not null references public.branches(id),   -- branch that issued the ECN (never changes)
  branch_id          uuid not null references public.branches(id),   -- current branch
  department_id      uuid references public.departments(id),
  category_id        uuid references public.categories(id),
  name               text not null check (length(trim(name)) > 0),
  manufacturer       text,
  model              text,
  serial_number      text,
  location           text,
  installation_date  date,
  purchase_date      date,
  warranty_expiry    date,
  supplier           text,
  status             equipment_status not null default 'operational',
  image_url          text,
  notes              text,
  legacy_code        text,
  extra              jsonb not null default '{}'::jsonb,   -- configurable extra fields
  is_archived        boolean not null default false,
  created_at         timestamptz not null default now(),
  created_by         uuid references auth.users(id) default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid references auth.users(id)
);
-- serial numbers must be unique (case-insensitive) when present
create unique index if not exists equipment_serial_unique
  on public.equipment (lower(trim(serial_number)))
  where serial_number is not null and trim(serial_number) <> '';
-- sections: medical equipment / IT (general maintenance has faults only)
alter table public.equipment add column if not exists section text not null default 'medical';
do $$ begin
  alter table public.equipment add constraint equipment_section_chk check (section in ('medical','it'));
exception when duplicate_object then null; end $$;
alter table public.equipment add column if not exists hostname     text;   -- IT: computer / device name on the network
alter table public.equipment add column if not exists ip_address   text;
alter table public.equipment add column if not exists mac_address  text;
alter table public.equipment add column if not exists os_version   text;   -- operating system / firmware
alter table public.equipment add column if not exists user_name    text;   -- IT: person / desk using it
create index if not exists equipment_section_idx  on public.equipment(section);
create index if not exists equipment_branch_idx   on public.equipment(branch_id);
create index if not exists equipment_status_idx   on public.equipment(status);
create index if not exists equipment_dept_idx     on public.equipment(department_id);
create index if not exists equipment_cat_idx      on public.equipment(category_id);
create index if not exists equipment_name_idx     on public.equipment(lower(name));

-- ---------- History tables ----------
create table if not exists public.ecn_history (
  id            bigserial primary key,
  ecn           text not null,
  equipment_id  uuid not null references public.equipment(id),
  branch_id     uuid not null references public.branches(id),
  source        text not null default 'auto',  -- auto | import
  assigned_at   timestamptz not null default now(),
  assigned_by   uuid references auth.users(id)
);

create table if not exists public.status_history (
  id            bigserial primary key,
  equipment_id  uuid not null references public.equipment(id),
  old_status    equipment_status,
  new_status    equipment_status not null,
  reason        text,
  remarks       text,
  changed_by    uuid references auth.users(id),
  changed_at    timestamptz not null default now()
);
create index if not exists status_history_eq_idx on public.status_history(equipment_id);

create table if not exists public.transfer_history (
  id                 bigserial primary key,
  equipment_id       uuid not null references public.equipment(id),
  from_branch_id     uuid references public.branches(id),
  to_branch_id       uuid references public.branches(id),
  from_department_id uuid references public.departments(id),
  to_department_id   uuid references public.departments(id),
  from_location      text,
  to_location        text,
  reason             text,
  transferred_by     uuid references auth.users(id),
  transferred_at     timestamptz not null default now()
);
create index if not exists transfer_history_eq_idx on public.transfer_history(equipment_id);

create table if not exists public.audit_log (
  id            bigserial primary key,
  table_name    text not null,
  action        text not null,
  record_id     text,
  equipment_id  uuid,
  old_data      jsonb,
  new_data      jsonb,
  user_id       uuid,
  user_email    text,
  created_at    timestamptz not null default now()
);
create index if not exists audit_log_eq_idx   on public.audit_log(equipment_id);
create index if not exists audit_log_time_idx on public.audit_log(created_at desc);

alter table public.equipment        add column if not exists floor_id uuid references public.floors(id);
alter table public.equipment        add column if not exists room_id  uuid references public.rooms(id);
alter table public.transfer_history add column if not exists from_room_id uuid references public.rooms(id);
alter table public.transfer_history add column if not exists to_room_id   uuid references public.rooms(id);
create index if not exists equipment_room_idx on public.equipment(room_id);

-- =====================================================================
-- Permission helpers (SECURITY DEFINER so RLS can call them safely)
-- =====================================================================
create or replace function public.my_profile()
returns public.profiles language sql stable security definer set search_path = public as $$
  select * from public.profiles where id = auth.uid() and is_active and (valid_until is null or valid_until >= (now() at time zone 'Africa/Cairo')::date)
$$;

create or replace function public.my_role()
returns user_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active and (valid_until is null or valid_until >= (now() at time zone 'Africa/Cairo')::date)
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'super_admin' from public.profiles where id = auth.uid() and is_active and (valid_until is null or valid_until >= (now() at time zone 'Africa/Cairo')::date)), false)
$$;

create or replace function public.is_manager_or_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('super_admin','manager') from public.profiles where id = auth.uid() and is_active and (valid_until is null or valid_until >= (now() at time zone 'Africa/Cairo')::date)), false)
$$;

-- ---------- Fine-grained permissions ----------
-- Every user has an exact list of permissions. NULL = the defaults of his role (keeps old accounts working).
create or replace function public.all_perms() returns text[] language sql immutable as $$
  select array['eq_add','eq_edit','eq_status','eq_transfer','eq_archive','eq_import','labels',
               'fault_report','fault_work','fault_approve','pm_record','pm_plan',
               'reports','export','audit','places','users','settings']
$$;
create or replace function public.role_perms(p_role user_role, p_add boolean default false, p_status boolean default false,
                                             p_users boolean default false, p_report boolean default true)
returns text[] language sql immutable as $$
  select case p_role
    when 'super_admin' then public.all_perms()
    when 'manager' then array['eq_add','eq_edit','eq_status','eq_transfer','eq_archive','eq_import','labels',
                              'fault_work','fault_approve','pm_record','pm_plan','reports','export','audit','places']
                        || case when p_users then array['users'] else '{}'::text[] end
                        || case when p_report then array['fault_report'] else '{}'::text[] end
    when 'technician' then array['eq_edit','fault_work','pm_record','pm_plan','reports','export']
                        || case when p_add then array['eq_add','labels'] else '{}'::text[] end
                        || case when p_status then array['eq_status'] else '{}'::text[] end
                        || case when p_report then array['fault_report'] else '{}'::text[] end
    else array['reports'] || case when p_report then array['fault_report'] else '{}'::text[] end
  end
$$;
create or replace function public.perms_of(p public.profiles) returns text[] language sql stable as $$
  select case when p.id is null then '{}'::text[]
              when p.role = 'super_admin' then public.all_perms()
              when p.perms is not null then p.perms
              else public.role_perms(p.role, p.can_add, p.can_change_status, p.can_manage_users, p.can_report_faults) end
$$;
create or replace function public.has_perm(k text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select k = any(public.perms_of(p)) from public.profiles p
                   where p.id = auth.uid() and p.is_active and (p.valid_until is null or p.valid_until >= (now() at time zone 'Africa/Cairo')::date)), false)
$$;
create or replace function public.my_perms()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((select public.perms_of(p) from public.profiles p
                   where p.id = auth.uid() and p.is_active and (p.valid_until is null or p.valid_until >= (now() at time zone 'Africa/Cairo')::date)), '{}'::text[])
$$;
grant execute on function public.has_perm(text) to authenticated;
grant execute on function public.my_perms() to authenticated;

create or replace function public.can_see_branch(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.role in ('super_admin','manager') or p.branch_ids is null or b = any(p.branch_ids)
    from public.profiles p where p.id = auth.uid() and p.is_active and (p.valid_until is null or p.valid_until >= (now() at time zone 'Africa/Cairo')::date)), false)
$$;

create or replace function public.can_edit_branch(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select (p.role in ('super_admin','manager') or p.branch_ids is null or b = any(p.branch_ids))
       and public.perms_of(p) && array['eq_add','eq_edit','eq_status','eq_transfer','eq_archive']
    from public.profiles p where p.id = auth.uid() and p.is_active and (p.valid_until is null or p.valid_until >= (now() at time zone 'Africa/Cairo')::date)), false)
$$;

-- sections the user works in (null = all). Super Admin: all.
create or replace function public.has_section(sec text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.role = 'super_admin' or p.sections is null or sec = any(p.sections)
                   from public.profiles p where p.id = auth.uid() and p.is_active and (p.valid_until is null or p.valid_until >= (now() at time zone 'Africa/Cairo')::date)), false)
$$;
-- manager of this section (approves / closes, manages its data)
create or replace function public.manages_section(sec text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (p.role = 'super_admin' or p.sections is null or sec = any(p.sections))
                          and 'fault_approve' = any(public.perms_of(p))
                   from public.profiles p where p.id = auth.uid() and p.is_active and (p.valid_until is null or p.valid_until >= (now() at time zone 'Africa/Cairo')::date)), false)
$$;

-- =====================================================================
-- ECN generation — done inside the database with a row lock,
-- so two users saving at the same moment can never get the same number.
-- =====================================================================
drop function if exists public.next_ecn(uuid);
create or replace function public.ecn_head(p_branch uuid, p_section text)
returns text language sql stable security definer set search_path = public as $$
  select s.prefix || s.separator || case when p_section = 'it' then 'IT' || s.separator else '' end || b.code || s.separator
  from public.ecn_settings s, public.branches b where s.id = 1 and b.id = p_branch
$$;
create or replace function public.next_ecn(p_branch uuid, p_section text default 'medical')
returns text language plpgsql security definer set search_path = public as $$
declare
  v_head text; v_n int; s public.ecn_settings;
begin
  v_head := public.ecn_head(p_branch, p_section);
  if v_head is null then raise exception 'Unknown branch'; end if;
  select * into s from public.ecn_settings where id = 1;
  insert into public.ecn_sequences(branch_id, section, last_number) values (p_branch, p_section, 0)
    on conflict (branch_id, section) do nothing;
  loop
    update public.ecn_sequences set last_number = last_number + 1
      where branch_id = p_branch and section = p_section returning last_number into v_n;
    -- skip any number already taken (e.g. imported manually)
    exit when not exists (select 1 from public.equipment where ecn = v_head || lpad(v_n::text, s.digits, '0'));
  end loop;
  return v_head || lpad(v_n::text, s.digits, '0');
end $$;
revoke all on function public.next_ecn(uuid, text) from public, anon, authenticated;

-- BEFORE INSERT: assign ECN, enforce insert rights for technicians
create or replace function public.equipment_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.ecn_settings; v_code text; v_num int; p public.profiles;
begin
  p := public.my_profile();
  if auth.uid() is not null then
    if p.id is null then raise exception 'Account not active'; end if;
    if not ('eq_add' = any(public.perms_of(p))) then
      raise exception 'You are not allowed to add equipment';
    end if;
  end if;

  new.ecn_branch_id := new.branch_id;
  new.created_at := now(); new.updated_at := now();
  new.created_by := coalesce(auth.uid(), new.created_by);

  if new.ecn is null or trim(new.ecn) = '' then
    if not (auth.uid() is null or public.has_section(new.section)) then raise exception 'You do not work in this section'; end if;
    new.ecn := public.next_ecn(new.branch_id, new.section);
  else
    -- imported ECN: must match format and branch, then push the counter forward
    new.ecn := upper(trim(new.ecn));
    select * into s from public.ecn_settings where id = 1;
    select code into v_code from public.branches where id = new.branch_id;
    if position(public.ecn_head(new.branch_id, new.section) in new.ecn) <> 1 or new.ecn !~ '[0-9]+$' then
      raise exception 'ECN % does not match the ECN format of branch %', new.ecn, v_code
        using hint = 'Leave ECN empty to auto-generate';
    end if;
    v_num := (regexp_match(new.ecn, '([0-9]+)$'))[1]::int;
    insert into public.ecn_sequences(branch_id, section, last_number) values (new.branch_id, new.section, v_num)
      on conflict (branch_id, section) do update
      set last_number = greatest(public.ecn_sequences.last_number, excluded.last_number);
  end if;
  return new;
end $$;

-- ECN ever used (even archived) can never come back: the unique constraint on
-- equipment.ecn plus "no delete" policy guarantees this.

create or replace function public.equipment_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.ecn_history(ecn, equipment_id, branch_id, source, assigned_by)
    values (new.ecn, new.id, new.ecn_branch_id,
            case when current_setting('neh.import', true) = 'on' then 'import' else 'auto' end,
            auth.uid());
  insert into public.status_history(equipment_id, old_status, new_status, reason, changed_by)
    values (new.id, null, new.status, 'Registered', auth.uid());
  return new;
end $$;

-- BEFORE UPDATE: ECN immutable, technician limits, auto history
create or replace function public.equipment_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if new.ecn is distinct from old.ecn or new.ecn_branch_id is distinct from old.ecn_branch_id then
    raise exception 'ECN is permanent and cannot be changed';
  end if;
  if new.section is distinct from old.section then
    raise exception 'The section of a registered device cannot be changed';
  end if;
  new.created_at := old.created_at; new.created_by := old.created_by;
  new.updated_at := now(); new.updated_by := auth.uid();

  p := public.my_profile();
  if auth.uid() is not null then
    if p.id is null then raise exception 'Account not active'; end if;
    if new.is_archived is distinct from old.is_archived
       or (new.status = 'decommissioned' and old.status <> 'decommissioned') then
      if not ('eq_archive' = any(public.perms_of(p))) then raise exception 'You are not allowed to archive or decommission equipment'; end if;
    elsif new.status is distinct from old.status and not ('eq_status' = any(public.perms_of(p))) then
      raise exception 'You are not allowed to change equipment status';
    end if;
    if (new.branch_id is distinct from old.branch_id or new.department_id is distinct from old.department_id
        or new.floor_id is distinct from old.floor_id or new.room_id is distinct from old.room_id
        or new.location is distinct from old.location)
       and not ('eq_transfer' = any(public.perms_of(p)) or ('eq_edit' = any(public.perms_of(p)) and new.branch_id = old.branch_id)) then
      raise exception 'You are not allowed to transfer equipment';
    end if;
    if (to_jsonb(new) - array['status','branch_id','department_id','floor_id','room_id','location','is_archived','updated_at','updated_by'])
       is distinct from (to_jsonb(old) - array['status','branch_id','department_id','floor_id','room_id','location','is_archived','updated_at','updated_by'])
       and not ('eq_edit' = any(public.perms_of(p))) then
      raise exception 'You are not allowed to edit equipment data';
    end if;
  end if;

  if new.status is distinct from old.status then
    insert into public.status_history(equipment_id, old_status, new_status, reason, remarks, changed_by)
    values (new.id, old.status, new.status,
            nullif(current_setting('neh.reason', true), ''),
            nullif(current_setting('neh.remarks', true), ''), auth.uid());
  end if;

  if new.branch_id is distinct from old.branch_id
     or new.department_id is distinct from old.department_id
     or new.location is distinct from old.location
     or new.room_id is distinct from old.room_id
     or new.floor_id is distinct from old.floor_id then
    insert into public.transfer_history(equipment_id, from_branch_id, to_branch_id,
        from_department_id, to_department_id, from_room_id, to_room_id, from_location, to_location, reason, transferred_by)
    values (new.id, old.branch_id, new.branch_id, old.department_id, new.department_id, old.room_id, new.room_id,
            old.location, new.location, nullif(current_setting('neh.reason', true), ''), auth.uid());
  end if;
  return new;
end $$;

-- room decides the floor; room must be in the equipment's branch
create or replace function public.equipment_place_check()
returns trigger language plpgsql as $$
declare r public.rooms;
begin
  if new.room_id is not null then
    select * into r from public.rooms where id = new.room_id;
    if r.branch_id is distinct from new.branch_id then raise exception 'The room belongs to another branch'; end if;
    new.floor_id := r.floor_id;
  elsif new.floor_id is not null and not exists (select 1 from public.floors where id = new.floor_id and branch_id = new.branch_id) then
    raise exception 'The floor belongs to another branch';
  end if;
  return new;
end $$;

create or replace function public.block_delete()
returns trigger language plpgsql as $$
begin
  raise exception 'Records in % cannot be deleted. Archive or decommission instead.', tg_table_name;
end $$;

drop trigger if exists equipment_bi on public.equipment;
create trigger equipment_bi before insert on public.equipment
  for each row execute function public.equipment_before_insert();
drop trigger if exists equipment_ai on public.equipment;
create trigger equipment_ai after insert on public.equipment
  for each row execute function public.equipment_after_insert();
drop trigger if exists equipment_bu on public.equipment;
create trigger equipment_bu before update on public.equipment
  for each row execute function public.equipment_before_update();
drop trigger if exists equipment_place on public.equipment;
create trigger equipment_place before insert or update of room_id, floor_id, branch_id on public.equipment
  for each row execute function public.equipment_place_check();
drop trigger if exists equipment_bd on public.equipment;
create trigger equipment_bd before delete on public.equipment
  for each row execute function public.block_delete();
drop trigger if exists audit_bd on public.audit_log;
create trigger audit_bd before delete or update on public.audit_log
  for each row execute function public.block_delete();

-- =====================================================================
-- Actions with a reason (called from the app)
-- =====================================================================
create or replace function public.change_status(p_id uuid, p_status equipment_status, p_reason text, p_remarks text default null)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if p_reason is null or trim(p_reason) = '' then raise exception 'A reason is required'; end if;
  perform set_config('neh.reason', p_reason, true);
  perform set_config('neh.remarks', coalesce(p_remarks, ''), true);
  update public.equipment set status = p_status where id = p_id;
  if not found then raise exception 'Equipment not found or no permission'; end if;
end $$;

drop function if exists public.transfer_equipment(uuid, uuid, uuid, text, text);
create or replace function public.transfer_equipment(p_id uuid, p_branch uuid, p_department uuid, p_location text, p_reason text,
                                                     p_floor uuid default null, p_room uuid default null)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if p_reason is null or trim(p_reason) = '' then raise exception 'A reason is required'; end if;
  perform set_config('neh.reason', p_reason, true);
  update public.equipment
     set branch_id = p_branch, department_id = p_department, location = p_location, floor_id = p_floor, room_id = p_room
   where id = p_id;
  if not found then raise exception 'Equipment not found or no permission'; end if;
end $$;

create or replace function public.set_archived(p_id uuid, p_archived boolean, p_reason text)
returns void language plpgsql security invoker set search_path = public as $$
begin
  perform set_config('neh.reason', coalesce(p_reason,''), true);
  update public.equipment set is_archived = p_archived where id = p_id;
  if not found then raise exception 'Equipment not found or no permission'; end if;
end $$;

-- Bulk import: one call, all-or-nothing. rows = json array of equipment objects.
create or replace function public.import_equipment(p_rows jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare r jsonb; n int := 0;
begin
  if not public.has_perm('eq_import') then raise exception 'You are not allowed to import equipment'; end if;
  perform set_config('neh.import', 'on', true);
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.equipment(ecn, legacy_code, name, category_id, manufacturer, model, serial_number,
      branch_id, department_id, floor_id, room_id, location, installation_date, purchase_date, warranty_expiry,
      supplier, status, notes, section, hostname, ip_address, mac_address, os_version, user_name)
    values (nullif(r->>'ecn',''), nullif(r->>'legacy_code',''), r->>'name',
      nullif(r->>'category_id','')::uuid, nullif(r->>'manufacturer',''), nullif(r->>'model',''),
      nullif(r->>'serial_number',''), (r->>'branch_id')::uuid, nullif(r->>'department_id','')::uuid,
      nullif(r->>'floor_id','')::uuid, nullif(r->>'room_id','')::uuid,
      nullif(r->>'location',''), nullif(r->>'installation_date','')::date,
      nullif(r->>'purchase_date','')::date, nullif(r->>'warranty_expiry','')::date,
      nullif(r->>'supplier',''), coalesce(nullif(r->>'status',''),'operational')::equipment_status,
      nullif(r->>'notes',''), coalesce(nullif(r->>'section',''),'medical'),
      nullif(r->>'hostname',''), nullif(r->>'ip_address',''), nullif(r->>'mac_address',''), nullif(r->>'os_version',''), nullif(r->>'user_name',''));
    n := n + 1;
  end loop;
  return n;
end $$;

-- =====================================================================
-- Generic audit trail
-- =====================================================================
create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_eq uuid; v_rec text; v_email text;
begin
  if tg_op in ('UPDATE','DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then v_new := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    -- keep only changed keys
    select jsonb_object_agg(key, value) into v_new from jsonb_each(v_new) n
      where n.value is distinct from v_old->n.key and n.key not in ('updated_at','updated_by');
    select jsonb_object_agg(key, value) into v_old from jsonb_each(to_jsonb(old)) o
      where v_new ? o.key;
    if v_new is null then return null; end if;
  end if;
  v_rec := coalesce(v_new->>'id', v_old->>'id', to_jsonb(new)->>'id');
  if tg_table_name = 'equipment' then v_eq := coalesce((to_jsonb(new)->>'id'), (to_jsonb(old)->>'id'))::uuid;
  elsif coalesce(to_jsonb(new), to_jsonb(old)) ? 'equipment_id' then v_eq := nullif(coalesce(to_jsonb(new)->>'equipment_id', to_jsonb(old)->>'equipment_id'), '')::uuid; end if;
  select email into v_email from public.profiles where id = auth.uid();
  insert into public.audit_log(table_name, action, record_id, equipment_id, old_data, new_data, user_id, user_email)
  values (tg_table_name,
          case tg_op when 'INSERT' then 'create' when 'UPDATE' then
            case when tg_table_name = 'equipment' and v_new ? 'status' then 'status_change'
                 when tg_table_name = 'equipment' and v_new ? 'branch_id' then 'transfer'
                 when tg_table_name = 'equipment' and v_new ? 'is_archived' then 'archive'
                 when tg_table_name = 'profiles' and (v_new ? 'role' or v_new ? 'branch_ids' or v_new ? 'can_add' or v_new ? 'can_change_status' or v_new ? 'is_active' or v_new ? 'perms' or v_new ? 'valid_until' or v_new ? 'sections') then 'permission_change'
                 else 'update' end
          else lower(tg_op) end,
          coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id'), v_eq, v_old, v_new, auth.uid(), v_email);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['equipment','branches','departments','categories','profiles','ecn_settings','floors','rooms','room_types','app_settings'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I
                    for each row execute function public.audit_trigger()', t, t);
  end loop;
end $$;

-- updated_at for branches/profiles
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists branches_touch on public.branches;
create trigger branches_touch before update on public.branches for each row execute function public.touch_updated_at();
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

-- New sign-ups get a profile. The very first user becomes Super Admin (active);
-- everyone after that waits for the admin to activate them.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists (select 1 from public.profiles) into first_user;
  insert into public.profiles(id, email, full_name, role, is_active)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)),
          case when first_user then 'super_admin'::user_role else 'viewer'::user_role end,
          first_user);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- A user may not change his own role / activation
create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() and coalesce(current_setting('neh.user_admin', true), '') <> 'on' then
    if new.can_manage_users is distinct from old.can_manage_users or new.can_report_faults is distinct from old.can_report_faults
       or new.notify_faults is distinct from old.notify_faults or new.sections is distinct from old.sections
       or new.perms is distinct from old.perms or new.valid_until is distinct from old.valid_until or new.job_title is distinct from old.job_title then
      raise exception 'Only the Super Administrator can change permissions';
    end if;
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active
       or new.branch_ids is distinct from old.branch_ids or new.can_add is distinct from old.can_add
       or new.can_change_status is distinct from old.can_change_status then
      raise exception 'Only the Super Administrator can change permissions';
    end if;
  end if;
  if old.id = auth.uid() and old.role = 'super_admin' and (new.role <> 'super_admin' or not new.is_active) then
    raise exception 'You cannot remove your own Super Administrator access';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.profiles_guard();

-- =====================================================================
-- Views & dashboard statistics (respect the caller's permissions)
-- =====================================================================
drop view if exists public.v_equipment;
create view public.v_equipment with (security_invoker = true) as
select e.*,
       f.code as floor_code, f.name_ar as floor_name_ar, f.name_en as floor_name_en, f.sort_order as floor_sort,
       r.name as room_name, rt.name_ar as room_type_name_ar, rt.name_en as room_type_name_en,
       b.code  as branch_code,  b.name_ar as branch_name_ar,  b.name_en as branch_name_en,
       d.name_ar as department_name_ar, d.name_en as department_name_en,
       c.name_ar as category_name_ar,   c.name_en as category_name_en
from public.equipment e
join public.branches b on b.id = e.branch_id
left join public.departments d on d.id = e.department_id
left join public.categories  c on c.id = e.category_id
left join public.floors      f on f.id = e.floor_id
left join public.rooms       r on r.id = e.room_id
left join public.room_types rt on rt.id = r.room_type_id;

drop function if exists public.dashboard_stats(uuid);
create or replace function public.dashboard_stats(p_branch uuid default null, p_section text default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with e as (select * from public.v_equipment
             where not is_archived and (p_branch is null or branch_id = p_branch) and (p_section is null or section = p_section))
  select jsonb_build_object(
    'total',              (select count(*) from e),
    'by_status',          coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from e group by status) s), '{}'),
    'by_branch',          coalesce((select jsonb_agg(x order by x->>'code') from (
                             select jsonb_build_object('id', b.id, 'code', b.code, 'name_ar', b.name_ar, 'name_en', b.name_en,
                               'total', count(e.id),
                               'operational', count(e.id) filter (where e.status='operational'),
                               'attention', count(e.id) filter (where e.status in ('under_maintenance','out_of_service'))) x
                             from public.branches b left join e on e.branch_id = b.id
                             where b.is_active and public.can_see_branch(b.id)
                             group by b.id) q), '[]'),
    'by_department',      coalesce((select jsonb_agg(jsonb_build_object('name_ar', coalesce(department_name_ar,'—'), 'name_en', coalesce(department_name_en,'—'), 'n', n) order by n desc)
                             from (select department_name_ar, department_name_en, count(*) n from e group by 1,2) q), '[]'),
    'by_category',        coalesce((select jsonb_agg(jsonb_build_object('name_ar', coalesce(category_name_ar,'—'), 'name_en', coalesce(category_name_en,'—'), 'n', n) order by n desc)
                             from (select category_name_ar, category_name_en, count(*) n from e group by 1,2) q), '[]'),
    'by_manufacturer',    coalesce((select jsonb_agg(jsonb_build_object('name', m, 'n', n) order by n desc)
                             from (select coalesce(nullif(trim(manufacturer),''),'—') m, count(*) n from e group by 1 order by 2 desc limit 12) q), '[]'),
    'warranty_expiring',  (select count(*) from e where warranty_expiry between current_date and current_date + 90),
    'archived',           (select count(*) from public.equipment where is_archived and (p_branch is null or branch_id = p_branch) and (p_section is null or section = p_section))
  )
$$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.branches         enable row level security;
alter table public.categories       enable row level security;
alter table public.departments      enable row level security;
alter table public.profiles         enable row level security;
alter table public.ecn_settings     enable row level security;
alter table public.ecn_sequences    enable row level security;
alter table public.equipment        enable row level security;
alter table public.ecn_history      enable row level security;
alter table public.status_history   enable row level security;
alter table public.transfer_history enable row level security;
alter table public.audit_log        enable row level security;
alter table public.floors           enable row level security;
alter table public.rooms            enable row level security;
alter table public.room_types       enable row level security;
alter table public.app_settings     enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- reference data: any active user reads, only Super Admin writes
create policy branches_read  on public.branches    for select to authenticated using (public.my_role() is not null);
create policy branches_ins   on public.branches    for insert to authenticated with check (public.has_perm('settings'));
create policy branches_upd   on public.branches    for update to authenticated using (public.has_perm('settings')) with check (public.has_perm('settings'));
create policy categories_read on public.categories for select to authenticated using (public.my_role() is not null);
create policy categories_ins  on public.categories for insert to authenticated with check (public.has_perm('settings'));
create policy categories_upd  on public.categories for update to authenticated using (public.has_perm('settings')) with check (public.has_perm('settings'));
create policy departments_read on public.departments for select to authenticated using (public.my_role() is not null);
create policy departments_ins  on public.departments for insert to authenticated with check (public.has_perm('places'));
create policy departments_upd  on public.departments for update to authenticated using (public.has_perm('settings')) with check (public.has_perm('settings'));
create policy app_settings_read on public.app_settings for select to authenticated using (public.my_role() is not null);
create policy app_settings_ins  on public.app_settings for insert to authenticated with check (public.is_manager_or_admin());
create policy app_settings_upd  on public.app_settings for update to authenticated using (public.is_manager_or_admin()) with check (public.is_manager_or_admin());
-- floors / rooms / place types: everyone active reads; Super Admin and Managers add and edit
create policy floors_read on public.floors for select to authenticated using (public.my_role() is not null);
create policy floors_ins  on public.floors for insert to authenticated with check (public.has_perm('places'));
create policy floors_upd  on public.floors for update to authenticated using (public.has_perm('places')) with check (public.has_perm('places'));
create policy rooms_read  on public.rooms  for select to authenticated using (public.my_role() is not null);
create policy rooms_ins   on public.rooms  for insert to authenticated with check (public.has_perm('places'));
create policy rooms_upd   on public.rooms  for update to authenticated using (public.has_perm('places')) with check (public.has_perm('places'));
create policy room_types_read on public.room_types for select to authenticated using (public.my_role() is not null);
create policy room_types_ins  on public.room_types for insert to authenticated with check (public.has_perm('places'));
create policy room_types_upd  on public.room_types for update to authenticated using (public.has_perm('places')) with check (public.has_perm('places'));
create policy ecn_settings_read on public.ecn_settings for select to authenticated using (public.my_role() is not null);
create policy ecn_settings_upd  on public.ecn_settings for update to authenticated using (public.has_perm('settings')) with check (public.has_perm('settings'));
-- ecn_sequences: no policies → nobody touches it directly (only the definer functions)

-- profiles
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_manager_or_admin() or public.has_perm('users'));
create policy profiles_upd on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- equipment
create policy equipment_read on public.equipment for select to authenticated
  using (public.can_see_branch(branch_id) and public.has_section(section));
create policy equipment_ins on public.equipment for insert to authenticated
  with check (public.can_edit_branch(branch_id) and public.has_section(section));
create policy equipment_upd on public.equipment for update to authenticated
  using (public.can_edit_branch(branch_id) and public.has_section(section))
  with check ((public.can_edit_branch(branch_id) or public.has_perm('eq_transfer')) and public.has_section(section));
-- no delete policy → deletes are refused

-- histories: read follows equipment visibility; written only by triggers
create policy ecn_history_read on public.ecn_history for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id));
create policy status_history_read on public.status_history for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id));
create policy transfer_history_read on public.transfer_history for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id));
create policy audit_read on public.audit_log for select to authenticated
  using (public.has_perm('audit'));

grant usage on schema public to anon, authenticated;
grant select, insert, update on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.change_status(uuid, equipment_status, text, text) to authenticated;
grant execute on function public.transfer_equipment(uuid, uuid, uuid, text, text, uuid, uuid) to authenticated;
grant execute on function public.set_archived(uuid, boolean, text) to authenticated;
grant execute on function public.import_equipment(jsonb) to authenticated;
grant execute on function public.dashboard_stats(uuid, text) to authenticated;
revoke insert, update on public.audit_log, public.ecn_history, public.status_history,
  public.transfer_history, public.ecn_sequences from authenticated;

-- =====================================================================
-- User administration from inside the app
-- Super Admin, or a Manager given "may create users", can create accounts
-- with a password, change roles/branches/permissions and reset passwords.
-- =====================================================================
create or replace function public.can_manage_users()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('users')
$$;

create or replace function public._check_user_admin(p_target_role user_role, p_target uuid default null)
returns void language plpgsql stable security definer set search_path = public as $$
declare t public.profiles;
begin
  if not public.can_manage_users() then raise exception 'You are not allowed to manage users'; end if;
  if not public.is_admin() then
    if p_target_role = 'super_admin' then raise exception 'Only the Super Administrator can create or edit administrators'; end if;
    if p_target is not null then
      select * into t from public.profiles where id = p_target;
      if t.role = 'super_admin' then raise exception 'Only the Super Administrator can edit administrators'; end if;
    end if;
  end if;
end $$;

drop function if exists public.admin_create_user(text, text, text, user_role, uuid[], boolean, boolean, boolean);
drop function if exists public.admin_create_user(text, text, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean);
drop function if exists public.admin_create_user(text, text, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean, text[]);
drop function if exists public.admin_update_user(uuid, text, user_role, uuid[], boolean, boolean, boolean, boolean);
drop function if exists public.admin_update_user(uuid, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean, boolean);
drop function if exists public.admin_update_user(uuid, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean, boolean, text[]);

-- clean a permission list and make sure a non-admin only hands out what he has himself
create or replace function public._clean_perms(p_role user_role, p_perms text[])
returns text[] language plpgsql stable security definer set search_path = public as $$
declare v text[];
begin
  if p_role = 'super_admin' or p_perms is null then return null; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v
    from unnest(p_perms) x where x = any(public.all_perms());
  if not public.is_admin() then
    if v && array['users','settings'] then raise exception 'Only the Super Administrator can give user or settings permissions'; end if;
    if not (v <@ public.my_perms()) then raise exception 'You can only give permissions that you have yourself'; end if;
  end if;
  return v;
end $$;

create or replace function public.admin_create_user(
  p_email text, p_password text, p_full_name text, p_role user_role,
  p_branch_ids uuid[] default null, p_can_add boolean default false,
  p_can_change_status boolean default false, p_can_manage_users boolean default false,
  p_can_report_faults boolean default true, p_notify_faults boolean default null, p_sections text[] default null,
  p_perms text[] default null, p_valid_until date default null, p_job_title text default null)
returns uuid language plpgsql security definer set search_path = public, extensions, auth as $$
declare v_id uuid := gen_random_uuid(); v_email text := lower(trim(p_email)); v_perms text[];
begin
  perform public._check_user_admin(p_role);
  v_perms := public._clean_perms(p_role, p_perms);
  if p_perms is null and not public.is_admin() and p_role = 'manager' and p_can_manage_users then
    raise exception 'Only the Super Administrator can give user permissions';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid email'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then raise exception 'This email is already registered'; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(p_password, gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('full_name', p_full_name), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          'email', now(), now(), now());

  perform set_config('neh.user_admin', 'on', true);
  update public.profiles set
    full_name = nullif(trim(p_full_name), ''), role = p_role, is_active = true,
    branch_ids = case when p_role in ('super_admin','manager') then null else p_branch_ids end,
    can_add = (p_role = 'technician' and p_can_add),
    can_change_status = (p_role = 'technician' and p_can_change_status),
    can_manage_users = (p_role = 'manager' and p_can_manage_users and public.is_admin()),
    can_report_faults = coalesce(p_can_report_faults, true), notify_faults = p_notify_faults,
    sections = case when p_role = 'super_admin' then null else p_sections end,
    perms = v_perms, valid_until = case when p_role = 'super_admin' then null else p_valid_until end,
    job_title = nullif(trim(p_job_title), '')
  where id = v_id;
  return v_id;
end $$;

create or replace function public.admin_update_user(
  p_id uuid, p_full_name text, p_role user_role, p_branch_ids uuid[], p_can_add boolean,
  p_can_change_status boolean, p_is_active boolean, p_can_manage_users boolean default null,
  p_can_report_faults boolean default null, p_notify_faults boolean default null, p_sections text[] default null,
  p_perms text[] default null, p_valid_until date default null, p_job_title text default null)
returns void language plpgsql security definer set search_path = public as $$
declare old public.profiles; v_perms text[];
begin
  perform public._check_user_admin(p_role, p_id);
  select * into old from public.profiles where id = p_id;
  if old.id is null then raise exception 'User not found'; end if;
  if p_id = auth.uid() and (p_role is distinct from old.role or not p_is_active) then
    raise exception 'You cannot change your own role or deactivate yourself';
  end if;
  v_perms := case when p_perms is not null and old.perms is not null and p_perms @> old.perms and p_perms <@ old.perms
                   and p_role = old.role then old.perms
                   else public._clean_perms(p_role, p_perms) end;
  if p_id = auth.uid() and not public.is_admin()
     and (v_perms is distinct from old.perms or p_valid_until is distinct from old.valid_until) then
    raise exception 'You cannot change your own permissions';
  end if;
  perform set_config('neh.user_admin', 'on', true);
  update public.profiles set
    full_name = nullif(trim(p_full_name), ''), role = p_role, is_active = p_is_active,
    branch_ids = case when p_role in ('super_admin','manager') then null else p_branch_ids end,
    can_add = (p_role = 'technician' and p_can_add),
    can_change_status = (p_role = 'technician' and p_can_change_status),
    can_manage_users = case when public.is_admin() then (p_role = 'manager' and coalesce(p_can_manage_users, false))
                            else old.can_manage_users and p_role = 'manager' end,
    can_report_faults = coalesce(p_can_report_faults, old.can_report_faults),
    notify_faults = p_notify_faults,
    sections = case when p_role = 'super_admin' then null else p_sections end,
    perms = v_perms, valid_until = case when p_role = 'super_admin' then null else p_valid_until end,
    job_title = nullif(trim(p_job_title), '')
  where id = p_id;
end $$;

create or replace function public.admin_set_password(p_id uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions, auth as $$
declare r user_role;
begin
  select role into r from public.profiles where id = p_id;
  if r is null then raise exception 'User not found'; end if;
  perform public._check_user_admin(r, p_id);
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_id;
end $$;

revoke all on function public.admin_create_user(text, text, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean, text[], text[], date, text) from public, anon;
revoke all on function public.admin_update_user(uuid, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean, boolean, text[], text[], date, text) from public, anon;
revoke all on function public.admin_set_password(uuid, text) from public, anon;
grant execute on function public.admin_create_user(text, text, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean, text[], text[], date, text) to authenticated;
grant execute on function public.admin_update_user(uuid, text, user_role, uuid[], boolean, boolean, boolean, boolean, boolean, boolean, text[], text[], date, text) to authenticated;
grant execute on function public.admin_set_password(uuid, text) to authenticated;
grant execute on function public.can_manage_users() to authenticated;

-- =====================================================================
-- Daily faults & issues (supervisors report, engineers follow up)
-- =====================================================================
create table if not exists public.faults (
  id             uuid primary key default gen_random_uuid(),
  no             bigserial unique,                         -- shown as F-000123
  branch_id      uuid not null references public.branches(id),
  equipment_id   uuid references public.equipment(id),     -- empty = general issue (building, AC, IT …)
  floor_id       uuid references public.floors(id),
  room_id        uuid references public.rooms(id),
  kind           text not null default 'breakdown'
                 check (kind in ('breakdown','malfunction','maintenance','safety','supplies','building','other')),
  priority       text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status         text not null default 'open'
                 check (status in ('open','in_progress','waiting_parts','resolved','closed','cancelled')),
  title          text not null check (length(trim(title)) > 0),
  description    text,
  device_down    boolean not null default false,           -- device stopped working
  image_url      text,
  reported_by    uuid references auth.users(id) default auth.uid(),
  reported_at    timestamptz not null default now(),
  assigned_to    uuid references auth.users(id),
  started_at     timestamptz,
  resolved_at    timestamptz,
  resolution     text,
  updated_at     timestamptz not null default now()
);
alter table public.faults add column if not exists location text;
alter table public.faults add column if not exists section text not null default 'medical';   -- medical / it / general
do $$ begin
  alter table public.faults add constraint faults_section_chk check (section in ('medical','it','general'));
exception when duplicate_object then null; end $$;              -- e.g. clinic 100 / next to the window
alter table public.faults add column if not exists reporter_name text;
alter table public.faults add column if not exists assignee_name text;
alter table public.faults add column if not exists resolved_by uuid references auth.users(id);
alter table public.faults add column if not exists resolver_name text;
alter table public.faults add column if not exists closed_by uuid references auth.users(id);
alter table public.faults add column if not exists closer_name text;
alter table public.faults add column if not exists closed_at timestamptz;
create index if not exists faults_branch_idx on public.faults(branch_id);
create index if not exists faults_status_idx on public.faults(status);
create index if not exists faults_time_idx on public.faults(reported_at desc);
create index if not exists faults_eq_idx on public.faults(equipment_id);

create table if not exists public.fault_updates (
  id          bigserial primary key,
  fault_id    uuid not null references public.faults(id),
  old_status  text,
  new_status  text,
  note        text,
  user_id     uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table public.fault_updates add column if not exists user_name text;
create index if not exists fault_updates_f_idx on public.fault_updates(fault_id);

create or replace function public.user_display_name(u uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(full_name, split_part(email, '@', 1)) from public.profiles where id = u
$$;
create or replace function public.fault_updates_name()
returns trigger language plpgsql security definer set search_path = public as $$
begin new.user_name := public.user_display_name(coalesce(new.user_id, auth.uid())); return new; end $$;
drop trigger if exists fault_updates_bi on public.fault_updates;
create trigger fault_updates_bi before insert on public.fault_updates for each row execute function public.fault_updates_name();
drop trigger if exists fault_updates_bud on public.fault_updates;
create trigger fault_updates_bud before update or delete on public.fault_updates for each row execute function public.block_delete();

-- who may work on faults of a branch: managers/admin everywhere, technicians in their branches
create or replace function public.can_handle_branch(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_see_branch(b) and public.has_perm('fault_work')
$$;
-- the team of a section in a branch (e.g. IT technicians handle IT faults only)
create or replace function public.can_handle(b uuid, sec text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_handle_branch(b) and public.has_section(sec)
$$;

create or replace function public.faults_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.rooms; e public.equipment;
begin
  if tg_op = 'INSERT' then
    new.reported_by := coalesce(auth.uid(), new.reported_by);
    new.reported_at := now(); new.status := 'open'; new.assigned_to := null; new.resolved_at := null; new.started_at := null;
    new.reporter_name := public.user_display_name(new.reported_by); new.assignee_name := null;
    if new.equipment_id is not null then              -- place comes from the device
      select * into e from public.equipment where id = new.equipment_id;
      new.branch_id := e.branch_id; new.floor_id := coalesce(new.floor_id, e.floor_id); new.room_id := coalesce(new.room_id, e.room_id);
      new.section := e.section;
    end if;
    if new.device_down and new.priority in ('low','normal') then new.priority := 'high'; end if;
  else
    if auth.uid() is not null then new.section := old.section; end if;
    if auth.uid() is not null and not public.can_handle(old.branch_id, old.section) then
      -- the reporter may only cancel his own open report or edit its text
      if old.reported_by is distinct from auth.uid() or old.status <> 'open'
         or new.status not in ('open','cancelled') or new.assigned_to is distinct from old.assigned_to
         or new.resolution is distinct from old.resolution or new.branch_id is distinct from old.branch_id then
        raise exception 'Only the engineering team can handle faults';
      end if;
    end if;
    -- technicians: a finished report is locked; only the engineering manager approves (closes) or reopens
    if auth.uid() is not null and not public.manages_section(old.section) then
      if old.status in ('resolved','closed','cancelled') then
        raise exception 'This report is finished and locked. Only the engineering manager can reopen it';
      end if;
      if new.status = 'closed' then
        raise exception 'Only the engineering manager can approve and close a report';
      end if;
    end if;
    new.no := old.no; new.reported_by := old.reported_by; new.reported_at := old.reported_at; new.reporter_name := old.reporter_name;
    if new.assigned_to is distinct from old.assigned_to then new.assignee_name := public.user_display_name(new.assigned_to); end if;
    if new.status = 'in_progress' and old.status = 'open' and new.started_at is null then new.started_at := now(); end if;
    if new.status in ('resolved','closed') and new.resolved_at is null then new.resolved_at := now(); end if;
    if new.status = 'resolved' and old.status <> 'resolved' then new.resolved_by := auth.uid(); new.resolver_name := public.user_display_name(auth.uid()); end if;
    if new.status = 'closed' and old.status <> 'closed' then new.closed_by := auth.uid(); new.closer_name := public.user_display_name(auth.uid()); new.closed_at := now(); end if;
    if new.status in ('open','in_progress','waiting_parts') then new.closed_at := null; end if;
    if new.status in ('open','in_progress','waiting_parts') then new.resolved_at := null; end if;
  end if;
  if new.room_id is not null then
    select * into r from public.rooms where id = new.room_id;
    if r.branch_id <> new.branch_id then raise exception 'The room belongs to another branch'; end if;
    new.floor_id := r.floor_id;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.faults_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.fault_updates(fault_id, old_status, new_status, note, user_id) values (new.id, null, 'open', null, auth.uid());
  elsif new.status is distinct from old.status or new.assigned_to is distinct from old.assigned_to then
    insert into public.fault_updates(fault_id, old_status, new_status, note, user_id)
    values (new.id, old.status, new.status, nullif(current_setting('neh.note', true), ''), auth.uid());
  end if;
  return null;
end $$;

drop trigger if exists faults_bi on public.faults;
create trigger faults_bi before insert or update on public.faults for each row execute function public.faults_before();
drop trigger if exists faults_ai on public.faults;
create trigger faults_ai after insert or update on public.faults for each row execute function public.faults_after();
drop trigger if exists faults_bd on public.faults;
create trigger faults_bd before delete on public.faults for each row execute function public.block_delete();

-- status change with a note, in one step
create or replace function public.update_fault(p_id uuid, p_status text, p_note text default null,
                                               p_assigned_to uuid default null, p_resolution text default null, p_assign boolean default false)
returns void language plpgsql security invoker set search_path = public as $$
begin
  perform set_config('neh.note', coalesce(p_note, ''), true);
  update public.faults set
    status = coalesce(p_status, status),
    assigned_to = case when p_assign then p_assigned_to else assigned_to end,
    resolution = coalesce(nullif(trim(p_resolution), ''), resolution)
  where id = p_id;
  if not found then raise exception 'Fault not found or no permission'; end if;
  if (p_status is null or p_status = (select status from public.faults where id = p_id)) and nullif(trim(p_note), '') is not null
     and not exists (select 1 from public.fault_updates where fault_id = p_id and note = p_note and created_at > now() - interval '2 seconds') then
    insert into public.fault_updates(fault_id, note) values (p_id, p_note);  -- comment only
  end if;
end $$;
grant execute on function public.update_fault(uuid, text, text, uuid, text, boolean) to authenticated;

-- names of the engineering team (for "assign to") without exposing the users table
drop function if exists public.fault_team(uuid);
create or replace function public.fault_team(p_branch uuid, p_section text default 'medical')
returns table(id uuid, full_name text) language sql stable security definer set search_path = public as $$
  select p.id, coalesce(p.full_name, split_part(p.email, '@', 1)) from public.profiles p
  where p.is_active and public.my_role() is not null
    and (p.role = 'super_admin' or ((p.sections is null or p_section = any(p.sections))
         and (p.role = 'manager' or (p.role = 'technician' and (p.branch_ids is null or p_branch = any(p.branch_ids))))))
  order by 2
$$;
grant execute on function public.fault_team(uuid, text) to authenticated;


-- one-time: older reports with no device were general issues → General maintenance
do $$ begin
  if not exists (select 1 from public.app_settings where key = 'mig_fault_sections') then
    update public.faults set section = 'general' where equipment_id is null and section = 'medical';
    insert into public.app_settings(key, value) values ('mig_fault_sections', 'true'::jsonb);
  end if;
end $$;

drop view if exists public.v_faults;
create view public.v_faults with (security_invoker = true) as
select f.*, 'F-' || lpad(f.no::text, 6, '0') as ref,
       b.code as branch_code, b.name_ar as branch_name_ar, b.name_en as branch_name_en,
       e.ecn, e.name as equipment_name, e.serial_number, e.status as equipment_status,
       fl.code as floor_code, fl.name_ar as floor_name_ar, fl.name_en as floor_name_en,
       r.name as room_name,
       extract(epoch from (coalesce(f.resolved_at, now()) - f.reported_at)) / 3600.0 as hours_open,
       extract(epoch from (f.started_at - f.reported_at)) / 3600.0 as response_hours,      -- reported → technician took it
       extract(epoch from (f.resolved_at - coalesce(f.started_at, f.reported_at))) / 3600.0 as repair_hours, -- took it → fixed
       to_char(f.reported_at at time zone 'Africa/Cairo', 'YYYY-MM') as month
from public.faults f
join public.branches b on b.id = f.branch_id
left join public.equipment e on e.id = f.equipment_id
left join public.floors fl on fl.id = f.floor_id
left join public.rooms r on r.id = f.room_id;

alter table public.faults        enable row level security;
alter table public.fault_updates enable row level security;
drop policy if exists faults_read on public.faults;
drop policy if exists faults_ins on public.faults;
drop policy if exists faults_upd on public.faults;
drop policy if exists fault_updates_read on public.fault_updates;
drop policy if exists fault_updates_ins on public.fault_updates;
-- anyone active sees and reports faults in branches he can see; the team (and the reporter, limited by trigger) update
create policy faults_read on public.faults for select to authenticated using (public.can_see_branch(branch_id));
create or replace function public.can_report_faults()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('fault_report')
$$;
create policy faults_ins  on public.faults for insert to authenticated with check (public.can_see_branch(branch_id) and public.can_report_faults());
create policy faults_upd  on public.faults for update to authenticated
  using (public.can_handle(branch_id, section) or reported_by = auth.uid())
  with check (public.can_see_branch(branch_id));
create policy fault_updates_read on public.fault_updates for select to authenticated
  using (exists (select 1 from public.faults f where f.id = fault_id));
create policy fault_updates_ins on public.fault_updates for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.faults f where f.id = fault_id));
grant select, insert, update on public.faults to authenticated;
grant select, insert on public.fault_updates to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.v_faults to authenticated;

-- live alerts in the app when a new fault arrives (Supabase Realtime)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'faults') then
    execute 'alter publication supabase_realtime add table public.faults';
  end if;
end $$;

-- =====================================================================
-- Activity log: every sign-in, sign-out, page opened and action, per user
-- (data changes are also kept in audit_log with old/new values)
-- =====================================================================
create table if not exists public.activity_log (
  id          bigserial primary key,
  user_id     uuid,
  user_name   text,
  action      text not null,
  page        text,
  details     jsonb not null default '{}'::jsonb,
  device      text,
  ip          text,
  created_at  timestamptz not null default now()
);
alter table public.activity_log add column if not exists details_text text generated always as (details::text) stored;
create index if not exists activity_time_idx on public.activity_log(created_at desc);
create index if not exists activity_user_idx on public.activity_log(user_id, created_at desc);
create index if not exists activity_action_idx on public.activity_log(action);

drop trigger if exists activity_bud on public.activity_log;
create trigger activity_bud before update or delete on public.activity_log for each row execute function public.block_delete();

create or replace function public._req_header(h text)
returns text language sql stable as $$
  select nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> h, '')
$$;

create or replace function public.log_activity(p_action text, p_details jsonb default '{}'::jsonb, p_page text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.activity_log(user_id, user_name, action, page, details, device, ip)
  values (auth.uid(), public.user_display_name(auth.uid()), left(p_action, 60), left(p_page, 200),
          coalesce(p_details, '{}'::jsonb),
          left(public._req_header('user-agent'), 300),
          split_part(coalesce(public._req_header('x-forwarded-for'), public._req_header('x-real-ip'), ''), ',', 1));
end $$;

-- failed sign-in (no account session yet): only the typed username is kept
create or replace function public.log_login_failed(p_username text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.activity_log(user_id, user_name, action, details, device, ip)
  values (null, left(coalesce(p_username, ''), 80), 'login_failed', '{}'::jsonb,
          left(public._req_header('user-agent'), 300),
          split_part(coalesce(public._req_header('x-forwarded-for'), public._req_header('x-real-ip'), ''), ',', 1));
end $$;

alter table public.activity_log enable row level security;
drop policy if exists activity_read on public.activity_log;
create policy activity_read on public.activity_log for select to authenticated using (public.has_perm('audit'));
revoke insert, update, delete on public.activity_log from authenticated, anon;
grant select on public.activity_log to authenticated;
grant execute on function public.log_activity(text, jsonb, text) to authenticated;
grant execute on function public.log_login_failed(text) to anon, authenticated;

-- =====================================================================
-- Storage bucket for equipment photos (Supabase only)
-- =====================================================================
do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('equipment-images', 'equipment-images', true)
      on conflict (id) do nothing;
    execute 'drop policy if exists "neh images read" on storage.objects';
    execute 'drop policy if exists "neh images write" on storage.objects';
    execute $p$create policy "neh images read" on storage.objects for select
              using (bucket_id = 'equipment-images')$p$;
    execute $p$create policy "neh images write" on storage.objects for insert to authenticated
              with check (bucket_id = 'equipment-images' and public.my_role() in ('super_admin','manager','technician'))$p$;
  end if;
end $$;

-- =====================================================================
-- Starting data
-- =====================================================================
insert into public.branches(code, name_ar, name_en) values
  ('TH','فرع الثورة','Al Thawra'),
  ('HJ','فرع الحجاز','Al Hegaz'),
  ('HR','فرع الغردقة','Hurghada')
on conflict (code) do nothing;

insert into public.categories(name_en, name_ar) values
  ('Diagnostic Equipment','أجهزة تشخيص'),
  ('Surgical Equipment','أجهزة جراحية'),
  ('Ophthalmology Equipment','أجهزة رمد'),
  ('Laboratory Equipment','أجهزة معمل'),
  ('Anesthesia Equipment','أجهزة تخدير'),
  ('Sterilization Equipment','أجهزة تعقيم'),
  ('Medical Gas Equipment','أجهزة غازات طبية'),
  ('General Medical Equipment','أجهزة طبية عامة')
on conflict (name_en) do nothing;

insert into public.categories(name_en, name_ar) values
  ('Computers','أجهزة كمبيوتر'), ('Laptops','لابتوب'), ('Printers & Scanners','طابعات وماسحات'),
  ('Network (switch / router / Wi-Fi)','شبكة (سويتش / راوتر / واي فاي)'), ('Servers & Storage','سيرفرات وتخزين'),
  ('CCTV Cameras','كاميرات مراقبة'), ('Phones & Telephony','تليفونات وسنترال'), ('Screens & TVs','شاشات وتليفزيونات'),
  ('UPS','UPS / باور'), ('Queue & Display Systems','أنظمة الطوابير والشاشات'), ('Other IT','أجهزة IT أخرى')
on conflict (name_en) do nothing;
update public.categories set section = 'it' where name_en in ('Computers','Laptops','Printers & Scanners','Network (switch / router / Wi-Fi)',
  'Servers & Storage','CCTV Cameras','Phones & Telephony','Screens & TVs','UPS','Queue & Display Systems','Other IT') and section <> 'it';

insert into public.departments(branch_id, name_en, name_ar)
select b.id, d.en, d.ar from public.branches b
cross join (values
  ('LASIK','الليزك'),('Retina','الشبكية'),('Cataract','المياه البيضاء'),('Glaucoma','الجلوكوما'),
  ('Outpatient Clinics','العيادات الخارجية'),('Operating Rooms','غرف العمليات'),('Emergency','الطوارئ'),
  ('Laboratory','المعمل'),('Sterilization','التعقيم'),('Biomedical Engineering','الهندسة الطبية')
) as d(en, ar)
on conflict (branch_id, name_en) do nothing;

insert into public.room_types(name_en, name_ar) values
  ('Clinic','عيادة'), ('Examination Room','غرفة فحص'), ('Operating Room','غرفة عمليات'),
  ('Investigation Room','غرفة أشعة وفحوصات'), ('Laser Room','غرفة ليزر'), ('Laboratory','معمل'),
  ('Sterilization','تعقيم'), ('Recovery','إفاقة'), ('Ward / Inpatient','إقامة'), ('Reception','استقبال'),
  ('Store','مخزن'), ('Office','مكتب'), ('Workshop','ورشة'), ('Other','أخرى')
on conflict (name_en) do nothing;

insert into public.floors(branch_id, code, name_ar, name_en, sort_order)
select b.id, f.code, f.ar, f.en, f.ord from public.branches b
cross join (values ('UG','الدور UG','UG Floor',0), ('G','الدور الأرضي G','Ground Floor',1),
                   ('1','الدور الأول','First Floor',2), ('2','الدور الثاني','Second Floor',3)) as f(code, ar, en, ord)
where not exists (select 1 from public.floors x where x.branch_id = b.id)
on conflict (branch_id, code) do nothing;

-- =====================================================================
-- First administrator account (created only if the system has no users yet)
-- Username: admin      Password: 123456     ← change it after the first login
-- =====================================================================
do $$
declare v_id uuid := gen_random_uuid();
begin
  perform set_config('search_path', 'public, extensions, auth', true);
  if not exists (select 1 from public.profiles) and not exists (select 1 from auth.users where lower(email) = 'admin@weh.local') then
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'admin@weh.local',
            crypt('123456', gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Administrator"}'::jsonb,
            now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text,
            jsonb_build_object('sub', v_id::text, 'email', 'admin@weh.local', 'email_verified', true),
            'email', now(), now(), now());
  end if;
end $$;

-- =====================================================================
-- Mobile push notifications (phone rings even when the app is closed)
--   faults change → trigger → pg_net → Edge Function "push" → Web Push to each phone
--   The Edge Function makes its own keys the first time it runs: nothing to paste.
-- =====================================================================
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net not available here: push notifications stay off'; end $$;

create table if not exists public.push_subscriptions (
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  device      text,
  created_at  timestamptz not null default now(),
  last_ok     timestamptz
);
create index if not exists push_sub_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own_read on public.push_subscriptions;
create policy push_own_read on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.push_subscriptions from anon, authenticated;

-- keys + the address of the Edge Function; readable only by the server (no policies = no access from the app)
create table if not exists public.push_config (
  id            int primary key default 1 check (id = 1),
  vapid_public  text,
  vapid_private text,
  vapid_subject text not null default 'mailto:admin@weh.local',
  function_url  text,
  secret        text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_at    timestamptz not null default now()
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config(id) values (1) on conflict (id) do nothing;
-- the Edge Function signs in as service_role; newer Supabase projects do not grant it new tables by themselves
do $$ begin
  grant select, update on public.push_config to service_role;
  grant select, update, delete on public.push_subscriptions to service_role;
exception when undefined_object then null; end $$;

create or replace function public.push_public_key()
returns text language sql stable security definer set search_path = public as $$
  select vapid_public from public.push_config where id = 1 and public.my_role() is not null
$$;
grant execute on function public.push_public_key() to authenticated;

-- this phone (endpoint) now belongs to the signed-in user
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.my_role() is null then raise exception 'Not signed in'; end if;
  insert into public.push_subscriptions(user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 300))
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
    device = excluded.device, created_at = now();
end $$;
create or replace function public.push_unsubscribe(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint
$$;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;
grant execute on function public.push_unsubscribe(text) to authenticated, anon;

-- number on the app icon for one user: reports still waiting to be taken, in what that user follows
create or replace function public.push_badge(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.faults f, public.profiles p
  where p.id = p_user and f.status = 'open'
    and (p.role = 'super_admin' or f.section = 'general' or p.sections is null or f.section = any(p.sections))
    and (p.role in ('super_admin','manager') or p.branch_ids is null or f.branch_id = any(p.branch_ids))
$$;

-- who gets a notification for an event, and what it says (Arabic)
create or replace function public.push_targets(p_fault uuid, p_event text, p_by uuid default null)
returns table(user_id uuid, title text, body text, url text, tag text, badge int)
language plpgsql stable security definer set search_path = public as $$
declare f record; what text; head text; who uuid[] := '{}'; rel jsonb;
begin
  -- a new version of the app was published: tell everybody who has notifications on
  if p_event = 'app_update' then
    select value into rel from public.app_settings where key = 'release';
    return query select p.id, 'اتنزّل تحديث جديد للبرنامج'::text,
        coalesce(nullif(rel->>'title', ''), 'افتح البرنامج علشان تشوف الجديد')::text, '#/?whatsnew=1'::text, 'app-update'::text, public.push_badge(p.id)
      from public.profiles p where p.is_active and exists (select 1 from public.push_subscriptions s where s.user_id = p.id);
    return;
  end if;
  select x.*, b.name_ar as branch_ar, e.ecn, e.name as eq_name, fl.name_ar as floor_ar, r.name as room
    into f from public.faults x join public.branches b on b.id = x.branch_id
    left join public.equipment e on e.id = x.equipment_id left join public.floors fl on fl.id = x.floor_id
    left join public.rooms r on r.id = x.room_id where x.id = p_fault;
  if not found then return; end if;
  what := coalesce(nullif(concat_ws(' · ', f.ecn, f.eq_name), ''), nullif(concat_ws(' · ', f.floor_ar, f.room, f.location), ''), f.branch_ar);
  if p_event = 'new' then
    head := case when f.priority = 'urgent' then 'عطل عاجل' else 'عطل جديد' end || ' · ' || f.branch_ar;
    select array_agg(p.id) into who from public.profiles p
    where p.is_active and coalesce(p.notify_faults, p.role in ('super_admin','manager','technician'))
      and (p.role = 'super_admin' or f.section = 'general' or p.sections is null or f.section = any(p.sections))
      and (p.role in ('super_admin','manager') or p.branch_ids is null or f.branch_id = any(p.branch_ids));
  elsif p_event = 'taken' then
    head := 'تم استلام بلاغك' || coalesce(' · ' || f.assignee_name, '');
    who := array[f.reported_by];
  elsif p_event = 'assigned' then
    head := 'بلاغ متحوّل لك';
    who := array[f.assigned_to];
  elsif p_event = 'resolved' then
    head := 'تم الإصلاح · بانتظار الاعتماد';
    select array_agg(p.id) into who from public.profiles p
    where p.is_active and p.role in ('super_admin','manager') and coalesce(p.notify_faults, true)
      and (p.role = 'super_admin' or f.section = 'general' or p.sections is null or f.section = any(p.sections));
    who := who || f.reported_by;
  elsif p_event = 'closed' then
    head := 'اتقفل البلاغ بعد الاعتماد';
    who := array[f.reported_by, f.resolved_by, f.assigned_to];
  elsif p_event = 'reopened' then
    head := 'البلاغ اتفتح تاني';
    who := array[f.assigned_to, f.resolved_by];
  else return;
  end if;
  return query
    select distinct p.id, head, f.title || ' — ' || what || ' (F-' || lpad(f.no::text, 6, '0') || ')',
           '#/f/' || f.no, 'fault-' || f.no, public.push_badge(p.id)
    from public.profiles p
    where p.id = any(who) and p.is_active and p.id is distinct from p_by
      and exists (select 1 from public.push_subscriptions s where s.user_id = p.id);
end $$;
revoke execute on function public.push_targets(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.push_badge(uuid) from public, anon, authenticated;
do $$ begin
  grant execute on function public.push_targets(uuid, text, uuid) to service_role;
  grant execute on function public.push_badge(uuid) to service_role;
exception when undefined_object then null; end $$;

-- faults → call the Edge Function (never blocks or fails the report itself)
create or replace function public.faults_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare ev text; c record;
begin
  if tg_op = 'INSERT' then ev := 'new';
  elsif new.status is distinct from old.status then
    ev := case
      when new.status = 'resolved' then 'resolved'
      when new.status = 'closed' then 'closed'
      when new.status = 'in_progress' and old.status in ('resolved','closed') then 'reopened'
      when new.status = 'in_progress' and old.status = 'open' then 'taken'
      else null end;
  elsif new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null then ev := 'assigned';
  end if;
  if ev is null then return null; end if;
  select function_url, secret into c from public.push_config where id = 1;
  if c.function_url is null or to_regproc('net.http_post') is null then return null; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using c.function_url, jsonb_build_object('fault_id', new.id, 'event', ev, 'by', auth.uid()),
            jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', c.secret);
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists faults_push on public.faults;
create trigger faults_push after insert or update on public.faults
  for each row execute function public.faults_push();


-- =====================================================================
-- Preventive maintenance (PM)
--   pm_plans : one plan per device — which months of the year (annual / semi-annual / every 4 months / custom)
--   pm_tasks : one row per device per due month; kept for ever (history), never deleted once done
--   state    : pending · completed · overdue (pending after its due date) · skipped
-- =====================================================================
create or replace function public.today_local() returns date language sql stable as $$ select (now() at time zone 'Africa/Cairo')::date $$;
create or replace function public.month_start(d date) returns date language sql immutable as $$ select date_trunc('month', d)::date $$;

create table if not exists public.pm_plans (
  id            uuid primary key default gen_random_uuid(),
  equipment_id  uuid not null unique references public.equipment(id),
  frequency     text not null check (frequency in ('annual','semi','every4','quarterly','custom')),
  months        int[] not null check (cardinality(months) between 1 and 12 and months <@ array[1,2,3,4,5,6,7,8,9,10,11,12]),
  due_day       int check (due_day between 1 and 28),
  provider      text,                    -- who does it: in-house team or the agent company
  notes         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid()
);
create table if not exists public.pm_tasks (
  id            uuid primary key default gen_random_uuid(),
  equipment_id  uuid not null references public.equipment(id),
  due_month     date not null check (extract(day from due_month) = 1),
  due_date      date,
  status        text not null default 'pending' check (status in ('pending','completed','skipped')),
  done_at       date,
  done_by       uuid references auth.users(id),
  done_by_name  text,
  performed_by  text,                    -- technician / company engineer who did it
  notes         text,
  report_path   text,                    -- attached PM report (storage: pm-reports)
  report_name   text,
  unplanned     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (equipment_id, due_month)
);
create index if not exists pm_tasks_month_idx on public.pm_tasks(due_month);

-- may this user plan / do PM on this device (same rule as handling its faults)
create or replace function public.pm_can(eq uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.can_see_branch(e.branch_id) and public.has_section(e.section)
                          and (public.has_perm('pm_record') or public.has_perm('pm_plan'))
                   from public.equipment e where e.id = eq), false)
$$;

-- keep the next 12 months of tasks in line with the plan (only future pending tasks are touched)
create or replace function public.pm_sync(eq uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl record; m0 date := public.month_start(public.today_local()); arch boolean;
begin
  select * into pl from public.pm_plans where equipment_id = eq;
  select is_archived into arch from public.equipment where id = eq;
  delete from public.pm_tasks t where t.equipment_id = eq and t.status = 'pending' and not t.unplanned and t.due_month >= m0
    and (pl.id is null or not pl.is_active or arch or not (extract(month from t.due_month)::int = any(pl.months)));
  if pl.id is null or not pl.is_active or arch then return; end if;
  insert into public.pm_tasks(equipment_id, due_month, due_date)
  select eq, d::date, case when pl.due_day is null then null else d::date + (pl.due_day - 1) end
  from generate_series(m0, m0 + interval '11 months', interval '1 month') d
  where extract(month from d)::int = any(pl.months)
  on conflict (equipment_id, due_month) do nothing;
  update public.pm_tasks set due_date = case when pl.due_day is null then null else due_month + (pl.due_day - 1) end
  where equipment_id = eq and status = 'pending' and due_month >= m0;
end $$;

create or replace function public.pm_plans_before()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.pm_can(new.equipment_id) then raise exception 'No permission to plan PM for this device'; end if;
  new.months := (select array_agg(distinct m order by m) from unnest(new.months) m);
  new.updated_at := now(); new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
create or replace function public.pm_plans_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.pm_sync(new.equipment_id); return null; end $$;
drop trigger if exists pm_plans_before on public.pm_plans;
create trigger pm_plans_before before insert or update on public.pm_plans for each row execute function public.pm_plans_before();
drop trigger if exists pm_plans_after on public.pm_plans;
create trigger pm_plans_after after insert or update on public.pm_plans for each row execute function public.pm_plans_after();

-- archiving a device drops its future pending PM
create or replace function public.equipment_pm_archive()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_archived is distinct from old.is_archived and exists (select 1 from public.pm_plans where equipment_id = new.id) then
    perform public.pm_sync(new.id);
  end if;
  return null;
end $$;
drop trigger if exists equipment_pm_archive on public.equipment;
create trigger equipment_pm_archive after update of is_archived on public.equipment for each row execute function public.equipment_pm_archive();

-- top up every plan to 12 months ahead (runs daily by cron and whenever the PM page opens)
create or replace function public.pm_roll()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; m text := to_char(public.today_local(), 'YYYY-MM');
begin
  if (select value #>> '{}' from public.app_settings where key = 'pm_rolled') = m then return 0; end if;   -- once a month is enough
  for r in select equipment_id from public.pm_plans where is_active loop perform public.pm_sync(r.equipment_id); n := n + 1; end loop;
  insert into public.app_settings(key, value) values ('pm_rolled', to_jsonb(m)) on conflict (key) do update set value = excluded.value;
  return n;
end $$;
grant execute on function public.pm_roll() to authenticated;

-- one plan for many devices at once (e.g. all phaco machines in a branch)
create or replace function public.pm_set_plan(p_equipment uuid[], p_frequency text, p_months int[], p_due_day int default null,
                                              p_provider text default null, p_notes text default null, p_active boolean default true,
                                              p_overwrite boolean default true)
returns int language plpgsql security invoker set search_path = public as $$
declare n int := 0; eq uuid;
begin
  if not public.has_perm('pm_plan') then raise exception 'You are not allowed to plan preventive maintenance'; end if;
  foreach eq in array p_equipment loop
    if not public.pm_can(eq) then continue; end if;
    if not p_overwrite and exists (select 1 from public.pm_plans where equipment_id = eq) then continue; end if;
    insert into public.pm_plans(equipment_id, frequency, months, due_day, provider, notes, is_active)
    values (eq, p_frequency, p_months, p_due_day, nullif(trim(p_provider), ''), nullif(trim(p_notes), ''), p_active)
    on conflict (equipment_id) do update set frequency = excluded.frequency, months = excluded.months, due_day = excluded.due_day,
      provider = excluded.provider, notes = excluded.notes, is_active = excluded.is_active;
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.pm_set_plan(uuid[], text, int[], int, text, text, boolean, boolean) to authenticated;

-- record a PM: a planned task (p_task) or an extra visit on a device (p_equipment)
create or replace function public.pm_complete(p_task uuid default null, p_equipment uuid default null, p_done_at date default null,
                                              p_performed_by text default null, p_notes text default null,
                                              p_report_path text default null, p_report_name text default null, p_status text default 'completed')
returns uuid language plpgsql security definer set search_path = public as $$
declare t_id uuid; t_status text; eq uuid; d date := coalesce(p_done_at, public.today_local()); who text; tid uuid;
begin
  if p_status not in ('completed','skipped','pending') then raise exception 'Bad status'; end if;
  if d > public.today_local() then raise exception 'The PM date cannot be in the future'; end if;
  if p_task is not null then
    select id, status, equipment_id into t_id, t_status, eq from public.pm_tasks where id = p_task for update;
    if t_id is null then raise exception 'PM task not found'; end if;
  else
    eq := p_equipment;
  end if;
  if eq is null then raise exception 'Choose the device'; end if;
  if auth.uid() is not null and not (public.pm_can(eq) and public.has_perm('pm_record')) then raise exception 'No permission for PM on this device'; end if;
  -- a recorded PM is locked; only the section manager can change or reopen it
  if t_id is not null and t_status <> 'pending' and auth.uid() is not null
     and not public.manages_section((select section from public.equipment where id = eq)) then
    raise exception 'This PM is already recorded. Only the manager can change it';
  end if;
  who := (select coalesce(full_name, split_part(email, '@', 1)) from public.profiles where id = auth.uid());
  if p_status = 'completed' and (p_performed_by is null or trim(p_performed_by) = '') then p_performed_by := who; end if;
  if t_id is null then
    insert into public.pm_tasks(equipment_id, due_month, status, done_at, done_by, done_by_name, performed_by, notes, report_path, report_name, unplanned)
    values (eq, public.month_start(d), p_status, case when p_status = 'pending' then null else d end, auth.uid(), who,
            nullif(trim(p_performed_by), ''), nullif(trim(p_notes), ''), p_report_path, p_report_name, true)
    on conflict (equipment_id, due_month) do update set status = excluded.status, done_at = excluded.done_at, done_by = excluded.done_by,
      done_by_name = excluded.done_by_name, performed_by = excluded.performed_by, notes = coalesce(excluded.notes, public.pm_tasks.notes),
      report_path = coalesce(excluded.report_path, public.pm_tasks.report_path), report_name = coalesce(excluded.report_name, public.pm_tasks.report_name),
      updated_at = now()
    returning id into tid;
  else
    update public.pm_tasks set status = p_status,
      done_at = case when p_status = 'pending' then null else d end,
      done_by = case when p_status = 'pending' then null else auth.uid() end,
      done_by_name = case when p_status = 'pending' then null else who end,
      performed_by = case when p_status = 'pending' then null else nullif(trim(p_performed_by), '') end,
      notes = coalesce(nullif(trim(p_notes), ''), notes),
      report_path = coalesce(p_report_path, report_path), report_name = coalesce(p_report_name, report_name), updated_at = now()
    where id = t_id returning id into tid;
  end if;
  return tid;
end $$;
grant execute on function public.pm_complete(uuid, uuid, date, text, text, text, text, text) to authenticated;

drop view if exists public.v_pm;
create view public.v_pm with (security_invoker = true) as
select t.*, coalesce(t.due_date, (t.due_month + interval '1 month - 1 day')::date) as due_by,
       case when t.status = 'pending' and coalesce(t.due_date, (t.due_month + interval '1 month - 1 day')::date) < public.today_local()
            then 'overdue' else t.status end as state,
       to_char(t.due_month, 'YYYY-MM') as month,
       e.ecn, e.name as equipment_name, e.model, e.serial_number, e.manufacturer, e.section, e.is_archived, e.status as equipment_status,
       e.branch_id, b.code as branch_code, b.name_ar as branch_name_ar, b.name_en as branch_name_en,
       e.department_id, d.name_ar as department_name_ar, d.name_en as department_name_en,
       e.category_id, fl.code as floor_code, r.name as room_name,
       p.frequency, p.months as plan_months, p.provider
from public.pm_tasks t
join public.equipment e on e.id = t.equipment_id
join public.branches b on b.id = e.branch_id
left join public.departments d on d.id = e.department_id
left join public.floors fl on fl.id = e.floor_id
left join public.rooms r on r.id = e.room_id
left join public.pm_plans p on p.equipment_id = t.equipment_id;

alter table public.pm_plans enable row level security;
alter table public.pm_tasks enable row level security;
drop policy if exists pm_plans_read on public.pm_plans;
create policy pm_plans_read on public.pm_plans for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id));
drop policy if exists pm_plans_ins on public.pm_plans;
create policy pm_plans_ins on public.pm_plans for insert to authenticated with check (public.pm_can(equipment_id) and public.has_perm('pm_plan'));
drop policy if exists pm_plans_upd on public.pm_plans;
create policy pm_plans_upd on public.pm_plans for update to authenticated using (public.pm_can(equipment_id) and public.has_perm('pm_plan')) with check (public.pm_can(equipment_id) and public.has_perm('pm_plan'));
drop policy if exists pm_tasks_read on public.pm_tasks;
create policy pm_tasks_read on public.pm_tasks for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id));
grant select, insert, update on public.pm_plans to authenticated;
grant select on public.pm_tasks to authenticated;
revoke delete on public.pm_plans, public.pm_tasks from authenticated, anon;
revoke insert, update on public.pm_tasks from authenticated, anon;   -- through pm_complete only
grant select on public.v_pm to authenticated;

do $$ declare t text; begin
  foreach t in array array['pm_plans','pm_tasks'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
  end loop;
end $$;

-- PM reports (PDF / photo), readable by signed-in users only
do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('pm-reports', 'pm-reports', false) on conflict (id) do nothing;
    execute 'drop policy if exists "weh pm read" on storage.objects';
    execute 'drop policy if exists "weh pm write" on storage.objects';
    execute $p$create policy "weh pm read" on storage.objects for select to authenticated using (bucket_id = 'pm-reports' and public.my_role() is not null)$p$;
    execute $p$create policy "weh pm write" on storage.objects for insert to authenticated
              with check (bucket_id = 'pm-reports' and public.my_role() in ('super_admin','manager','technician'))$p$;
  end if;
end $$;

-- ---------- PM reminders on the phone ----------
-- who to remind and what to say: 'month' (1st of the month), 'today' (due today), 'overdue' (weekly)
create or replace function public.push_pm_targets(p_kind text)
returns table(user_id uuid, title text, body text, url text, tag text, badge int)
language plpgsql stable security definer set search_path = public as $$
declare td date := public.today_local(); m0 date := public.month_start(public.today_local()); lm text; n int;
begin
  if p_kind = 'report' then   -- 1st of the month: last month's breakdown report is ready
    lm := to_char(m0 - 1, 'YYYY-MM');
    select count(*) into n from public.faults where reported_at >= (m0 - interval '1 month') at time zone 'Africa/Cairo' and reported_at < m0::timestamp at time zone 'Africa/Cairo';
    return query select p.id, 'تقرير الأعطال الشهري جاهز'::text, ('تقرير شهر ' || lm || ': ' || n || ' عطل · اضغط للعرض')::text,
      ('#/reports?r=monthly&m=' || lm)::text, 'report-month'::text, public.push_badge(p.id)
    from public.profiles p where p.is_active and (p.role in ('super_admin','manager') or (p.role = 'viewer' and p.notify_faults is true))
      and exists (select 1 from public.push_subscriptions s where s.user_id = p.id);
    return;
  end if;
  return query
  with tasks as (
    select t.id, e.branch_id, e.section,
           case when t.status = 'pending' and coalesce(t.due_date, (t.due_month + interval '1 month - 1 day')::date) < td then 'overdue' else t.status end as state,
           t.due_month, t.due_date
    from public.pm_tasks t join public.equipment e on e.id = t.equipment_id
    where not e.is_archived and t.status = 'pending'),
  pick as (
    select * from tasks where (p_kind = 'month' and due_month = m0)
                           or (p_kind = 'today' and due_date = td)
                           or (p_kind = 'overdue' and state = 'overdue')),
  per as (
    select p.id, count(k.id)::int as n from public.profiles p
    join pick k on (p.role = 'super_admin' or p.sections is null or k.section = any(p.sections))
               and (p.role in ('super_admin','manager') or p.branch_ids is null or k.branch_id = any(p.branch_ids))
    where p.is_active and p.role in ('super_admin','manager','technician') and coalesce(p.notify_faults, true)
      and exists (select 1 from public.push_subscriptions s where s.user_id = p.id)
    group by p.id)
  select per.id,
         case p_kind when 'month' then 'صيانة وقائية الشهر ده' when 'today' then 'صيانة وقائية النهاردة' else 'صيانة وقائية متأخرة' end,
         case p_kind when 'month' then per.n || ' جهاز عليهم صيانة وقائية (PM) الشهر ده'
                     when 'today' then per.n || ' جهاز ميعاد صيانتهم الوقائية النهاردة'
                     else per.n || ' صيانة وقائية متأخرة لسه ماتعملتش' end,
         '#/pm' || case p_kind when 'overdue' then '?tab=overdue' else '' end, 'pm-' || p_kind, public.push_badge(per.id)
  from per where per.n > 0;
end $$;
revoke execute on function public.push_pm_targets(text) from public, anon, authenticated;
do $$ begin grant execute on function public.push_pm_targets(text) to service_role; exception when undefined_object then null; end $$;

create or replace function public.push_call(p_body jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select function_url, secret into c from public.push_config where id = 1;
  if c.function_url is null or to_regproc('net.http_post') is null then return; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using c.function_url, p_body, jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', c.secret);
  exception when others then null;
  end;
end $$;
revoke execute on function public.push_call(jsonb) from public, anon, authenticated;

-- every morning: top up the plans, then remind
create or replace function public.pm_daily()
returns void language plpgsql security definer set search_path = public as $$
declare td date := public.today_local();
begin
  perform public.pm_roll();
  if extract(day from td) = 1 then
    perform public.push_call(jsonb_build_object('event', 'pm_month'));
    perform public.push_call(jsonb_build_object('event', 'pm_report'));
  end if;
  if exists (select 1 from public.pm_tasks where status = 'pending' and due_date = td) then perform public.push_call(jsonb_build_object('event', 'pm_today')); end if;
  if extract(isodow from td) = 7 then perform public.push_call(jsonb_build_object('event', 'pm_overdue')); end if;   -- Sundays
end $$;
revoke execute on function public.pm_daily() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('weh-pm-daily', '0 6 * * *', 'select public.pm_daily()');   -- 06:00 UTC = 08:00 Cairo
exception when others then raise notice 'pg_cron not available here: PM reminders need it (Supabase: Integrations → Cron)';
end $$;


-- =====================================================================
-- Look of the app (name, logo, colours, light / dark, background) — set by the system admin only
-- =====================================================================
drop policy if exists app_settings_ins on public.app_settings;
drop policy if exists app_settings_upd on public.app_settings;
create policy app_settings_ins on public.app_settings for insert to authenticated
  with check (public.is_manager_or_admin() and (key <> 'branding' or public.is_admin()));
create policy app_settings_upd on public.app_settings for update to authenticated
  using (public.is_manager_or_admin() and (key <> 'branding' or public.is_admin()))
  with check (public.is_manager_or_admin() and (key <> 'branding' or public.is_admin()));
-- the sign-in screen needs the name and logo before anyone signs in
create or replace function public.public_branding()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.app_settings where key = 'branding'), '{}'::jsonb)
$$;
grant execute on function public.public_branding() to anon, authenticated;


-- =====================================================================
-- App releases: the first phone or PC that opens a new version announces it once,
-- and every user with notifications on gets "a new update was installed".
-- =====================================================================
create or replace function public.announce_release(p_version text, p_title text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare cur jsonb; v_title text;
begin
  if auth.uid() is null or public.my_role() is null then return false; end if;
  if p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z0-9.-]{0,12}$' then raise exception 'Bad version'; end if;
  select value into cur from public.app_settings where key = 'release' for update;
  if cur is not null and (cur->>'version') >= p_version then return false; end if;           -- already announced (or older)
  if cur is not null and (cur->>'at')::timestamptz > now() - interval '10 minutes' then return false; end if;  -- no bursts
  v_title := left(regexp_replace(coalesce(p_title, ''), '[<>]', '', 'g'), 120);
  insert into public.app_settings(key, value) values ('release', jsonb_build_object('version', p_version, 'title', v_title, 'at', now(), 'by', auth.uid()))
    on conflict (key) do update set value = excluded.value;
  perform public.push_call(jsonb_build_object('event', 'app_update', 'fault_id', null, 'by', null));
  return true;
end $$;
revoke all on function public.announce_release(text, text) from public, anon;
grant execute on function public.announce_release(text, text) to authenticated;

-- =====================================================================
-- PM Excel import: plans and recorded visits, many rows at once.
-- Each row is checked and saved on its own (a bad row never blocks the others).
-- Rows come already cleaned by the app; the database checks permissions again.
-- =====================================================================
create or replace function public.pm_import(p_kind text, p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare r jsonb; eq uuid; sec text; res jsonb := '[]'::jsonb; tk record; ms int[]; d date; m date; msg text;
begin
  if p_kind not in ('plans','records') then raise exception 'Bad kind'; end if;
  if p_kind = 'plans' and not public.has_perm('pm_plan') then raise exception 'You are not allowed to plan preventive maintenance'; end if;
  if p_kind = 'records' and not public.has_perm('pm_record') then raise exception 'You are not allowed to record preventive maintenance'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'Too many rows in one call'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      select e.id, e.section into eq, sec from public.equipment e
        where upper(e.ecn) = upper(trim(r->>'ecn')) and not e.is_archived limit 1;
      if eq is null then
        res := res || jsonb_build_object('row', r->'row', 'result', 'error', 'msg', 'ecn_not_found'); continue;
      end if;
      if not public.pm_can(eq) then
        res := res || jsonb_build_object('row', r->'row', 'result', 'error', 'msg', 'no_permission'); continue;
      end if;
      if p_kind = 'plans' then
        select array_agg(x::int order by x::int) into ms from jsonb_array_elements_text(coalesce(r->'months', '[]'::jsonb)) x;
        if exists (select 1 from public.pm_plans p where p.equipment_id = eq and p.frequency = r->>'frequency'
                   and p.months = ms and p.due_day is not distinct from (r->>'due_day')::int
                   and coalesce(p.provider, '') = coalesce(trim(r->>'provider'), '') and coalesce(p.notes, '') = coalesce(trim(r->>'notes'), '')
                   and p.is_active = coalesce((r->>'active')::boolean, true)) then
          res := res || jsonb_build_object('row', r->'row', 'result', 'unchanged'); continue;
        end if;
        perform public.pm_set_plan(array[eq], r->>'frequency', ms, (r->>'due_day')::int, r->>'provider', r->>'notes',
                                   coalesce((r->>'active')::boolean, true), true);
        res := res || jsonb_build_object('row', r->'row', 'result', 'saved');
      else
        d := (r->>'done_at')::date;
        m := case when coalesce(r->>'month', '') <> '' then to_date(r->>'month' || '-01', 'YYYY-MM-DD') else public.month_start(d) end;
        select * into tk from public.pm_tasks where equipment_id = eq and due_month = m;
        if tk.id is not null and tk.status = r->>'status' and tk.done_at is not distinct from d
           and coalesce(tk.performed_by, '') = coalesce(trim(r->>'performed_by'), coalesce(tk.performed_by, ''))
           and coalesce(tk.notes, '') = coalesce(trim(r->>'notes'), coalesce(tk.notes, '')) then
          res := res || jsonb_build_object('row', r->'row', 'result', 'unchanged'); continue;
        end if;
        if tk.id is not null then
          perform public.pm_complete(tk.id, null, d, r->>'performed_by', r->>'notes', null, null, r->>'status');
        else
          perform public.pm_complete(null, eq, d, r->>'performed_by', r->>'notes', null, null, r->>'status');
        end if;
        res := res || jsonb_build_object('row', r->'row', 'result', 'saved');
      end if;
    exception when others then
      get stacked diagnostics msg = message_text;
      res := res || jsonb_build_object('row', r->'row', 'result', 'error', 'msg', msg);
    end;
    eq := null;
  end loop;
  return res;
end $$;
revoke all on function public.pm_import(text, jsonb) from public, anon;
grant execute on function public.pm_import(text, jsonb) to authenticated;

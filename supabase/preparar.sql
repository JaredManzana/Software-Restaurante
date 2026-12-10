-- Base de datos del sistema del restaurante.
-- Se pega completo en Supabase → SQL Editor → Run. Se puede ejecutar varias veces sin perder datos.
-- Antes: Authentication → Users → Add user → gerencia@restaurante.app (con «Auto Confirm User»).

create extension if not exists pgcrypto with schema extensions;

-- Quién es cada persona (la contraseña la guarda Supabase, cifrada)
create table if not exists public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  usuario text not null unique,
  nombre text not null,
  rol text not null check (rol in ('mozo', 'caja', 'gerente')),
  activo boolean not null default true,
  foto text,
  creado timestamptz not null default now()
);

-- Todo lo demás: una fila por pedido, cobro, movimiento, turno de caja, producto, mesa o ajuste
create table if not exists public.registros (
  tipo text not null check (tipo in ('orden', 'pago', 'log', 'turno', 'producto', 'mesa', 'config')),
  id text not null,
  data jsonb not null,
  actualizado timestamptz not null default now(),
  primary key (tipo, id)
);

create sequence if not exists public.numero_pedido start 1;

create or replace function public.mi_rol() returns text
language sql stable security definer set search_path = '' as
$$ select rol from public.perfiles where id = auth.uid() and activo $$;

-- ---------- Permisos: sin cuenta no se ve nada ----------
alter table public.perfiles enable row level security;
alter table public.registros enable row level security;
revoke all on public.perfiles, public.registros from anon;
grant select, update on public.perfiles to authenticated;
grant select, insert, update, delete on public.registros to authenticated;

drop policy if exists perfiles_ver on public.perfiles;
create policy perfiles_ver on public.perfiles for select to authenticated
  using (public.mi_rol() is not null or id = auth.uid());

drop policy if exists perfiles_cambiar on public.perfiles;
create policy perfiles_cambiar on public.perfiles for update to authenticated
  using (public.mi_rol() = 'gerente' and id <> auth.uid())
  with check (public.mi_rol() = 'gerente');

-- El mozo no ve cobros; cada quien ve sus movimientos y el gerente ve todos
drop policy if exists registros_ver on public.registros;
create policy registros_ver on public.registros for select to authenticated using (
  case public.mi_rol()
    when 'gerente' then true
    when 'caja' then tipo <> 'log' or data->>'u' = auth.uid()::text
    when 'mozo' then tipo not in ('pago', 'log') or (tipo = 'log' and data->>'u' = auth.uid()::text)
    else false
  end);

drop policy if exists registros_crear on public.registros;
create policy registros_crear on public.registros for insert to authenticated with check (
  case
    when public.mi_rol() is null then false
    when tipo = 'log' then data->>'u' = auth.uid()::text
    when public.mi_rol() = 'gerente' then true
    when public.mi_rol() = 'caja' then tipo in ('orden', 'pago')
    else tipo = 'orden'
  end);

-- Los movimientos no se pueden modificar ni borrar, ni siquiera por el gerente
drop policy if exists registros_cambiar on public.registros;
create policy registros_cambiar on public.registros for update to authenticated using (
  case public.mi_rol()
    when 'gerente' then tipo <> 'log'
    when 'caja' then tipo in ('orden', 'producto', 'mesa')
    when 'mozo' then tipo in ('orden', 'mesa')
    else false
  end);

drop policy if exists registros_borrar on public.registros;
create policy registros_borrar on public.registros for delete to authenticated
  using (public.mi_rol() = 'gerente' and tipo in ('producto', 'mesa'));

-- ---------- Funciones que usa la página ----------
create or replace function public.siguiente_numero() returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if public.mi_rol() is null then raise exception 'Sin permiso'; end if;
  return nextval('public.numero_pedido');
end $$;

create or replace function public.crear_cuenta(p_usuario text, p_clave text, p_nombre text, p_rol text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_usuario text := lower(trim(p_usuario));
  v_correo text;
begin
  if public.mi_rol() is distinct from 'gerente' then raise exception 'Solo el gerente puede crear cuentas'; end if;
  if v_usuario !~ '^[a-z0-9._-]{2,30}$' then raise exception 'El usuario va sin espacios ni tildes'; end if;
  if length(p_clave) < 6 then raise exception 'La contraseña necesita al menos 6 caracteres'; end if;
  if exists (select 1 from public.perfiles where usuario = v_usuario) then raise exception 'Ese usuario ya existe'; end if;
  v_correo := v_usuario || '@restaurante.app';
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_correo,
    extensions.crypt(p_clave, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_correo, 'email_verified', true), 'email', now(), now(), now());
  insert into public.perfiles (id, usuario, nombre, rol) values (v_id, v_usuario, trim(p_nombre), p_rol);
  return v_id;
end $$;

create or replace function public.cambiar_clave(p_id uuid, p_clave text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.mi_rol() is distinct from 'gerente' then raise exception 'Solo el gerente puede cambiar claves'; end if;
  if length(p_clave) < 6 then raise exception 'La contraseña necesita al menos 6 caracteres'; end if;
  if not exists (select 1 from public.perfiles where id = p_id) then raise exception 'Esa cuenta no existe'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf')), updated_at = now() where id = p_id;
end $$;

create or replace function public.mi_foto(p_foto text) returns void
language sql security definer set search_path = '' as
$$ update public.perfiles set foto = p_foto where id = auth.uid() and activo $$;

revoke execute on function public.siguiente_numero(), public.crear_cuenta(text, text, text, text),
  public.cambiar_clave(uuid, text), public.mi_foto(text) from public, anon;
grant execute on function public.siguiente_numero(), public.crear_cuenta(text, text, text, text),
  public.cambiar_clave(uuid, text), public.mi_foto(text) to authenticated;

-- ---------- Avisos al instante entre celulares y caja ----------
do $$ begin
  alter publication supabase_realtime add table public.registros;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.perfiles;
exception when duplicate_object then null; end $$;

-- ---------- La primera cuenta: gerencia ----------
insert into public.perfiles (id, usuario, nombre, rol)
select id, 'gerencia', 'Gerencia', 'gerente' from auth.users where email = 'gerencia@restaurante.app'
on conflict (id) do update set rol = 'gerente', activo = true;

select case
  when exists (select 1 from public.perfiles where usuario = 'gerencia')
    then 'LISTO: ya puedes entrar a la página con el usuario gerencia'
  else 'FALTA: crea el usuario gerencia@restaurante.app en Authentication y vuelve a darle Run'
end as resultado;

-- Migration: Security hardening (revoke anon EXECUTE on SECURITY DEFINER RPCs),
-- server-side VAT integrity, RLS initplan optimization, FK indexes,
-- company role helpers, team management RPCs, and filament roll archiving.

-- 1. Company role helper and updated access context
create or replace function public.current_company_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then null
    when public.is_platform_admin() then 'owner'
    else (
      select m.role
      from public.company_memberships m
      where m.company_id = public.current_company_id()
        and m.user_id = (select auth.uid())
      limit 1
    )
  end;
$$;

create or replace function public.get_current_access_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'is_platform_admin', public.is_platform_admin(),
    'active_company_id', public.current_company_id(),
    'active_company_role', public.current_company_role(),
    'active_company_name', (
      select c.name
      from public.companies c
      where c.id = public.current_company_id()
    )
  );
$$;

-- 2. Team management RPCs for company owners/admins
create or replace function public.list_company_members()
returns table (
  user_id uuid,
  email text,
  role text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_company_id();
begin
  if (select auth.uid()) is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;
  if not public.is_platform_admin() and not exists (
    select 1 from public.company_memberships m
    where m.company_id = v_company_id and m.user_id = (select auth.uid())
  ) then
    raise exception 'No tienes acceso a esta empresa.';
  end if;

  return query
  select
    m.user_id,
    u.email::text,
    m.role,
    m.created_at
  from public.company_memberships m
  join auth.users u on u.id = m.user_id
  where m.company_id = v_company_id
  order by
    case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,
    m.created_at;
end;
$$;

create or replace function public.update_company_member_role(
  p_target_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_company_id();
  v_actor_role text := public.current_company_role();
  v_target_role text;
begin
  if (select auth.uid()) is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;
  if v_actor_role not in ('owner', 'admin') then
    raise exception 'Solo propietarios o administradores pueden cambiar roles.';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'Rol inválido. Usa admin o member.';
  end if;

  select role into v_target_role
  from public.company_memberships
  where company_id = v_company_id and user_id = p_target_user_id
  for update;
  if not found then
    raise exception 'El usuario no pertenece a la empresa activa.';
  end if;
  if v_target_role = 'owner' then
    raise exception 'No se puede modificar el rol del propietario principal.';
  end if;

  update public.company_memberships
  set role = p_role
  where company_id = v_company_id and user_id = p_target_user_id;
end;
$$;

create or replace function public.remove_company_member(p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_company_id();
  v_actor_role text := public.current_company_role();
  v_target_role text;
begin
  if (select auth.uid()) is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;
  if v_actor_role not in ('owner', 'admin') then
    raise exception 'Solo propietarios o administradores pueden remover miembros.';
  end if;
  if p_target_user_id = (select auth.uid()) then
    raise exception 'No puedes remover tu propia cuenta de la empresa.';
  end if;

  select role into v_target_role
  from public.company_memberships
  where company_id = v_company_id and user_id = p_target_user_id
  for update;
  if not found then
    raise exception 'El usuario no pertenece a la empresa activa.';
  end if;
  if v_target_role = 'owner' then
    raise exception 'No se puede remover al propietario principal.';
  end if;

  delete from public.company_memberships
  where company_id = v_company_id and user_id = p_target_user_id;

  update public.user_profiles
  set active_company_id = null
  where user_id = p_target_user_id and active_company_id = v_company_id;
end;
$$;

-- 3. Archive / restore filament rolls safely
create or replace function public.set_filament_roll_archived(
  p_roll_id uuid,
  p_archived boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid := public.current_company_id();
  v_roll public.filament_rolls%rowtype;
begin
  if (select auth.uid()) is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;

  select * into v_roll
  from public.filament_rolls
  where id = p_roll_id and company_id = v_company_id
  for update;
  if not found then
    raise exception 'No se encontró la bobina para esta empresa.';
  end if;

  update public.filament_rolls
  set status = case
    when p_archived then 'archived'
    when v_roll.remaining_weight_g <= 0 then 'depleted'
    else 'active'
  end
  where id = p_roll_id and company_id = v_company_id;
end;
$$;

-- 4. Server-side VAT recalculation in create_work_order and update_pending_work_order
create or replace function public.create_work_order(
  p_order jsonb,
  p_filaments jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid := public.current_company_id();
  v_order_id uuid;
  v_quantity integer;
  v_customer_name text;
  v_product_name text;
  v_sale_subtotal numeric(12, 2);
  v_is_vat_responsible boolean;
  v_vat_rate numeric(5, 4);
  v_vat_amount numeric(12, 2);
  v_sale_price numeric(12, 2);
  v_suggested_price numeric(12, 2);
  v_material_cost numeric(12, 2) := 0;
  v_energy_cost numeric(12, 2);
  v_machine_wear_cost numeric(12, 2);
  v_labor_cost numeric(12, 2);
  v_extra_cost numeric(12, 2);
  v_print_hours numeric(10, 2);
  v_post_hours numeric(10, 2);
  v_total_grams_per_unit numeric(10, 2) := 0;
  v_primary_roll_id uuid := null;
  v_adjustment_mode text;
  v_adjustment_value numeric(12, 2);
  v_adjustment_amount numeric(12, 2);
  v_price_adjusted boolean;
  v_elem jsonb;
  v_roll public.filament_rolls%rowtype;
  v_grams numeric(10, 2);
  v_unit_cost_per_g numeric(12, 6);
  v_row_cost numeric(12, 2);
  v_idx integer := 0;
  v_filament_count integer := 0;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;
  if p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'Datos del pedido inválidos.';
  end if;
  if p_filaments is not null and jsonb_typeof(p_filaments) <> 'array' then
    raise exception 'Lista de filamentos inválida.';
  end if;

  v_quantity := coalesce((p_order->>'quantity')::integer, 0);
  if v_quantity <= 0 then
    raise exception 'La cantidad de unidades debe ser mayor que cero.';
  end if;

  v_customer_name := nullif(trim(coalesce(p_order->>'customer_name', '')), '');
  if v_customer_name is null then
    v_customer_name := 'Cliente ocasional';
  end if;

  v_product_name := nullif(trim(coalesce(p_order->>'product_name', '')), '');
  if v_product_name is null then
    raise exception 'El nombre del producto o trabajo es obligatorio.';
  end if;

  v_energy_cost := greatest(0, round(coalesce((p_order->>'energy_cost')::numeric, 0), 2));
  v_machine_wear_cost := greatest(0, round(coalesce((p_order->>'machine_wear_cost')::numeric, 0), 2));
  v_labor_cost := greatest(0, round(coalesce((p_order->>'labor_cost')::numeric, 0), 2));
  v_extra_cost := greatest(0, round(coalesce((p_order->>'extra_cost')::numeric, 0), 2));
  v_print_hours := greatest(0, round(coalesce((p_order->>'print_hours_per_unit')::numeric, 0), 2));
  v_post_hours := greatest(0, round(coalesce((p_order->>'post_processing_hours_per_unit')::numeric, 0), 2));
  v_suggested_price := greatest(0, round(coalesce((p_order->>'suggested_price')::numeric, 0), 2));
  v_sale_subtotal := greatest(0, round(coalesce((p_order->>'sale_subtotal')::numeric, 0), 2));

  v_is_vat_responsible := coalesce((p_order->>'is_vat_responsible')::boolean, false);
  v_vat_rate := case
    when v_is_vat_responsible then least(1, greatest(0, coalesce((p_order->>'vat_rate')::numeric, 0)))
    else 0
  end;
  v_vat_amount := round(v_sale_subtotal * v_vat_rate, 2);
  v_sale_price := round(v_sale_subtotal + v_vat_amount, 2);

  v_adjustment_mode := coalesce(nullif(p_order->>'price_adjustment_mode', ''), 'none');
  if v_adjustment_mode not in ('none', 'fixed', 'amount', 'percent') then
    raise exception 'Modo de ajuste de precio inválido.';
  end if;
  v_adjustment_value := round(coalesce((p_order->>'price_adjustment_value')::numeric, 0), 2);
  v_adjustment_amount := round(v_sale_subtotal - v_suggested_price, 2);
  v_price_adjusted := v_adjustment_mode <> 'none' and abs(v_adjustment_amount) >= 0.01;

  if p_filaments is not null then
    for v_elem in select * from jsonb_array_elements(p_filaments) loop
      if nullif(v_elem->>'filament_roll_id', '') is null then
        raise exception 'Cada fila de filamento debe seleccionar una bobina.';
      end if;
      v_grams := round(coalesce((v_elem->>'grams_per_unit')::numeric, 0), 2);
      if v_grams <= 0 then
        raise exception 'Los gramos por unidad de cada filamento deben ser mayores que cero.';
      end if;
      select * into v_roll
      from public.filament_rolls
      where id = (v_elem->>'filament_roll_id')::uuid
        and company_id = v_company_id;
      if not found then
        raise exception 'No se encontró una de las bobinas seleccionadas en la empresa activa.';
      end if;
      v_unit_cost_per_g := case
        when v_roll.initial_weight_g > 0 then round(v_roll.cost / v_roll.initial_weight_g, 6)
        else 0
      end;
      v_row_cost := round(v_unit_cost_per_g * v_grams * v_quantity, 2);
      v_material_cost := round(v_material_cost + v_row_cost, 2);
      v_total_grams_per_unit := round(v_total_grams_per_unit + v_grams, 2);
      if v_filament_count = 0 then
        v_primary_roll_id := v_roll.id;
      end if;
      v_filament_count := v_filament_count + 1;
    end loop;
  end if;

  if v_filament_count = 0 then
    v_material_cost := greatest(0, round(coalesce((p_order->>'material_cost')::numeric, 0), 2));
    v_total_grams_per_unit := greatest(0, round(coalesce((p_order->>'filament_grams_per_unit')::numeric, 0), 2));
    v_primary_roll_id := nullif(p_order->>'filament_roll_id', '')::uuid;
  end if;

  insert into public.orders (
    user_id, company_id, customer_id, product_id, filament_roll_id, printer_id,
    customer_name, product_name, quantity, status, due_date,
    material_cost, energy_cost, machine_wear_cost, labor_cost, extra_cost,
    filament_grams_per_unit, print_hours_per_unit, post_processing_hours_per_unit,
    suggested_price, sale_subtotal, vat_rate, vat_amount, sale_price,
    price_adjustment_mode, price_adjustment_value, price_adjustment_amount, price_adjusted,
    fiscal_entity_type, is_vat_responsible, fiscal_tax_regime, fiscal_business_name,
    fiscal_tax_id, document_prefix, currency_code, notes
  ) values (
    v_user_id, v_company_id,
    nullif(p_order->>'customer_id', '')::uuid,
    nullif(p_order->>'product_id', '')::uuid,
    v_primary_roll_id,
    nullif(p_order->>'printer_id', '')::uuid,
    v_customer_name, v_product_name, v_quantity, 'pending',
    nullif(p_order->>'due_date', '')::date,
    v_material_cost, v_energy_cost, v_machine_wear_cost, v_labor_cost, v_extra_cost,
    v_total_grams_per_unit, v_print_hours, v_post_hours,
    v_suggested_price, v_sale_subtotal, v_vat_rate, v_vat_amount, v_sale_price,
    v_adjustment_mode, v_adjustment_value, v_adjustment_amount, v_price_adjusted,
    coalesce(nullif(p_order->>'fiscal_entity_type', ''), 'NATURAL_PERSON'),
    v_is_vat_responsible,
    coalesce(nullif(p_order->>'fiscal_tax_regime', ''), 'NOT_APPLICABLE'),
    coalesce(nullif(trim(coalesce(p_order->>'fiscal_business_name', '')), ''), 'Taller de impresión 3D'),
    nullif(trim(coalesce(p_order->>'fiscal_tax_id', '')), ''),
    coalesce(nullif(p_order->>'document_prefix', ''), 'COT'),
    coalesce(nullif(p_order->>'currency_code', ''), 'COP'),
    nullif(trim(coalesce(p_order->>'notes', '')), '')
  )
  returning id into v_order_id;

  if p_filaments is not null then
    v_idx := 0;
    for v_elem in select * from jsonb_array_elements(p_filaments) loop
      select * into v_roll
      from public.filament_rolls
      where id = (v_elem->>'filament_roll_id')::uuid
        and company_id = v_company_id;
      v_grams := round((v_elem->>'grams_per_unit')::numeric, 2);
      v_unit_cost_per_g := case
        when v_roll.initial_weight_g > 0 then round(v_roll.cost / v_roll.initial_weight_g, 6)
        else 0
      end;
      v_row_cost := round(v_unit_cost_per_g * v_grams * v_quantity, 2);
      insert into public.order_filaments (
        company_id, order_id, filament_roll_id, grams_per_unit,
        unit_cost_per_g, material_cost, sort_order
      ) values (
        v_company_id, v_order_id, v_roll.id, v_grams,
        v_unit_cost_per_g, v_row_cost, v_idx
      );
      v_idx := v_idx + 1;
    end loop;
  end if;

  return v_order_id;
end;
$$;

create or replace function public.update_pending_work_order(
  p_order_id uuid,
  p_order jsonb,
  p_filaments jsonb default '[]'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid := public.current_company_id();
  v_existing public.orders%rowtype;
  v_quantity integer;
  v_customer_name text;
  v_product_name text;
  v_sale_subtotal numeric(12, 2);
  v_vat_rate numeric(5, 4);
  v_vat_amount numeric(12, 2);
  v_sale_price numeric(12, 2);
  v_suggested_price numeric(12, 2);
  v_material_cost numeric(12, 2) := 0;
  v_energy_cost numeric(12, 2);
  v_machine_wear_cost numeric(12, 2);
  v_labor_cost numeric(12, 2);
  v_extra_cost numeric(12, 2);
  v_print_hours numeric(10, 2);
  v_post_hours numeric(10, 2);
  v_total_grams_per_unit numeric(10, 2) := 0;
  v_primary_roll_id uuid := null;
  v_adjustment_mode text;
  v_adjustment_value numeric(12, 2);
  v_adjustment_amount numeric(12, 2);
  v_price_adjusted boolean;
  v_elem jsonb;
  v_roll public.filament_rolls%rowtype;
  v_grams numeric(10, 2);
  v_unit_cost_per_g numeric(12, 6);
  v_row_cost numeric(12, 2);
  v_idx integer := 0;
  v_filament_count integer := 0;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;
  if p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'Datos del pedido inválidos.';
  end if;
  if p_filaments is not null and jsonb_typeof(p_filaments) <> 'array' then
    raise exception 'Lista de filamentos inválida.';
  end if;

  select * into v_existing
  from public.orders
  where id = p_order_id and company_id = v_company_id
  for update;
  if not found then
    raise exception 'No se encontró el pedido para esta empresa.';
  end if;
  if v_existing.status <> 'pending' then
    raise exception 'Solo se pueden editar pedidos en estado pendiente.';
  end if;

  v_quantity := coalesce((p_order->>'quantity')::integer, 0);
  if v_quantity <= 0 then
    raise exception 'La cantidad de unidades debe ser mayor que cero.';
  end if;

  v_customer_name := nullif(trim(coalesce(p_order->>'customer_name', '')), '');
  if v_customer_name is null then
    v_customer_name := 'Cliente ocasional';
  end if;

  v_product_name := nullif(trim(coalesce(p_order->>'product_name', '')), '');
  if v_product_name is null then
    raise exception 'El nombre del producto o trabajo es obligatorio.';
  end if;

  v_energy_cost := greatest(0, round(coalesce((p_order->>'energy_cost')::numeric, 0), 2));
  v_machine_wear_cost := greatest(0, round(coalesce((p_order->>'machine_wear_cost')::numeric, 0), 2));
  v_labor_cost := greatest(0, round(coalesce((p_order->>'labor_cost')::numeric, 0), 2));
  v_extra_cost := greatest(0, round(coalesce((p_order->>'extra_cost')::numeric, 0), 2));
  v_print_hours := greatest(0, round(coalesce((p_order->>'print_hours_per_unit')::numeric, 0), 2));
  v_post_hours := greatest(0, round(coalesce((p_order->>'post_processing_hours_per_unit')::numeric, 0), 2));
  v_suggested_price := greatest(0, round(coalesce((p_order->>'suggested_price')::numeric, 0), 2));
  v_sale_subtotal := greatest(0, round(coalesce((p_order->>'sale_subtotal')::numeric, 0), 2));
  v_vat_rate := case
    when v_existing.is_vat_responsible then least(1, greatest(0, coalesce((p_order->>'vat_rate')::numeric, v_existing.vat_rate)))
    else 0
  end;
  v_vat_amount := round(v_sale_subtotal * v_vat_rate, 2);
  v_sale_price := round(v_sale_subtotal + v_vat_amount, 2);

  v_adjustment_mode := coalesce(nullif(p_order->>'price_adjustment_mode', ''), 'none');
  if v_adjustment_mode not in ('none', 'fixed', 'amount', 'percent') then
    raise exception 'Modo de ajuste de precio inválido.';
  end if;
  v_adjustment_value := round(coalesce((p_order->>'price_adjustment_value')::numeric, 0), 2);
  v_adjustment_amount := round(v_sale_subtotal - v_suggested_price, 2);
  v_price_adjusted := v_adjustment_mode <> 'none' and abs(v_adjustment_amount) >= 0.01;

  if p_filaments is not null then
    for v_elem in select * from jsonb_array_elements(p_filaments) loop
      if nullif(v_elem->>'filament_roll_id', '') is null then
        raise exception 'Cada fila de filamento debe seleccionar una bobina.';
      end if;
      v_grams := round(coalesce((v_elem->>'grams_per_unit')::numeric, 0), 2);
      if v_grams <= 0 then
        raise exception 'Los gramos por unidad de cada filamento deben ser mayores que cero.';
      end if;
      select * into v_roll
      from public.filament_rolls
      where id = (v_elem->>'filament_roll_id')::uuid
        and company_id = v_company_id;
      if not found then
        raise exception 'No se encontró una de las bobinas seleccionadas en la empresa activa.';
      end if;
      v_unit_cost_per_g := case
        when v_roll.initial_weight_g > 0 then round(v_roll.cost / v_roll.initial_weight_g, 6)
        else 0
      end;
      v_row_cost := round(v_unit_cost_per_g * v_grams * v_quantity, 2);
      v_material_cost := round(v_material_cost + v_row_cost, 2);
      v_total_grams_per_unit := round(v_total_grams_per_unit + v_grams, 2);
      if v_filament_count = 0 then
        v_primary_roll_id := v_roll.id;
      end if;
      v_filament_count := v_filament_count + 1;
    end loop;
  end if;

  update public.orders
  set customer_id = nullif(p_order->>'customer_id', '')::uuid,
      product_id = nullif(p_order->>'product_id', '')::uuid,
      filament_roll_id = v_primary_roll_id,
      printer_id = nullif(p_order->>'printer_id', '')::uuid,
      customer_name = v_customer_name,
      product_name = v_product_name,
      quantity = v_quantity,
      due_date = nullif(p_order->>'due_date', '')::date,
      material_cost = v_material_cost,
      energy_cost = v_energy_cost,
      machine_wear_cost = v_machine_wear_cost,
      labor_cost = v_labor_cost,
      extra_cost = v_extra_cost,
      filament_grams_per_unit = v_total_grams_per_unit,
      print_hours_per_unit = v_print_hours,
      post_processing_hours_per_unit = v_post_hours,
      suggested_price = v_suggested_price,
      sale_subtotal = v_sale_subtotal,
      vat_rate = v_vat_rate,
      vat_amount = v_vat_amount,
      sale_price = v_sale_price,
      price_adjustment_mode = v_adjustment_mode,
      price_adjustment_value = v_adjustment_value,
      price_adjustment_amount = v_adjustment_amount,
      price_adjusted = v_price_adjusted,
      notes = case when p_order ? 'notes' then nullif(trim(coalesce(p_order->>'notes', '')), '') else notes end
  where id = p_order_id and company_id = v_company_id;

  delete from public.order_filaments
  where order_id = p_order_id and company_id = v_company_id;

  if p_filaments is not null then
    v_idx := 0;
    for v_elem in select * from jsonb_array_elements(p_filaments) loop
      select * into v_roll
      from public.filament_rolls
      where id = (v_elem->>'filament_roll_id')::uuid
        and company_id = v_company_id;
      v_grams := round((v_elem->>'grams_per_unit')::numeric, 2);
      v_unit_cost_per_g := case
        when v_roll.initial_weight_g > 0 then round(v_roll.cost / v_roll.initial_weight_g, 6)
        else 0
      end;
      v_row_cost := round(v_unit_cost_per_g * v_grams * v_quantity, 2);
      insert into public.order_filaments (
        company_id, order_id, filament_roll_id, grams_per_unit,
        unit_cost_per_g, material_cost, sort_order
      ) values (
        v_company_id, p_order_id, v_roll.id, v_grams,
        v_unit_cost_per_g, v_row_cost, v_idx
      );
      v_idx := v_idx + 1;
    end loop;
  end if;
end;
$$;

-- 5. Enforce role-based access on workshop_settings & optimize RLS policies (auth_rls_initplan)
drop policy if exists "Company members manage workshop settings" on public.workshop_settings;
drop policy if exists "Company members read workshop settings" on public.workshop_settings;
drop policy if exists "Company admins manage workshop settings" on public.workshop_settings;
drop policy if exists "Company admins update workshop settings" on public.workshop_settings;
drop policy if exists "Company admins delete workshop settings" on public.workshop_settings;

create policy "Company members read workshop settings" on public.workshop_settings
  for select to authenticated
  using (company_id = public.current_company_id());

create policy "Company admins manage workshop settings" on public.workshop_settings
  for insert to authenticated
  with check (
    company_id = public.current_company_id()
    and public.current_company_role() in ('owner', 'admin')
  );

create policy "Company admins update workshop settings" on public.workshop_settings
  for update to authenticated
  using (
    company_id = public.current_company_id()
    and public.current_company_role() in ('owner', 'admin')
  )
  with check (
    company_id = public.current_company_id()
    and public.current_company_role() in ('owner', 'admin')
  );

create policy "Company admins delete workshop settings" on public.workshop_settings
  for delete to authenticated
  using (
    company_id = public.current_company_id()
    and public.current_company_role() in ('owner', 'admin')
  );

-- Optimize RLS initplans using (select auth.uid())
drop policy if exists "Company members create pending orders" on public.orders;
create policy "Company members create pending orders" on public.orders
  for insert to authenticated
  with check (
    company_id = public.current_company_id()
    and user_id = (select auth.uid())
    and status = 'pending'
  );

drop policy if exists "Creators delete their pending orders" on public.orders;
create policy "Creators delete their pending orders" on public.orders
  for delete to authenticated
  using (
    company_id = public.current_company_id()
    and user_id = (select auth.uid())
    and status = 'pending'
  );

drop policy if exists "Users read their companies" on public.companies;
create policy "Users read their companies" on public.companies
  for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.company_memberships m
      where m.company_id = companies.id and m.user_id = (select auth.uid())
    )
  );

drop policy if exists "Platform admins read memberships" on public.company_memberships;
create policy "Platform admins read memberships" on public.company_memberships
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_platform_admin()
  );

drop policy if exists "Users read own profile" on public.user_profiles;
create policy "Users read own profile" on public.user_profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_platform_admin()
  );

drop policy if exists "Platform admins read own admin status" on public.platform_admins;
create policy "Platform admins read own admin status" on public.platform_admins
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Company members create consented customers" on public.customers;
create policy "Company members create consented customers" on public.customers
  for insert to authenticated
  with check (
    company_id = public.current_company_id()
    and user_id = (select auth.uid())
    and privacy_consent_status = 'granted'
    and privacy_consent_at is not null
    and privacy_consent_method is not null
    and privacy_notice_version is not null
  );

-- 6. Covering indexes for unindexed foreign keys
create index if not exists companies_created_by_idx on public.companies (created_by);
create index if not exists company_memberships_user_idx on public.company_memberships (user_id);
create index if not exists filament_rolls_company_supplier_idx on public.filament_rolls (company_id, supplier_id);
create index if not exists hardware_items_company_supplier_idx on public.hardware_items (company_id, supplier_id);
create index if not exists inventory_movements_company_filament_idx on public.inventory_movements (company_id, filament_roll_id);
create index if not exists inventory_movements_company_hardware_idx on public.inventory_movements (company_id, hardware_item_id);
create index if not exists order_payments_order_idx on public.order_payments (order_id);
create index if not exists order_refunds_company_order_idx on public.order_refunds (company_id, order_id);
create index if not exists order_refunds_company_payment_idx on public.order_refunds (company_id, order_id, payment_id);
create index if not exists order_refunds_company_return_idx on public.order_refunds (company_id, order_id, product_return_id);
create index if not exists orders_company_customer_idx on public.orders (company_id, customer_id);
create index if not exists orders_company_filament_idx on public.orders (company_id, filament_roll_id);
create index if not exists orders_company_printer_idx on public.orders (company_id, printer_id);
create index if not exists orders_company_product_idx on public.orders (company_id, product_id);
create index if not exists suppliers_user_idx on public.suppliers (user_id);
create index if not exists user_profiles_active_company_idx on public.user_profiles (active_company_id);
create index if not exists workshop_settings_user_idx on public.workshop_settings (user_id);

-- 7. Revoke EXECUTE from anon on all SECURITY DEFINER functions (and all roles on trigger function)
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

revoke execute on function public.cancel_pending_order(uuid) from public, anon;
revoke execute on function public.cancel_work_order(uuid, text, numeric, jsonb) from public, anon;
revoke execute on function public.create_filament_roll(text, text, text, numeric, numeric, uuid, numeric, numeric, text) from public, anon;
revoke execute on function public.create_hardware_item(text, text, numeric, text, numeric, numeric, uuid, text, numeric, numeric, text) from public, anon;
revoke execute on function public.create_work_order(jsonb, jsonb) from public, anon;
revoke execute on function public.current_company_id() from public, anon;
revoke execute on function public.current_company_role() from public, anon;
revoke execute on function public.get_current_access_context() from public, anon;
revoke execute on function public.is_platform_admin() from public, anon;
revoke execute on function public.list_company_members() from public, anon;
revoke execute on function public.record_delivered_product_return(uuid, integer, text, uuid, numeric, text, text) from public, anon;
revoke execute on function public.record_inventory_movement(uuid, uuid, text, numeric, numeric, numeric, text, text) from public, anon;
revoke execute on function public.record_order_payment(uuid, numeric, text, text) from public, anon;
revoke execute on function public.record_order_refund(uuid, numeric, text, text) from public, anon;
revoke execute on function public.remove_company_member(uuid) from public, anon;
revoke execute on function public.set_active_company(uuid) from public, anon;
revoke execute on function public.set_filament_roll_archived(uuid, boolean) from public, anon;
revoke execute on function public.transition_order_status(uuid, text) from public, anon;
revoke execute on function public.update_company_member_role(uuid, text) from public, anon;
revoke execute on function public.update_filament_roll(uuid, text, text, text, numeric, uuid) from public, anon;
revoke execute on function public.update_hardware_item(uuid, text, text, numeric, numeric, uuid, text) from public, anon;
revoke execute on function public.update_pending_work_order(uuid, jsonb, jsonb) from public, anon;

grant execute on function public.current_company_role() to authenticated;
grant execute on function public.get_current_access_context() to authenticated;
grant execute on function public.list_company_members() to authenticated;
grant execute on function public.update_company_member_role(uuid, text) to authenticated;
grant execute on function public.remove_company_member(uuid) to authenticated;
grant execute on function public.set_filament_roll_archived(uuid, boolean) to authenticated;
grant execute on function public.create_work_order(jsonb, jsonb) to authenticated;
grant execute on function public.update_pending_work_order(uuid, jsonb, jsonb) to authenticated;

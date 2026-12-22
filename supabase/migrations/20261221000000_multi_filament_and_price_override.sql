-- Migration: Multi-filament support (order_filaments), manual final price adjustment,
-- optional extra cost persistence, and atomic RPCs for creating/editing pending orders.

-- 1. New columns on public.orders for price override traceability and extra unit costs
alter table public.orders
  add column if not exists extra_cost numeric(12, 2) not null default 0,
  add column if not exists price_adjustment_mode text not null default 'none',
  add column if not exists price_adjustment_value numeric(12, 2) not null default 0,
  add column if not exists price_adjustment_amount numeric(12, 2) not null default 0,
  add column if not exists price_adjusted boolean not null default false;

alter table public.orders
  drop constraint if exists orders_extra_cost_check,
  add constraint orders_extra_cost_check check (extra_cost >= 0);

alter table public.orders
  drop constraint if exists orders_price_adjustment_mode_check,
  add constraint orders_price_adjustment_mode_check
    check (price_adjustment_mode in ('none', 'fixed', 'amount', 'percent'));

-- 2. Join table for multiple filaments per order / quote
create table if not exists public.order_filaments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null default public.current_company_id()
    references public.companies (id) on delete cascade,
  order_id uuid not null,
  filament_roll_id uuid not null,
  grams_per_unit numeric(10, 2) not null check (grams_per_unit > 0),
  unit_cost_per_g numeric(12, 6) not null default 0 check (unit_cost_per_g >= 0),
  material_cost numeric(12, 2) not null default 0 check (material_cost >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, order_id)
    references public.orders (company_id, id) on delete cascade,
  foreign key (company_id, filament_roll_id)
    references public.filament_rolls (company_id, id) on delete restrict
);

create index if not exists order_filaments_company_order_idx
  on public.order_filaments (company_id, order_id, sort_order);
create index if not exists order_filaments_company_roll_idx
  on public.order_filaments (company_id, filament_roll_id);

alter table public.order_filaments enable row level security;

drop policy if exists "Company members read order filaments" on public.order_filaments;
create policy "Company members read order filaments" on public.order_filaments
  for select to authenticated
  using (company_id = public.current_company_id());

revoke all on public.order_filaments from anon, authenticated, public;
grant select on public.order_filaments to authenticated;

-- 3. Backfill historical single-filament orders into order_filaments
insert into public.order_filaments (
  company_id,
  order_id,
  filament_roll_id,
  grams_per_unit,
  unit_cost_per_g,
  material_cost,
  sort_order
)
select
  o.company_id,
  o.id,
  o.filament_roll_id,
  o.filament_grams_per_unit,
  case
    when o.filament_grams_per_unit * o.quantity > 0
      then round(o.material_cost / (o.filament_grams_per_unit * o.quantity), 6)
    else 0
  end,
  o.material_cost,
  0
from public.orders o
where o.filament_roll_id is not null
  and o.filament_grams_per_unit > 0
  and not exists (
    select 1 from public.order_filaments f where f.order_id = o.id
  );

-- 4. Atomic RPC: create_work_order (order + multiple filaments)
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
  v_vat_rate := least(1, greatest(0, coalesce((p_order->>'vat_rate')::numeric, 0)));
  v_vat_amount := greatest(0, round(coalesce((p_order->>'vat_amount')::numeric, 0), 2));
  v_sale_price := round(v_sale_subtotal + v_vat_amount, 2);

  v_adjustment_mode := coalesce(nullif(p_order->>'price_adjustment_mode', ''), 'none');
  if v_adjustment_mode not in ('none', 'fixed', 'amount', 'percent') then
    raise exception 'Modo de ajuste de precio inválido.';
  end if;
  v_adjustment_value := round(coalesce((p_order->>'price_adjustment_value')::numeric, 0), 2);
  v_adjustment_amount := round(v_sale_subtotal - v_suggested_price, 2);
  v_price_adjusted := v_adjustment_mode <> 'none' and abs(v_adjustment_amount) >= 0.01;

  -- Compute material totals strictly from persisted inventory rolls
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
  elsif v_filament_count > 1 then
    -- Keep legacy single-roll column populated with primary roll for compatibility
    null;
  end if;

  insert into public.orders (
    user_id,
    company_id,
    customer_id,
    product_id,
    filament_roll_id,
    printer_id,
    customer_name,
    product_name,
    quantity,
    status,
    due_date,
    material_cost,
    energy_cost,
    machine_wear_cost,
    labor_cost,
    extra_cost,
    filament_grams_per_unit,
    print_hours_per_unit,
    post_processing_hours_per_unit,
    suggested_price,
    sale_subtotal,
    vat_rate,
    vat_amount,
    sale_price,
    price_adjustment_mode,
    price_adjustment_value,
    price_adjustment_amount,
    price_adjusted,
    fiscal_entity_type,
    is_vat_responsible,
    fiscal_tax_regime,
    fiscal_business_name,
    fiscal_tax_id,
    document_prefix,
    currency_code,
    notes
  ) values (
    v_user_id,
    v_company_id,
    nullif(p_order->>'customer_id', '')::uuid,
    nullif(p_order->>'product_id', '')::uuid,
    v_primary_roll_id,
    nullif(p_order->>'printer_id', '')::uuid,
    v_customer_name,
    v_product_name,
    v_quantity,
    'pending',
    nullif(p_order->>'due_date', '')::date,
    v_material_cost,
    v_energy_cost,
    v_machine_wear_cost,
    v_labor_cost,
    v_extra_cost,
    v_total_grams_per_unit,
    v_print_hours,
    v_post_hours,
    v_suggested_price,
    v_sale_subtotal,
    v_vat_rate,
    v_vat_amount,
    v_sale_price,
    v_adjustment_mode,
    v_adjustment_value,
    v_adjustment_amount,
    v_price_adjusted,
    coalesce(nullif(p_order->>'fiscal_entity_type', ''), 'NATURAL_PERSON'),
    coalesce((p_order->>'is_vat_responsible')::boolean, false),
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
        company_id,
        order_id,
        filament_roll_id,
        grams_per_unit,
        unit_cost_per_g,
        material_cost,
        sort_order
      ) values (
        v_company_id,
        v_order_id,
        v_roll.id,
        v_grams,
        v_unit_cost_per_g,
        v_row_cost,
        v_idx
      );
      v_idx := v_idx + 1;
    end loop;
  end if;

  return v_order_id;
end;
$$;

-- 5. Atomic RPC: update_pending_work_order (edit pending orders safely)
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
  v_vat_rate := least(1, greatest(0, coalesce((p_order->>'vat_rate')::numeric, v_existing.vat_rate)));
  v_vat_amount := greatest(0, round(coalesce((p_order->>'vat_amount')::numeric, 0), 2));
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
        company_id,
        order_id,
        filament_roll_id,
        grams_per_unit,
        unit_cost_per_g,
        material_cost,
        sort_order
      ) values (
        v_company_id,
        p_order_id,
        v_roll.id,
        v_grams,
        v_unit_cost_per_g,
        v_row_cost,
        v_idx
      );
      v_idx := v_idx + 1;
    end loop;
  end if;
end;
$$;

-- 6. Update transition_order_status to deduct stock for ALL filaments atomically
create or replace function public.transition_order_status(p_order_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid := public.current_company_id();
  v_order public.orders%rowtype;
  v_roll public.filament_rolls%rowtype;
  v_item record;
  v_has_multi boolean := false;
  v_required numeric;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;
  if p_status not in ('pending', 'printing', 'post_processing', 'delivered') then
    raise exception 'Estado de pedido inválido.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id and company_id = v_company_id
  for update;
  if not found then
    raise exception 'No se encontró el pedido para esta empresa.';
  end if;

  if v_order.status = p_status then return; end if;
  if not (
    (v_order.status = 'pending' and p_status = 'printing')
    or (v_order.status = 'printing' and p_status = 'post_processing')
    or (v_order.status = 'post_processing' and p_status = 'delivered')
  ) then
    raise exception 'No se permite cambiar de % a %.', v_order.status, p_status;
  end if;

  if p_status = 'printing' and v_order.status = 'pending' then
    select exists (
      select 1 from public.order_filaments
      where order_id = v_order.id and company_id = v_company_id
    ) into v_has_multi;

    if v_has_multi then
      -- Lock and validate all rolls in ascending UUID order to avoid deadlocks
      for v_item in
        select
          ofm.filament_roll_id,
          round(sum(ofm.grams_per_unit * v_order.quantity), 2) as required_g
        from public.order_filaments ofm
        where ofm.order_id = v_order.id
          and ofm.company_id = v_company_id
        group by ofm.filament_roll_id
        order by ofm.filament_roll_id
      loop
        select * into v_roll
        from public.filament_rolls
        where id = v_item.filament_roll_id and company_id = v_company_id
        for update;
        if not found then
          raise exception 'No se encontró una de las bobinas asignadas al pedido.';
        end if;
        if v_item.required_g <= 0 then
          raise exception 'El pedido tiene una bobina sin gramos definidos.';
        end if;
        if v_roll.remaining_weight_g < v_item.required_g then
          raise exception 'Filamento insuficiente en % % %: se requieren % g y quedan % g.',
            v_roll.brand, v_roll.material, v_roll.color, v_item.required_g, v_roll.remaining_weight_g;
        end if;
      end loop;

      -- Deduct stock and log inventory movement for every roll
      for v_item in
        select
          ofm.filament_roll_id,
          round(sum(ofm.grams_per_unit * v_order.quantity), 2) as required_g
        from public.order_filaments ofm
        where ofm.order_id = v_order.id
          and ofm.company_id = v_company_id
        group by ofm.filament_roll_id
        order by ofm.filament_roll_id
      loop
        update public.filament_rolls
        set remaining_weight_g = remaining_weight_g - v_item.required_g,
            status = case when remaining_weight_g - v_item.required_g = 0 then 'depleted' else 'active' end
        where id = v_item.filament_roll_id and company_id = v_company_id;

        insert into public.inventory_movements (
          user_id, company_id, filament_roll_id, movement_type, quantity, unit, notes
        ) values (
          v_user_id, v_company_id, v_item.filament_roll_id, 'consumption', -v_item.required_g, 'g',
          'Consumo automático del pedido ' || v_order.id::text
        );
      end loop;
    else
      -- Legacy single-filament fallback
      if v_order.filament_grams_per_unit > 0 and v_order.filament_roll_id is null then
        raise exception 'Asigna una bobina de filamento antes de iniciar este pedido.';
      end if;
      if v_order.filament_roll_id is not null then
        v_required := round(v_order.filament_grams_per_unit * v_order.quantity, 2);
        if v_required <= 0 then
          raise exception 'El pedido tiene una bobina, pero no tiene gramos definidos.';
        end if;
        select * into v_roll
        from public.filament_rolls
        where id = v_order.filament_roll_id and company_id = v_company_id
        for update;
        if not found then
          raise exception 'No se encontró la bobina de filamento del pedido.';
        end if;
        if v_roll.remaining_weight_g < v_required then
          raise exception 'Filamento insuficiente: se requieren % g y quedan % g.',
            v_required, v_roll.remaining_weight_g;
        end if;
        update public.filament_rolls
        set remaining_weight_g = remaining_weight_g - v_required,
            status = case when remaining_weight_g - v_required = 0 then 'depleted' else 'active' end
        where id = v_roll.id and company_id = v_company_id;

        insert into public.inventory_movements (
          user_id, company_id, filament_roll_id, movement_type, quantity, unit, notes
        ) values (
          v_user_id, v_company_id, v_roll.id, 'consumption', -v_required, 'g',
          'Consumo automático del pedido ' || v_order.id::text
        );
      end if;
    end if;
  end if;

  update public.orders
  set status = p_status
  where id = p_order_id and company_id = v_company_id;
end;
$$;

-- 7. Update cancel_work_order to support per-roll filament recovery (backward compatible)
drop function if exists public.cancel_work_order(uuid, text, numeric);
create or replace function public.cancel_work_order(
  p_order_id uuid,
  p_reason text,
  p_recovered_filament_g numeric default 0,
  p_recovered_filaments jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid := public.current_company_id();
  v_order public.orders%rowtype;
  v_roll public.filament_rolls%rowtype;
  v_paid numeric;
  v_refunded numeric;
  v_required numeric;
  v_recovered numeric := coalesce(p_recovered_filament_g, 0);
  v_has_multi boolean := false;
  v_elem jsonb;
  v_elem_roll_id uuid;
  v_elem_recovered numeric;
begin
  if v_user_id is null or v_company_id is null then
    raise exception 'Se requiere una sesión autenticada con empresa activa.';
  end if;
  if v_recovered < 0 then
    raise exception 'Los gramos recuperados no pueden ser negativos.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id and company_id = v_company_id
  for update;
  if not found then
    raise exception 'No se encontró el pedido para esta empresa.';
  end if;
  if v_order.status not in ('pending', 'printing', 'post_processing') then
    raise exception 'Solo se pueden cancelar pedidos pendientes o en producción; los entregados requieren un proceso de devolución.';
  end if;
  if length(coalesce(p_reason, '')) > 500 then
    raise exception 'El motivo de cancelación no puede superar 500 caracteres.';
  end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.order_payments
  where order_id = p_order_id and company_id = v_company_id;
  select coalesce(sum(amount), 0) into v_refunded
  from public.order_refunds
  where order_id = p_order_id and company_id = v_company_id;
  if round(v_refunded, 2) < round(v_paid, 2) then
    raise exception 'Registra la devolución de todos los pagos antes de cancelar este pedido. Pendiente de devolver: %.',
      greatest(round(v_paid - v_refunded, 2), 0);
  end if;

  if v_order.status in ('printing', 'post_processing') then
    select exists (
      select 1 from public.order_filaments
      where order_id = v_order.id and company_id = v_company_id
    ) into v_has_multi;

    if p_recovered_filaments is not null then
      if jsonb_typeof(p_recovered_filaments) <> 'array' then
        raise exception 'Lista de filamentos recuperados inválida.';
      end if;
      for v_elem in select * from jsonb_array_elements(p_recovered_filaments) loop
        v_elem_roll_id := nullif(v_elem->>'filament_roll_id', '')::uuid;
        v_elem_recovered := round(coalesce((v_elem->>'recovered_g')::numeric, 0), 2);
        if v_elem_recovered < 0 then
          raise exception 'Los gramos recuperados no pueden ser negativos.';
        end if;
        if v_elem_recovered = 0 then
          continue;
        end if;
        if v_has_multi then
          select round(coalesce(sum(grams_per_unit * v_order.quantity), 0), 2) into v_required
          from public.order_filaments
          where order_id = v_order.id
            and company_id = v_company_id
            and filament_roll_id = v_elem_roll_id;
        elsif v_order.filament_roll_id = v_elem_roll_id then
          v_required := round(v_order.filament_grams_per_unit * v_order.quantity, 2);
        else
          v_required := 0;
        end if;

        if v_required <= 0 then
          raise exception 'Una de las bobinas indicadas no tiene consumo asociado en este pedido.';
        end if;
        if v_elem_recovered > v_required then
          raise exception 'Los gramos recuperados (%) superan los % g consumidos de esa bobina.',
            v_elem_recovered, v_required;
        end if;

        select * into v_roll
        from public.filament_rolls
        where id = v_elem_roll_id and company_id = v_company_id
        for update;
        if not found then
          raise exception 'No se encontró una de las bobinas asignadas al pedido.';
        end if;
        if v_roll.remaining_weight_g + v_elem_recovered > v_roll.initial_weight_g then
          raise exception 'No se puede devolver el filamento a % % %: el saldo superaría su peso inicial.',
            v_roll.brand, v_roll.material, v_roll.color;
        end if;

        update public.filament_rolls
        set remaining_weight_g = remaining_weight_g + v_elem_recovered,
            status = 'active'
        where id = v_roll.id and company_id = v_company_id;

        insert into public.inventory_movements (
          user_id, company_id, filament_roll_id, movement_type, quantity, unit, notes
        ) values (
          v_user_id, v_company_id, v_roll.id, 'adjustment', v_elem_recovered, 'g',
          'Filamento recuperado al cancelar el pedido ' || v_order.id::text
            || case when nullif(trim(p_reason), '') is null then ''
                    else '. Motivo: ' || trim(p_reason) end
        );
      end loop;
    elsif v_order.filament_roll_id is not null and v_order.filament_grams_per_unit > 0 and v_recovered > 0 then
      v_required := round(v_order.filament_grams_per_unit * v_order.quantity, 2);
      if v_recovered > v_required then
        raise exception 'Los gramos recuperados no pueden superar los % g consumidos por el pedido.', v_required;
      end if;
      select * into v_roll
      from public.filament_rolls
      where id = v_order.filament_roll_id and company_id = v_company_id
      for update;
      if not found then
        raise exception 'No se encontró la bobina asignada al pedido.';
      end if;
      if v_roll.remaining_weight_g + v_recovered > v_roll.initial_weight_g then
        raise exception 'No se puede devolver el filamento: el saldo actual más el material recuperado supera el peso inicial de la bobina.';
      end if;
      update public.filament_rolls
      set remaining_weight_g = remaining_weight_g + v_recovered,
          status = 'active'
      where id = v_roll.id and company_id = v_company_id;
      insert into public.inventory_movements (
        user_id, company_id, filament_roll_id, movement_type, quantity, unit, notes
      ) values (
        v_user_id, v_company_id, v_roll.id, 'adjustment', v_recovered, 'g',
        'Filamento recuperado al cancelar el pedido ' || v_order.id::text
          || case when nullif(trim(p_reason), '') is null then ''
                  else '. Motivo: ' || trim(p_reason) end
      );
    end if;
  elsif v_recovered > 0 or (p_recovered_filaments is not null and jsonb_array_length(p_recovered_filaments) > 0) then
    raise exception 'No hay filamento consumido asociado a este pedido para recuperar.';
  end if;

  update public.orders
  set status = 'cancelled',
      notes = concat_ws(E'\n', nullif(notes, ''), 'Cancelado: ' || coalesce(nullif(trim(p_reason), ''), 'sin motivo indicado'))
  where id = p_order_id and company_id = v_company_id;
end;
$$;

-- 8. Explicit grants
revoke all on function public.create_work_order(jsonb, jsonb) from public;
revoke all on function public.update_pending_work_order(uuid, jsonb, jsonb) from public;
revoke all on function public.transition_order_status(uuid, text) from public;
revoke all on function public.cancel_work_order(uuid, text, numeric, jsonb) from public;

grant execute on function public.create_work_order(jsonb, jsonb) to authenticated;
grant execute on function public.update_pending_work_order(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.transition_order_status(uuid, text) to authenticated;
grant execute on function public.cancel_work_order(uuid, text, numeric, jsonb) to authenticated;

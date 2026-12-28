-- Add workshop localization (locale, tax_label) and per-order tax_label snapshot

alter table public.workshop_settings
  add column if not exists locale text not null default 'es-CO',
  add column if not exists tax_label text not null default 'IVA';

alter table public.orders
  add column if not exists tax_label text not null default 'IVA';

create or replace function public.create_work_order(
  p_order jsonb,
  p_filaments jsonb default '[]'::jsonb,
  p_hardware jsonb default '[]'::jsonb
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
  v_calc_mode text;
  v_sale_subtotal numeric(12, 2);
  v_is_vat_responsible boolean;
  v_vat_rate numeric(5, 4);
  v_vat_amount numeric(12, 2);
  v_sale_price numeric(12, 2);
  v_suggested_price numeric(12, 2);
  v_material_cost numeric(12, 2) := 0;
  v_hardware_cost numeric(12, 2) := 0;
  v_energy_cost numeric(12, 2);
  v_machine_wear_cost numeric(12, 2);
  v_labor_cost numeric(12, 2);
  v_extra_cost numeric(12, 2);
  v_print_hours numeric(10, 2);
  v_post_hours numeric(10, 2);
  v_total_grams_all numeric(10, 2) := 0;
  v_total_grams_per_unit numeric(10, 2) := 0;
  v_primary_roll_id uuid := null;
  v_adjustment_mode text;
  v_adjustment_value numeric(12, 2);
  v_adjustment_amount numeric(12, 2);
  v_price_adjusted boolean;
  v_elem jsonb;
  v_roll public.filament_rolls%rowtype;
  v_hw public.hardware_items%rowtype;
  v_row_total_grams numeric(10, 2);
  v_row_grams_per_unit numeric(10, 2);
  v_unit_cost_per_g numeric(12, 6);
  v_row_cost numeric(12, 2);
  v_hw_qty numeric(10, 2);
  v_hw_cost numeric(12, 2);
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
  if p_hardware is not null and jsonb_typeof(p_hardware) <> 'array' then
    raise exception 'Lista de insumos inválida.';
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

  v_calc_mode := coalesce(nullif(p_order->>'calculation_mode', ''), 'per_order');
  if v_calc_mode not in ('per_order', 'per_unit') then
    raise exception 'Modo de cálculo inválido.';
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
      v_row_total_grams := round(coalesce(
        (v_elem->>'total_grams')::numeric,
        coalesce((v_elem->>'grams_per_unit')::numeric, 0) * v_quantity
      ), 2);
      if v_row_total_grams <= 0 then
        raise exception 'Los gramos de cada filamento deben ser mayores que cero.';
      end if;
      select * into v_roll
      from public.filament_rolls
      where id = (v_elem->>'filament_roll_id')::uuid
        and company_id = v_company_id;
      if not found then
        raise exception 'No se encontró una de las bobinas seleccionadas en la empresa activa.';
      end if;
      if v_primary_roll_id is null then
        v_primary_roll_id := v_roll.id;
      end if;
      v_unit_cost_per_g := case
        when v_roll.initial_weight_g > 0 then round(v_roll.cost / v_roll.initial_weight_g, 6)
        else 0
      end;
      v_row_cost := round(v_unit_cost_per_g * v_row_total_grams, 2);
      v_material_cost := round(v_material_cost + v_row_cost, 2);
      v_total_grams_all := round(v_total_grams_all + v_row_total_grams, 2);
      v_filament_count := v_filament_count + 1;
    end loop;
  end if;

  if v_filament_count = 0 then
    v_primary_roll_id := nullif(p_order->>'filament_roll_id', '')::uuid;
    v_total_grams_per_unit := greatest(0, round(coalesce((p_order->>'filament_grams_per_unit')::numeric, 0), 2));
    v_material_cost := greatest(0, round(coalesce((p_order->>'material_cost')::numeric, 0), 2));
  else
    v_total_grams_per_unit := round(v_total_grams_all / v_quantity, 2);
  end if;

  if p_hardware is not null then
    for v_elem in select * from jsonb_array_elements(p_hardware) loop
      if nullif(v_elem->>'hardware_item_id', '') is null then
        raise exception 'Cada fila de insumo debe seleccionar un artículo.';
      end if;
      v_hw_qty := round(coalesce((v_elem->>'quantity_total')::numeric, 0), 2);
      if v_hw_qty <= 0 then
        raise exception 'La cantidad de cada insumo debe ser mayor que cero.';
      end if;
      select * into v_hw
      from public.hardware_items
      where id = (v_elem->>'hardware_item_id')::uuid
        and company_id = v_company_id;
      if not found then
        raise exception 'No se encontró uno de los insumos seleccionados en la empresa activa.';
      end if;
      v_hw_cost := round(v_hw.cost * v_hw_qty, 2);
      v_hardware_cost := round(v_hardware_cost + v_hw_cost, 2);
    end loop;
  end if;

  insert into public.orders (
    user_id, company_id, customer_id, product_id, filament_roll_id, printer_id,
    customer_name, product_name, quantity, status, due_date, calculation_mode,
    material_cost, hardware_cost, energy_cost, machine_wear_cost, labor_cost, extra_cost,
    filament_grams_per_unit, print_hours_per_unit, post_processing_hours_per_unit,
    suggested_price, sale_subtotal, vat_rate, vat_amount, sale_price,
    price_adjustment_mode, price_adjustment_value, price_adjustment_amount, price_adjusted,
    fiscal_entity_type, is_vat_responsible, fiscal_tax_regime, fiscal_business_name,
    fiscal_tax_id, document_prefix, currency_code, tax_label, notes
  ) values (
    v_user_id, v_company_id,
    nullif(p_order->>'customer_id', '')::uuid,
    nullif(p_order->>'product_id', '')::uuid,
    v_primary_roll_id,
    nullif(p_order->>'printer_id', '')::uuid,
    v_customer_name, v_product_name, v_quantity, 'pending',
    nullif(p_order->>'due_date', '')::date,
    v_calc_mode,
    v_material_cost, v_hardware_cost, v_energy_cost, v_machine_wear_cost, v_labor_cost, v_extra_cost,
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
    coalesce(nullif(trim(coalesce(p_order->>'tax_label', '')), ''), 'IVA'),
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
      v_row_total_grams := round(coalesce(
        (v_elem->>'total_grams')::numeric,
        coalesce((v_elem->>'grams_per_unit')::numeric, 0) * v_quantity
      ), 2);
      v_row_grams_per_unit := round(v_row_total_grams / v_quantity, 2);
      v_unit_cost_per_g := case
        when v_roll.initial_weight_g > 0 then round(v_roll.cost / v_roll.initial_weight_g, 6)
        else 0
      end;
      v_row_cost := round(v_unit_cost_per_g * v_row_total_grams, 2);
      insert into public.order_filaments (
        company_id, order_id, filament_roll_id, grams_per_unit, total_grams,
        unit_cost_per_g, material_cost, sort_order
      ) values (
        v_company_id, v_order_id, v_roll.id, v_row_grams_per_unit, v_row_total_grams,
        v_unit_cost_per_g, v_row_cost, v_idx
      );
      v_idx := v_idx + 1;
    end loop;
  end if;

  if p_hardware is not null then
    v_idx := 0;
    for v_elem in select * from jsonb_array_elements(p_hardware) loop
      select * into v_hw
      from public.hardware_items
      where id = (v_elem->>'hardware_item_id')::uuid
        and company_id = v_company_id;
      v_hw_qty := round((v_elem->>'quantity_total')::numeric, 2);
      v_hw_cost := round(v_hw.cost * v_hw_qty, 2);
      insert into public.order_hardware (
        company_id, order_id, hardware_item_id, quantity_total,
        unit_cost, total_cost, sort_order
      ) values (
        v_company_id, v_order_id, v_hw.id, v_hw_qty,
        v_hw.cost, v_hw_cost, v_idx
      );
      v_idx := v_idx + 1;
    end loop;
  end if;

  return v_order_id;
end;
$$;

revoke all on function public.create_work_order(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.create_work_order(jsonb, jsonb, jsonb) to authenticated;

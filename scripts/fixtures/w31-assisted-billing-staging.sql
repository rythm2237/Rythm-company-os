-- Run after repository migrations on the disposable W10 Supabase runner.
begin;
set local statement_timeout = '10s';

do $w31$
declare
  operator_id uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  company_id uuid := gen_random_uuid();
  order_id uuid;
  pending_id uuid;
  invoice_ref text := 'W31-INV-' || company_id;
  end_at timestamptz := now() + interval '26 days';
  quote_details jsonb := jsonb_build_object('amount', 699,
    'start', now() - interval '1 day', 'end', end_at);
  receipt jsonb := '{"amount":888,"currency":"EUR"}';
begin
  insert into auth.users (id, email, aud, role)
  values (operator_id, 'w31-operator-' || operator_id || '@example.invalid', 'authenticated', 'authenticated'),
         (owner_id, 'w31-owner-' || owner_id || '@example.invalid', 'authenticated', 'authenticated');
  insert into public.platform_admins (user_id) values (operator_id);
  insert into public.organizations (id, name, slug, status)
  values (company_id, 'W31 Disposable Company', 'w31-' || company_id, 'approved');
  insert into public.organization_entitlements (organization_id, product_code, status, base_price)
  values (company_id, 'ready_company', 'pending', 699);
  insert into public.organization_members (organization_id, user_id, role)
  values (company_id, owner_id, 'owner');

  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  begin
    perform public.platform_assisted_billing_v1(company_id, 'quote', null, quote_details || '{"reference":"W31-owner-denied"}');
    raise exception 'Owner could perform a platform billing action';
  exception when insufficient_privilege then
    if sqlerrm <> 'Platform administrator required' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', operator_id::text, true);
  order_id := public.platform_assisted_billing_v1(company_id, 'quote', null, quote_details || '{"reference":"W31-quote"}');
  perform public.platform_assisted_billing_v1(company_id, 'sign', order_id, '{"reference":"W31-sign"}');
  perform public.platform_assisted_billing_v1(company_id, 'approve', order_id,
    jsonb_build_object('reference', 'W31-finance', 'invoice', invoice_ref, 'amount', 189, 'due', now()));
  begin
    perform public.platform_assisted_billing_v1(company_id, 'settle', order_id, '{"reference":"W31-underpaid","amount":699,"currency":"EUR"}');
    raise exception 'Underpaid invoice was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Confirmed receipt must match the reviewed invoice gross amount and currency' then raise; end if;
  end;
  perform public.platform_assisted_billing_v1(company_id, 'settle', order_id, receipt || '{"reference":"W31-payment"}');
  pending_id := public.platform_assisted_billing_v1(company_id, 'quote', null, quote_details || '{"reference":"W31-pending"}');
  perform public.platform_assisted_billing_v1(company_id, 'cancel', null, '{"reference":"W31-cancel"}');

  reset role;
  if not exists (
    select 1 from public.assisted_billing_orders o
    join public.billing_payments p on p.id=o.payment_id and p.organization_id=o.organization_id
    join public.billing_subscriptions s on s.id=p.subscription_id and s.organization_id=o.organization_id
    join public.organization_entitlements e on e.organization_id=o.organization_id
    where o.id=order_id and o.state='paid' and p.amount=888 and p.status='succeeded'
      and p.provider_invoice_id=invoice_ref and s.cancel_at_period_end
      and s.current_period_end=end_at and e.ends_at=end_at and e.status='active'
  ) or not exists (select 1 from public.assisted_billing_orders where id=pending_id and state='void')
  then raise exception 'Invoice payment, paid access, or period-end cancellation was inconsistent'; end if;

  set local role authenticated;
  perform public.platform_assisted_billing_v1(company_id, 'refund', order_id, receipt || '{"reference":"W31-credit-note"}');
  reset role;
  if not exists (
    select 1 from public.assisted_billing_orders o
    join public.billing_payments p on p.id=o.payment_id
    join public.organization_entitlements e on e.organization_id=o.organization_id
    where o.id=order_id and o.state='refunded' and o.refund_reference='W31-credit-note'
      and p.refunded_amount=888 and e.status='expired' and e.ends_at<=now()
  ) then raise exception 'Full refund and current access expiry were inconsistent'; end if;
  raise notice 'PASS W31 installed Supabase billing: authorization, external invoice, gross receipt, period-end cancellation and full refund';
end
$w31$;
rollback;

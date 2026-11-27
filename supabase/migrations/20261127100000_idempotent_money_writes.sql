-- Retry-safe money writes. A client sends p_client_request_id (one UUID per form,
-- kept across retries); a repeat of an already committed call returns the first
-- result instead of moving money twice. Calls without it behave as before.
--
-- Each write function moves, unchanged, into the unexposed `money` schema; the
-- public function of the same name is a thin wrapper, so PostgREST sees a single
-- signature and existing callers keep working.

create schema money;
grant usage on schema money to authenticated;

create table money.rpc_requests (
  user_id    uuid        not null,
  request_id uuid        not null,
  result     jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);
alter table money.rpc_requests enable row level security;
revoke all on money.rpc_requests from public, anon, authenticated;

-- The first result stored for this request, or null when it has not run yet.
create function money.replay(p_request_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select result from money.rpc_requests
  where user_id = auth.uid() and request_id = p_request_id;
$$;

-- Stores the result under the request id and passes it through. Retries come
-- within seconds, so a week of history is plenty; older rows are dropped here
-- instead of by a scheduled job. A concurrent duplicate hits the primary key and
-- rolls back its whole call, so money can still only move once.
create function money.remember(p_request_id uuid, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_request_id is null or auth.uid() is null then return p_result; end if;
  delete from money.rpc_requests
    where user_id = auth.uid() and created_at < now() - interval '7 days';
  insert into money.rpc_requests (user_id, request_id, result)
    values (auth.uid(), p_request_id, p_result);
  return p_result;
end;
$$;

revoke all on function money.replay(uuid), money.remember(uuid, jsonb) from public, anon;
grant execute on function money.replay(uuid), money.remember(uuid, jsonb) to authenticated;

alter function public.create_transaction(text, numeric, date, uuid, uuid, text, numeric) set schema money;
alter function public.transfer_funds(uuid, uuid, numeric, date, text) set schema money;
alter function public.pay_credit_card(uuid, uuid, numeric, date, text) set schema money;
alter function public.record_debt_payment(uuid, numeric, date, uuid, uuid, text) set schema money;
alter function public.add_to_debt(uuid, numeric, date, uuid, uuid, text) set schema money;
alter function public.create_debt(text, text, numeric, date, text, date, text, uuid, uuid) set schema money;
alter function public.contribute_to_saving_goal(uuid, numeric) set schema money;

-- COALESCE evaluates its second argument only when the first is null, so the
-- write runs only when this request has no stored result.
create function public.create_transaction(
  p_type text, p_amount numeric, p_transaction_date date,
  p_user_category_id uuid default null, p_wallet_id uuid default null,
  p_note text default null, p_bank_fee numeric default null,
  p_client_request_id uuid default null
) returns json language sql set search_path = '' as $$
  select coalesce(money.replay(p_client_request_id), money.remember(p_client_request_id,
    money.create_transaction(p_type, p_amount, p_transaction_date, p_user_category_id, p_wallet_id, p_note, p_bank_fee)::jsonb))::json;
$$;

create function public.transfer_funds(
  p_from_wallet_id uuid, p_to_wallet_id uuid, p_amount numeric, p_date date,
  p_note text default null, p_client_request_id uuid default null
) returns json language sql set search_path = '' as $$
  select coalesce(money.replay(p_client_request_id), money.remember(p_client_request_id,
    money.transfer_funds(p_from_wallet_id, p_to_wallet_id, p_amount, p_date, p_note)::jsonb))::json;
$$;

create function public.pay_credit_card(
  p_card_wallet_id uuid, p_from_wallet_id uuid, p_amount numeric, p_date date,
  p_note text default null, p_client_request_id uuid default null
) returns json language sql set search_path = '' as $$
  select coalesce(money.replay(p_client_request_id), money.remember(p_client_request_id,
    money.pay_credit_card(p_card_wallet_id, p_from_wallet_id, p_amount, p_date, p_note)::jsonb))::json;
$$;

create function public.record_debt_payment(
  p_debt_id uuid, p_amount numeric, p_date date,
  p_wallet_id uuid default null, p_user_category_id uuid default null, p_note text default null,
  p_client_request_id uuid default null
) returns json language sql set search_path = '' as $$
  select coalesce(money.replay(p_client_request_id), money.remember(p_client_request_id,
    money.record_debt_payment(p_debt_id, p_amount, p_date, p_wallet_id, p_user_category_id, p_note)::jsonb))::json;
$$;

create function public.add_to_debt(
  p_debt_id uuid, p_amount numeric, p_date date,
  p_wallet_id uuid default null, p_user_category_id uuid default null, p_note text default null,
  p_client_request_id uuid default null
) returns json language sql set search_path = '' as $$
  select coalesce(money.replay(p_client_request_id), money.remember(p_client_request_id,
    money.add_to_debt(p_debt_id, p_amount, p_date, p_wallet_id, p_user_category_id, p_note)::jsonb))::json;
$$;

create function public.create_debt(
  p_type text, p_person_name text, p_amount numeric, p_date date,
  p_person_contact text default null, p_due_date date default null, p_note text default null,
  p_wallet_id uuid default null, p_user_category_id uuid default null,
  p_client_request_id uuid default null
) returns json language sql set search_path = '' as $$
  select coalesce(money.replay(p_client_request_id), money.remember(p_client_request_id,
    money.create_debt(p_type, p_person_name, p_amount, p_date, p_person_contact, p_due_date, p_note, p_wallet_id, p_user_category_id)::jsonb))::json;
$$;

create function public.contribute_to_saving_goal(
  p_goal_id uuid, p_amount numeric, p_client_request_id uuid default null
) returns jsonb language sql set search_path = '' as $$
  select coalesce(money.replay(p_client_request_id), money.remember(p_client_request_id,
    money.contribute_to_saving_goal(p_goal_id, p_amount)));
$$;

revoke all on function
  public.create_transaction(text, numeric, date, uuid, uuid, text, numeric, uuid),
  public.transfer_funds(uuid, uuid, numeric, date, text, uuid),
  public.pay_credit_card(uuid, uuid, numeric, date, text, uuid),
  public.record_debt_payment(uuid, numeric, date, uuid, uuid, text, uuid),
  public.add_to_debt(uuid, numeric, date, uuid, uuid, text, uuid),
  public.create_debt(text, text, numeric, date, text, date, text, uuid, uuid, uuid),
  public.contribute_to_saving_goal(uuid, numeric, uuid)
from public, anon;
grant execute on function
  public.create_transaction(text, numeric, date, uuid, uuid, text, numeric, uuid),
  public.transfer_funds(uuid, uuid, numeric, date, text, uuid),
  public.pay_credit_card(uuid, uuid, numeric, date, text, uuid),
  public.record_debt_payment(uuid, numeric, date, uuid, uuid, text, uuid),
  public.add_to_debt(uuid, numeric, date, uuid, uuid, text, uuid),
  public.create_debt(text, text, numeric, date, text, date, text, uuid, uuid, uuid),
  public.contribute_to_saving_goal(uuid, numeric, uuid)
to authenticated;

notify pgrst, 'reload schema';

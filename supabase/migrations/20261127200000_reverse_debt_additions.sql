-- Deleting or editing the transaction behind a debt *addition* treated it like
-- a repayment: delete gave the amount back to remaining_amount (capped at the
-- total) and edit moved remaining_amount the opposite way, while the debt's
-- total never moved. An addition raised both figures, so undoing or resizing it
-- moves both by the same difference. Repayments keep their existing behaviour.
--
-- Both functions are otherwise unchanged copies of their latest definitions
-- (delete_transaction: 20261002000004, update_transaction: 20261119090000).

create or replace function public.delete_transaction(p_id uuid)
returns json
language plpgsql
set search_path to 'public'
as $$
declare
  v_uid      uuid := require_user();
  v_peek     transactions;
  v_tx       transactions;
  v_leg      transactions;
  v_payment  debt_payments;
  v_debt     debts;
  v_debt_id  uuid;
  v_restored numeric;
  v_wallets  uuid[];
  v_wallet   uuid;
  v_tx_ids   uuid[] := '{}';
  v_pay_ids  uuid[] := '{}';
begin
  select * into v_peek from transactions where id = p_id and user_id = v_uid;
  if not found then
    raise exception 'Transaction not found.' using errcode = 'P0001';
  end if;

  if v_peek.transfer_pair_id is not null then
    if exists (
      select 1 from transactions
        where transfer_pair_id = v_peek.transfer_pair_id
          and user_id = v_uid
          and wallet_id is null
    ) then
      raise exception 'One of the wallets in this transfer no longer exists, so it cannot be undone. Record a correction instead.'
        using errcode = 'P0001';
    end if;

    select array_agg(distinct wallet_id order by wallet_id) into v_wallets
      from transactions
      where transfer_pair_id = v_peek.transfer_pair_id and user_id = v_uid;

    perform 1 from wallets
      where user_id = v_uid and id = any(coalesce(v_wallets, '{}'))
      order by id
      for update;

    -- Both legs locked in id order, so two deletes racing on the same pair
    -- queue up instead of waiting on each other.
    for v_leg in
      select * from transactions
        where transfer_pair_id = v_peek.transfer_pair_id and user_id = v_uid
        order by id
        for update
    loop
      -- Re-checked under the lock: a wallet can be deleted between the peek
      -- above and here, and the leg would then have nothing to credit.
      if v_leg.wallet_id is null or not (v_leg.wallet_id = any(v_wallets)) then
        raise exception 'One of the wallets in this transfer no longer exists, so it cannot be undone. Record a correction instead.'
          using errcode = 'P0001';
      end if;
      update wallets
        set balance = balance + case when v_leg.type = 'income' then -v_leg.amount else v_leg.amount end
        where id = v_leg.wallet_id and user_id = v_uid;
      v_tx_ids := v_tx_ids || v_leg.id;
    end loop;

    delete from transactions
      where transfer_pair_id = v_peek.transfer_pair_id and user_id = v_uid;

    -- Spending the transferred money already may leave the destination short.
    -- Refusing here is the honest answer; undoing it halfway is not.
    foreach v_wallet in array coalesce(v_wallets, '{}') loop
      perform assert_wallet_in_bounds(v_wallet);
    end loop;

    return json_build_object(
      'deleted_transaction_ids',  to_json(v_tx_ids),
      'deleted_debt_payment_ids', '[]'::json,
      'wallets',                  wallet_balances_json(v_wallets),
      'debt',                     null
    );
  end if;

  if v_peek.debt_payment_id is not null then
    select debt_id into v_debt_id from debt_payments where id = v_peek.debt_payment_id;
  end if;

  if v_peek.wallet_id is not null then
    perform 1 from wallets where id = v_peek.wallet_id and user_id = v_uid for update;
  end if;
  if v_debt_id is not null then
    select * into v_debt from debts where id = v_debt_id and user_id = v_uid for update;
    select * into v_payment from debt_payments where id = v_peek.debt_payment_id for update;
  end if;

  select * into v_tx from transactions where id = p_id and user_id = v_uid for update;
  if not found then
    raise exception 'Transaction not found.' using errcode = 'P0001';
  end if;

  -- The locks above were taken for the rows the peek saw. If the transaction
  -- was re-pointed in between, the wallet about to be moved is not the one
  -- under lock, and the ordering guarantee is gone with it.
  if v_tx.wallet_id is distinct from v_peek.wallet_id
     or v_tx.debt_payment_id is distinct from v_peek.debt_payment_id
     or v_tx.transfer_pair_id is distinct from v_peek.transfer_pair_id then
    raise exception 'This transaction changed while it was being deleted. Reopen it and try again.'
      using errcode = 'P0001';
  end if;

  if v_tx.wallet_id is not null then
    update wallets
      set balance = balance + case when v_tx.type = 'income' then -v_tx.amount else v_tx.amount end
      where id = v_tx.wallet_id and user_id = v_uid;
    perform assert_wallet_in_bounds(v_tx.wallet_id);
    v_wallets := array[v_tx.wallet_id];
  end if;

  if v_payment.id is not null then
    if v_debt.id is not null and v_payment.type = 'addition' then
      -- What is still owed has to cover the addition being taken back; if
      -- repayments already ate into it, those come off first.
      if v_debt.remaining_amount < v_payment.amount then
        raise exception 'Repayments already cover part of this addition. Delete those repayments first.'
          using errcode = 'P0001';
      end if;
      update debts
        set amount           = amount - v_payment.amount,
            remaining_amount = remaining_amount - v_payment.amount,
            status = case when remaining_amount = v_payment.amount then 'completed' else 'active' end
        where id = v_debt.id and user_id = v_uid
        returning * into v_debt;
    elsif v_debt.id is not null then
      -- Capped at the original debt: a payment can only give back what it took off.
      v_restored := least(v_debt.remaining_amount + v_payment.amount, v_debt.amount);
      update debts
        set remaining_amount = v_restored,
            status = case when v_debt.status = 'completed' then 'active' else v_debt.status end
        where id = v_debt.id and user_id = v_uid
        returning * into v_debt;
    end if;
    delete from debt_payments where id = v_payment.id;
    v_pay_ids := array[v_payment.id];
  end if;

  delete from transactions where id = p_id and user_id = v_uid;

  return json_build_object(
    'deleted_transaction_ids',  to_json(array[p_id]),
    'deleted_debt_payment_ids', to_json(v_pay_ids),
    'wallets',                  wallet_balances_json(v_wallets),
    'debt',                     debt_json(v_debt)
  );
end;
$$;

CREATE OR REPLACE FUNCTION public.update_transaction(p_id uuid, p_type text, p_amount numeric, p_transaction_date date, p_user_category_id uuid DEFAULT NULL::uuid, p_wallet_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_bank_fee numeric DEFAULT NULL::numeric)
 RETURNS json
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_uid           uuid := require_user();
  v_fee           numeric;
  v_total         numeric;
  v_peek          transactions;
  v_old           transactions;
  v_wallet        wallets;
  v_payment       debt_payments;
  v_debt          debts;
  v_debt_id       uuid;
  v_new_remaining numeric;
  v_row           transactions;
begin
  if p_type not in ('income', 'expense') then
    raise exception 'A transaction is either income or expense.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount greater than 0.' using errcode = 'P0001';
  end if;
  if p_bank_fee is not null and p_bank_fee < 0 then
    raise exception 'A bank fee cannot be negative.' using errcode = 'P0001';
  end if;

  v_fee   := case when p_bank_fee > 0 then p_bank_fee else null end;
  v_total := p_amount + coalesce(v_fee, 0);

  -- Unlocked peek, only to find out which rows this edit will need.
  select * into v_peek from transactions where id = p_id and user_id = v_uid;
  if not found then
    raise exception 'Transaction not found.' using errcode = 'P0001';
  end if;
  if v_peek.transfer_pair_id is not null then
    raise exception 'This row is one half of a transfer. Delete the transfer and make a new one instead.'
      using errcode = 'P0001';
  end if;
  if v_peek.debt_payment_id is not null then
    select debt_id into v_debt_id from debt_payments where id = v_peek.debt_payment_id;
  end if;

  -- Locks, in the order every money function uses.
  perform 1 from wallets
    where user_id = v_uid and id in (v_peek.wallet_id, p_wallet_id)
    order by id
    for update;

  if v_debt_id is not null then
    select * into v_debt from debts where id = v_debt_id and user_id = v_uid for update;
    select * into v_payment from debt_payments where id = v_peek.debt_payment_id for update;
  end if;

  select * into v_old from transactions where id = p_id and user_id = v_uid for update;
  if not found then
    raise exception 'Transaction not found.' using errcode = 'P0001';
  end if;
  if v_old.wallet_id is distinct from v_peek.wallet_id
     or v_old.debt_payment_id is distinct from v_peek.debt_payment_id then
    raise exception 'This transaction changed while you were editing it. Reopen it and try again.'
      using errcode = 'P0001';
  end if;

  -- A repayment carries the direction and category that link it to the debt.
  if v_old.debt_payment_id is not null then
    if p_type is distinct from v_old.type then
      raise exception 'A debt repayment cannot switch between income and expense. Delete it and record the payment again.'
        using errcode = 'P0001';
    end if;
    if p_user_category_id is distinct from v_old.user_category_id then
      raise exception 'A debt repayment keeps its category — that is what ties it to the debt.'
        using errcode = 'P0001';
    end if;
    if v_fee is not null then
      raise exception 'A debt repayment cannot carry a bank fee.' using errcode = 'P0001';
    end if;
  end if;

  -- Only a new or changed category is refused, so a legacy row that already
  -- sits in a debt category stays editable.
  if p_user_category_id is distinct from v_old.user_category_id then
    perform assert_not_debt_category(p_user_category_id);
  end if;

  -- Give the old wallet its money back first, so the coverage check below sees
  -- what is really available once this edit has undone itself.
  if v_old.wallet_id is not null then
    update wallets
      set balance = balance + case when v_old.type = 'income' then -v_old.amount else v_old.amount end
      where id = v_old.wallet_id and user_id = v_uid;
  end if;

  if p_wallet_id is not null then
    select * into v_wallet from wallets where id = p_wallet_id and user_id = v_uid;
    if not found then
      raise exception 'Wallet not found.' using errcode = 'P0001';
    end if;
    if p_type = 'expense' and v_wallet.balance < v_total then
      raise exception '%', insufficient_balance_message(v_wallet) using errcode = 'P0001';
    end if;

    update wallets
      set balance = balance + case when p_type = 'income' then v_total else -v_total end
      where id = p_wallet_id and user_id = v_uid;
    perform assert_wallet_in_bounds(p_wallet_id);
  end if;

  if v_old.wallet_id is not null and v_old.wallet_id is distinct from p_wallet_id then
    perform assert_wallet_in_bounds(v_old.wallet_id);
  end if;

  if v_payment.id is not null and v_debt.id is not null and v_payment.type = 'addition' then
    -- Resizing an addition moves the total and what is owed by the same step.
    v_new_remaining := v_debt.remaining_amount - v_payment.amount + p_amount;

    if v_new_remaining < 0 then
      raise exception 'Repayments already cover % of this addition, so it cannot be lower than that.',
        format_dong(v_payment.amount - v_debt.remaining_amount) using errcode = 'P0001';
    end if;

    -- Debt first: it reads the payment's old amount.
    update debts
      set amount           = amount - v_payment.amount + p_amount,
          remaining_amount = v_new_remaining,
          status = case when v_new_remaining = 0 then 'completed' else 'active' end
      where id = v_debt.id and user_id = v_uid
      returning * into v_debt;
    update debt_payments set amount = p_amount where id = v_payment.id
      returning * into v_payment;
  elsif v_payment.id is not null and v_debt.id is not null then
    v_new_remaining := v_debt.remaining_amount + v_payment.amount - p_amount;

    if v_new_remaining < 0 then
      raise exception 'That is more than the % still outstanding on this debt.',
        format_dong(v_debt.remaining_amount + v_payment.amount) using errcode = 'P0001';
    end if;
    if v_new_remaining > v_debt.amount then
      raise exception 'Lowering this payment that far would leave more owed than the debt itself.'
        using errcode = 'P0001';
    end if;

    update debt_payments set amount = p_amount where id = v_payment.id
      returning * into v_payment;
    update debts
      set remaining_amount = v_new_remaining,
          status = case when v_new_remaining = 0 then 'completed' else 'active' end
      where id = v_debt.id and user_id = v_uid
      returning * into v_debt;
  end if;

  update transactions
    set type             = p_type,
        amount           = v_total,
        bank_fee         = v_fee,
        user_category_id      = p_user_category_id,
        wallet_id        = p_wallet_id,
        transaction_date = p_transaction_date,
        note             = nullif(btrim(coalesce(p_note, '')), '')
    where id = p_id and user_id = v_uid
    returning * into v_row;

  -- Changing the amount moves the debt's history too, so the payment row goes
  -- back with the debt — a client showing both would otherwise keep the old
  -- figure in the list under a total that no longer matches it.
  return json_build_object(
    'transactions',  json_build_array(transaction_json(v_row)),
    'wallets',       wallet_balances_json(
                       array_remove(array[v_old.wallet_id, p_wallet_id], null)),
    'debt',          debt_json(v_debt),
    'debt_payments', case when v_payment.id is null then '[]'::json
                          else json_build_array(debt_payment_json(v_payment)) end
  );
end;
$function$
;

notify pgrst, 'reload schema';

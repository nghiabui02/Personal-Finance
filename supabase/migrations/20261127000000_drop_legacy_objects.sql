-- Legacy objects that nothing reads or calls any more (web, iOS and SQL checked).
-- user_hidden_categories: superseded by user_categories.is_active; 20261119090000 refused to run unless it was empty.
-- adjust_wallet_balance: every money function moves balances itself under row locks.
drop table public.user_hidden_categories;
drop function public.adjust_wallet_balance(uuid, numeric, uuid);

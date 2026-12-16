-- ============================================================
-- Admin complimentary parent paid grant — audit action_type
-- HOLD: shared-db preview=prod — apply only after Colin own-words yes naming this file.
-- Do not run from Preview/agent without owner sign-off. No live flag flips.
-- ============================================================

BEGIN;

ALTER TABLE public.admin_payment_actions
  DROP CONSTRAINT IF EXISTS admin_payment_actions_action_type_check;

ALTER TABLE public.admin_payment_actions
  ADD CONSTRAINT admin_payment_actions_action_type_check
  CHECK (
    action_type IN (
      'cancel_future_payment',
      'refund_last_payment',
      'grant_paid_status'
    )
  );

COMMIT;
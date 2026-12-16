-- Parent Alipay HK / WeChat Pay one-off checkout (admin toggle per mobile)
-- Run in Supabase SQL Editor (not auto-applied).

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'parents'
      AND column_name = 'hk_wallet_oneoff_enabled'
  ) THEN
    ALTER TABLE public.parents
      ADD COLUMN hk_wallet_oneoff_enabled BOOLEAN NOT NULL DEFAULT false;
  END IF;
END $$;

COMMENT ON COLUMN public.parents.hk_wallet_oneoff_enabled IS
  'When true, parent may use Alipay HK / WeChat Pay as one-off monthly checkout (no MIT).';

CREATE OR REPLACE FUNCTION public.get_parent_tier_status(p_mobile TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent RECORD;
  v_is_paid BOOLEAN := false;
  v_tier TEXT := 'free';
  v_paid_until TIMESTAMPTZ := NULL;
  v_hk_wallet BOOLEAN := false;
BEGIN
  SELECT *
  INTO v_parent
  FROM public.parents
  WHERE mobile_number = trim(coalesce(p_mobile, ''));

  IF v_parent IS NULL THEN
    RETURN json_build_object(
      'tier', 'free',
      'is_paid', false,
      'paid_until', null,
      'tier_label', '免費用戶',
      'monthly_free_quota', 200,
      'hk_wallet_oneoff_enabled', false
    );
  END IF;

  v_paid_until := v_parent.paid_until;
  v_is_paid := (v_parent.paid_until IS NOT NULL AND v_parent.paid_until >= now());
  v_tier := CASE WHEN v_is_paid THEN 'paid' ELSE 'free' END;
  v_hk_wallet := coalesce(v_parent.hk_wallet_oneoff_enabled, false);

  IF v_parent.subscription_tier IS DISTINCT FROM v_tier THEN
    UPDATE public.parents
    SET subscription_tier = v_tier
    WHERE id = v_parent.id;
  END IF;

  RETURN json_build_object(
    'tier', v_tier,
    'is_paid', v_is_paid,
    'paid_until', v_paid_until,
    'tier_label', CASE WHEN v_is_paid THEN '月費用戶' ELSE '免費用戶' END,
    'monthly_free_quota', 200,
    'hk_wallet_oneoff_enabled', v_hk_wallet
  );
END;
$$;
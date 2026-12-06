-- Soft #265: parent dashboard view logger returns boolean (PostgREST-friendly).
-- APPLY: HOLD — preview/production share Supabase project hptttwbmwjaroazkosvr; owner apply only.
-- Effect: log_parent_dashboard_view inserts a row and returns true; null ids return false (no insert).

CREATE OR REPLACE FUNCTION public.log_parent_dashboard_view(p_parent_id uuid, p_student_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_parent_id IS NULL OR p_student_id IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO public.parent_dashboard_view_log (parent_id, student_id)
  VALUES (p_parent_id, p_student_id);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.log_parent_dashboard_view(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_parent_dashboard_view(uuid, uuid) TO anon, authenticated, service_role;
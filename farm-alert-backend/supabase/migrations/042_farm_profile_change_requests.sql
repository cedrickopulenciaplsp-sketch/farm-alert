-- =============================================================================
-- Migration 042: Farmer Profile Change Requests & Admin Approval Gate
-- =============================================================================
-- Implements Maker-Checker workflow for farm profile updates:
--   1. Registered Farmers can submit change requests for non-restricted fields
--      (contact_number, livestock head counts, farm/owner name, operational status).
--   2. Quarantine status, GPS coordinates, barangay, and biosecurity compliance
--      remain strictly locked for CVO personnel only.
--   3. Only City Veterinarian (Admin) can approve or reject requests.
--   4. Enables Supabase Realtime for live Farmer Portal & Admin updates.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.farm_profile_change_requests (
  request_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id            UUID NOT NULL REFERENCES public.farms(farm_id) ON DELETE CASCADE,
  requested_by       UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  requested_by_email VARCHAR(150),
  requested_changes  JSONB NOT NULL,
  previous_values    JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason             TEXT NOT NULL,
  status             VARCHAR(20) NOT NULL DEFAULT 'Pending'
                     CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  admin_notes        TEXT,
  reviewed_by        UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  reviewed_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_farm_change_req_farm_status
  ON public.farm_profile_change_requests (farm_id, status, created_at DESC);

ALTER TABLE public.farm_profile_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS farm_change_req_select ON public.farm_profile_change_requests;
CREATE POLICY farm_change_req_select ON public.farm_profile_change_requests
  FOR SELECT TO authenticated
  USING (
    public.current_app_role() = 'admin'
    OR farm_id IN (SELECT u.farm_id FROM public.users u WHERE u.auth_id = auth.uid() AND u.farm_id IS NOT NULL)
  );

DROP POLICY IF EXISTS farm_change_req_insert_farmer ON public.farm_profile_change_requests;
CREATE POLICY farm_change_req_insert_farmer ON public.farm_profile_change_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_app_role() IN ('farmer', 'admin')
    AND (
      public.current_app_role() = 'admin'
      OR farm_id IN (SELECT u.farm_id FROM public.users u WHERE u.auth_id = auth.uid() AND u.farm_id IS NOT NULL)
    )
  );

DROP POLICY IF EXISTS farm_change_req_admin_update ON public.farm_profile_change_requests;
CREATE POLICY farm_change_req_admin_update ON public.farm_profile_change_requests
  FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'admin')
  WITH CHECK (public.current_app_role() = 'admin');

-- Enable Realtime updates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'farm_profile_change_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.farm_profile_change_requests;
  END IF;
END $$;

-- =============================================================================
-- Migration 040: Enable Supabase Realtime for Biosecurity Compliance & Farms
-- =============================================================================
-- Purpose:
--   Enables PostgreSQL real-time replication for pest_compliance_logs and farms.
--   This allows the Farmer Portal to automatically update its Biosecurity Status
--   badge and Farm Profile in real time when an inspector or admin records/updates
--   compliance evaluations, without requiring a manual page refresh.
-- =============================================================================

DO $$
BEGIN
  -- Add pest_compliance_logs if not already in publication
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
      AND schemaname = 'public' 
      AND tablename = 'pest_compliance_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.pest_compliance_logs;
  END IF;

  -- Add farms if not already in publication
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
      AND schemaname = 'public' 
      AND tablename = 'farms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.farms;
  END IF;
END $$;

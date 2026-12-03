-- =============================================================================
-- Migration 045: Outbreak / Incident Final Outcome Summary Columns
--
-- Records final mortalities / culled head count, livestock saved / recovered,
-- optional outcome remarks, and resolution timestamp on every resolved case.
-- =============================================================================

ALTER TABLE public.outbreak_alerts
  ADD COLUMN IF NOT EXISTS final_mortalities INTEGER,
  ADD COLUMN IF NOT EXISTS animals_saved     INTEGER,
  ADD COLUMN IF NOT EXISTS outcome_notes     TEXT,
  ADD COLUMN IF NOT EXISTS resolved_at       TIMESTAMPTZ;

-- Rebuild v_outbreaks_enriched so oa.* exposes the new outcome columns
DROP VIEW IF EXISTS public.v_outbreaks_enriched;
CREATE VIEW public.v_outbreaks_enriched AS
SELECT
  oa.*,
  b.barangay_name,
  d.disease_name,
  u.full_name AS acknowledged_by_name,
  u.full_name AS dispatched_by_name,
  COALESCE(
    f.farm_name,
    (
      SELECT string_agg(f2.farm_name, ', ')
      FROM public.outbreak_farm_links ofl
      JOIN public.farms f2 ON ofl.farm_id = f2.farm_id
      WHERE ofl.outbreak_id = oa.outbreak_id
    )
  ) AS farm_name,
  COALESCE(
    f.farm_name,
    (
      SELECT string_agg(f2.farm_name, ', ')
      FROM public.outbreak_farm_links ofl
      JOIN public.farms f2 ON ofl.farm_id = f2.farm_id
      WHERE ofl.outbreak_id = oa.outbreak_id
    )
  ) AS affected_farms_list,
  f.owner_name,
  f.head_count AS farm_head_count,
  COALESCE(
    (SELECT dr.animals_affected FROM public.disease_reports dr WHERE dr.report_id = oa.report_id),
    (
      SELECT SUM(dr.animals_affected)
      FROM public.disease_reports dr
      WHERE dr.disease_id = oa.disease_id
        AND (
          dr.farm_id = oa.farm_id
          OR (oa.farm_id IS NULL AND dr.farm_id IN (
            SELECT ofl.farm_id FROM public.outbreak_farm_links ofl WHERE ofl.outbreak_id = oa.outbreak_id
          ))
        )
    ),
    0
  ) AS total_animals_affected,
  COALESCE(
    (SELECT dr.mortalities FROM public.disease_reports dr WHERE dr.report_id = oa.report_id),
    (
      SELECT SUM(dr.mortalities)
      FROM public.disease_reports dr
      WHERE dr.disease_id = oa.disease_id
        AND (
          dr.farm_id = oa.farm_id
          OR (oa.farm_id IS NULL AND dr.farm_id IN (
            SELECT ofl.farm_id FROM public.outbreak_farm_links ofl WHERE ofl.outbreak_id = oa.outbreak_id
          ))
        )
    ),
    0
  ) AS total_mortalities
FROM public.outbreak_alerts oa
JOIN public.barangays b      ON oa.barangay_id = b.barangay_id
JOIN public.diseases d       ON oa.disease_id = d.disease_id
LEFT JOIN public.farms f     ON oa.farm_id = f.farm_id
LEFT JOIN public.users u     ON oa.acknowledged_by = u.user_id;

GRANT SELECT ON public.v_outbreaks_enriched TO authenticated;

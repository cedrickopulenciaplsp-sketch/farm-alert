-- =============================================================================
-- Migration 044: Two-Way Sync between User Accounts & Farm Registry Farmer Email
--
-- Migration 037 added farms.farmer_email -> authorized_accounts, but did not
-- mirror authorized_accounts / users farm links back onto farms.farmer_email.
-- This migration adds recursion-safe two-way sync and backfills existing farms.
-- =============================================================================

-- 1. Update farms -> authorized_accounts trigger to guard against trigger loops
--    and unlink old farmer_email when cleared or replaced on Edit Farm.
CREATE OR REPLACE FUNCTION public.authorize_farmer_from_farm()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_email TEXT := LOWER(TRIM(NEW.farmer_email));
  v_old_email TEXT := CASE WHEN TG_OP = 'UPDATE' THEN LOWER(TRIM(OLD.farmer_email)) ELSE NULL END;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  -- If the farm's farmer_email was changed or cleared, unlink the old account's farm_id
  IF TG_OP = 'UPDATE' AND v_old_email IS NOT NULL AND v_old_email <> '' AND v_old_email IS DISTINCT FROM v_new_email THEN
    UPDATE public.authorized_accounts
       SET farm_id    = NULL,
           updated_at = now()
     WHERE email   = v_old_email
       AND farm_id = NEW.farm_id
       AND role    = 'farmer';
  END IF;

  IF v_new_email IS NULL OR v_new_email = '' THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.authorized_accounts (email, full_name, role, farm_id, source)
  VALUES (v_new_email, NEW.owner_name, 'farmer', NEW.farm_id, 'farm_registry')
  ON CONFLICT (email) DO UPDATE
    SET farm_id    = EXCLUDED.farm_id,
        updated_at = now()
    WHERE public.authorized_accounts.role = 'farmer';

  RETURN NEW;
END;
$$;

-- 2. Add authorized_accounts -> farms.farmer_email sync trigger
CREATE OR REPLACE FUNCTION public.sync_authorized_account_to_farm()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Unlink previous farm if row is deleted, deactivated, role changed, or reassigned
  IF TG_OP = 'DELETE' THEN
    IF OLD.farm_id IS NOT NULL THEN
      UPDATE public.farms
         SET farmer_email = NULL
       WHERE farm_id = OLD.farm_id
         AND LOWER(TRIM(COALESCE(farmer_email, ''))) = OLD.email;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.farm_id IS NOT NULL AND (
    OLD.farm_id IS DISTINCT FROM NEW.farm_id
    OR NEW.role <> 'farmer'
    OR NOT NEW.is_active
  ) THEN
    UPDATE public.farms
       SET farmer_email = NULL
     WHERE farm_id = OLD.farm_id
       AND LOWER(TRIM(COALESCE(farmer_email, ''))) = OLD.email;
  END IF;

  IF NEW.role = 'farmer' AND NEW.farm_id IS NOT NULL AND NEW.is_active THEN
    UPDATE public.farms
       SET farmer_email = NEW.email
     WHERE farm_id = NEW.farm_id
       AND LOWER(TRIM(COALESCE(farmer_email, ''))) IS DISTINCT FROM NEW.email;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_authorized_accounts_sync_farm ON public.authorized_accounts;
CREATE TRIGGER trg_authorized_accounts_sync_farm
  AFTER INSERT OR UPDATE OR DELETE ON public.authorized_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_authorized_account_to_farm();

-- 3. Backfill any existing farms whose linked farmer lives in authorized_accounts or users
UPDATE public.farms f
   SET farmer_email = sub.email
  FROM (
    SELECT DISTINCT ON (farm_id) farm_id, LOWER(TRIM(email)) AS email
      FROM public.authorized_accounts
     WHERE role = 'farmer'
       AND is_active = TRUE
       AND farm_id IS NOT NULL
       AND email IS NOT NULL
       AND TRIM(email) <> ''
     ORDER BY farm_id, updated_at DESC NULLS LAST, created_at DESC
  ) sub
 WHERE f.farm_id = sub.farm_id
   AND (f.farmer_email IS NULL OR TRIM(f.farmer_email) = '');

UPDATE public.farms f
   SET farmer_email = sub.email
  FROM (
    SELECT DISTINCT ON (farm_id) farm_id, LOWER(TRIM(username)) AS email
      FROM public.users
     WHERE role = 'farmer'
       AND is_active = TRUE
       AND farm_id IS NOT NULL
       AND username IS NOT NULL
       AND TRIM(username) <> ''
     ORDER BY farm_id, created_at DESC NULLS LAST
  ) sub
 WHERE f.farm_id = sub.farm_id
   AND (f.farmer_email IS NULL OR TRIM(f.farmer_email) = '');

-- =============================================================================
-- Migration 043: Admin-Only SMS Gateway Configuration (Infobip)
-- =============================================================================
-- Stores cloud SMS provider credentials securely in PostgreSQL with strict
-- Admin-only RLS so API keys are never committed to source control.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.sms_gateway_config (
  id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  provider    VARCHAR(30) NOT NULL DEFAULT 'infobip',
  base_url    VARCHAR(200) NOT NULL DEFAULT '',
  api_key     TEXT NOT NULL DEFAULT '',
  sender_id   VARCHAR(50) NOT NULL DEFAULT 'ServiceSMS',
  updated_by  UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.sms_gateway_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sms_gateway_config_admin_all ON public.sms_gateway_config;
CREATE POLICY sms_gateway_config_admin_all ON public.sms_gateway_config
  FOR ALL TO authenticated
  USING (public.current_app_role() = 'admin')
  WITH CHECK (public.current_app_role() = 'admin');

/* global process */
/**
 * Vercel Serverless Function: /api/send-sms
 * Proxies SMS dispatches and account status checks to Infobip SMS API.
 * Reads Infobip credentials from Vercel env vars OR Admin-only Supabase
 * `sms_gateway_config` table (using the caller's verified Admin JWT).
 * Zero API keys are stored in source control.
 */

function normalizePhNumber(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+639\d{9}$/.test(cleaned)) return '0' + cleaned.slice(3);
  if (/^639\d{9}$/.test(cleaned)) return '0' + cleaned.slice(2);
  if (/^09\d{9}$/.test(cleaned)) return cleaned;
  return '';
}

function toInfobipMsisdn(cleanPhNumber) {
  if (!cleanPhNumber) return '';
  return '63' + cleanPhNumber.slice(1);
}

function sanitizeGsmText(text) {
  if (!text || typeof text !== 'string') return '';
  // Strip emojis / non-ASCII surrogate pairs so SMS stays in GSM-7 (160 char = 1 credit)
  return text.replace(/[\u{10000}-\u{10FFFF}]/gu, '').trim();
}

function cleanHost(rawHost) {
  return String(rawHost || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

/**
 * Resolve Infobip credentials from Vercel env vars first, then fall back to
 * the Admin-only `sms_gateway_config` table in Supabase using the caller's JWT.
 */
async function resolveInfobipConfig(req) {
  const envKey = String(process.env.INFOBIP_API_KEY || '').trim();
  const envBase = cleanHost(process.env.INFOBIP_BASE_URL || '');
  const envSender = String(process.env.INFOBIP_SENDER || 'ServiceSMS').trim();

  if (envKey && envBase) {
    return { apiKey: envKey, baseUrl: envBase, sender: envSender, configError: null };
  }

  const supabaseUrl = cleanHost(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  );
  const supabaseAnonKey = String(
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  ).trim();

  const authHeader = String(req.headers.authorization || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      apiKey: '',
      baseUrl: '',
      sender: 'ServiceSMS',
      configError: 'Missing Supabase runtime configuration on Vercel.',
    };
  }

  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      apiKey: '',
      baseUrl: '',
      sender: 'ServiceSMS',
      configError: 'Admin authentication required to load SMS gateway configuration.',
    };
  }

  try {
    const cfgRes = await fetch(
      `https://${supabaseUrl}/rest/v1/sms_gateway_config?id=eq.1&select=base_url,api_key,sender_id`,
      {
        method: 'GET',
        headers: {
          apikey: supabaseAnonKey,
          Authorization: authHeader,
          Accept: 'application/json',
        },
      }
    );

    if (!cfgRes.ok) {
      const errBody = await cfgRes.text();
      if (cfgRes.status === 404 || /sms_gateway_config/i.test(errBody)) {
        return {
          apiKey: '',
          baseUrl: '',
          sender: 'ServiceSMS',
          needsMigration: true,
          configError:
            'Database migration 043_sms_gateway_config.sql has not been applied in Supabase yet.',
        };
      }
      return {
        apiKey: '',
        baseUrl: '',
        sender: 'ServiceSMS',
        configError: 'Unable to read SMS gateway config from Supabase.',
      };
    }

    const rows = await cfgRes.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.api_key || !row.base_url) {
      return {
        apiKey: '',
        baseUrl: '',
        sender: 'ServiceSMS',
        needsConfig: true,
        configError: null,
      };
    }

    return {
      apiKey: String(row.api_key).trim(),
      baseUrl: cleanHost(row.base_url),
      sender: String(row.sender_id || 'ServiceSMS').trim() || 'ServiceSMS',
      configError: null,
    };
  } catch (err) {
    return {
      apiKey: '',
      baseUrl: '',
      sender: 'ServiceSMS',
      configError: err.message || 'Failed to load Infobip credentials.',
    };
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const cfg = await resolveInfobipConfig(req);

  // ── GET: Infobip Account / Balance Check ──────────────────────────────────
  if (req.method === 'GET') {
    if (cfg.configError) {
      return res.status(200).json({
        ok: true,
        account: {
          account_id: 'setup',
          account_name: 'Infobip Setup Required',
          status: 'Pending',
          credit_balance: 'Not Configured',
          needsMigration: Boolean(cfg.needsMigration),
          notice: cfg.configError,
        },
      });
    }

    if (!cfg.apiKey || !cfg.baseUrl) {
      return res.status(200).json({
        ok: true,
        account: {
          account_id: 'unconfigured',
          account_name: 'Infobip Not Configured',
          status: 'Pending',
          credit_balance: 'Not Configured',
          needsConfig: true,
          notice: 'Save your Infobip API Key and Base URL below to activate live SMS.',
        },
      });
    }

    const hostPrefix = cfg.baseUrl.split('.')[0] || 'infobip';

    try {
      const response = await fetch(`https://${cfg.baseUrl}/account/1/balance`, {
        method: 'GET',
        headers: {
          Authorization: `App ${cfg.apiKey}`,
          Accept: 'application/json',
        },
      });

      const text = await response.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }

      if (response.status === 401) {
        return res.status(401).json({
          ok: false,
          error:
            data?.requestError?.serviceException?.text ||
            'Invalid or revoked Infobip API key. Update your key in SMS Gateway settings.',
        });
      }

      // Free-trial API keys scoped only to SMS send may return 403 on /account/1/balance;
      // treat that as Active SMS gateway since authentication succeeded.
      if (response.status === 403) {
        return res.status(200).json({
          ok: true,
          account: {
            account_id: hostPrefix,
            account_name: 'Infobip SMS Gateway',
            status: 'Active',
            credit_balance: 'Free Trial (15 SMS)',
          },
        });
      }

      if (!response.ok) {
        return res.status(response.status).json({
          ok: false,
          error:
            data?.requestError?.serviceException?.text ||
            text ||
            'Failed to retrieve Infobip account status.',
        });
      }

      const bal = typeof data?.balance === 'number' ? data.balance : null;
      const creditLabel =
        bal === null
          ? 'Free Trial'
          : bal === 0
          ? 'Free Trial ($0.00)'
          : `${bal} ${data?.currency || ''}`.trim();

      return res.status(200).json({
        ok: true,
        account: {
          account_id: hostPrefix,
          account_name: 'Infobip SMS Gateway',
          status: 'Active',
          credit_balance: creditLabel,
          raw: data,
        },
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err.message || 'Server error while checking Infobip gateway.',
      });
    }
  }

  // ── POST: Dispatch SMS via Infobip ────────────────────────────────────────
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch {
          body = {};
        }
      }
      body = body || {};

      const cleanNumber = normalizePhNumber(body.number);
      const cleanMessage = sanitizeGsmText(body.message);

      if (!cleanNumber) {
        return res.status(400).json({
          ok: false,
          error: 'Invalid Philippine mobile number format. Expected 09XXXXXXXXX.',
        });
      }

      if (!cleanMessage) {
        return res.status(400).json({
          ok: false,
          error: 'SMS message content cannot be empty.',
        });
      }

      if (!cfg.apiKey || !cfg.baseUrl) {
        return res.status(200).json({
          ok: true,
          delivered: false,
          simulated: true,
          number: cleanNumber,
          message: cleanMessage,
          gatewayStatus: 'Not Configured / Simulated',
          gatewayMessage:
            cfg.configError ||
            'Configure your Infobip API Key and Base URL in SMS Gateway settings to send live SMS.',
        });
      }

      const msisdn = toInfobipMsisdn(cleanNumber);
      const sender = body.sendername ? String(body.sendername) : cfg.sender;

      const response = await fetch(`https://${cfg.baseUrl}/sms/2/text/advanced`, {
        method: 'POST',
        headers: {
          Authorization: `App ${cfg.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          messages: [
            {
              from: sender,
              destinations: [{ to: msisdn }],
              text: cleanMessage,
            },
          ],
        }),
      });

      const rawText = await response.text();
      let parsed = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = rawText;
      }

      if (response.ok) {
        const firstMsg = Array.isArray(parsed?.messages) ? parsed.messages[0] : null;
        const msgStatus = firstMsg?.status || {};
        const isTrialBlocked =
          msgStatus.groupName === 'REJECTED' ||
          msgStatus.groupId === 5 ||
          msgStatus.id === 579 ||
          /demo|safelist|blacklist|not allowed/i.test(
            `${msgStatus.name || ''} ${msgStatus.description || ''}`
          );

        if (isTrialBlocked) {
          return res.status(200).json({
            ok: true,
            delivered: false,
            simulated: true,
            number: cleanNumber,
            message: cleanMessage,
            gatewayStatus: 'Trial Safelist / Simulated',
            gatewayMessage:
              msgStatus.description ||
              'Number not in Infobip Free Trial verified safelist.',
            gatewayResponse: parsed,
          });
        }

        return res.status(200).json({
          ok: true,
          delivered: true,
          simulated: false,
          number: cleanNumber,
          message: cleanMessage,
          gatewayStatus: 'Sent',
          gatewayMessage:
            msgStatus.description || 'Message queued at Infobip telco gateway.',
          gatewayResponse: parsed,
        });
      }

      const errText =
        parsed?.requestError?.serviceException?.text ||
        (typeof parsed === 'string' ? parsed : parsed?.message) ||
        rawText;

      const isPendingOrCredits =
        response.status === 402 ||
        response.status === 403 ||
        /credit|balance|quota|limit|demo|safelist|trial/i.test(errText);

      if (isPendingOrCredits) {
        return res.status(200).json({
          ok: true,
          delivered: false,
          simulated: true,
          number: cleanNumber,
          message: cleanMessage,
          gatewayStatus: 'Trial Limit / Simulated',
          gatewayMessage: errText,
        });
      }

      return res.status(response.status).json({
        ok: false,
        delivered: false,
        simulated: false,
        number: cleanNumber,
        error: errText || 'Infobip gateway error.',
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err.message || 'Internal error dispatching SMS.',
      });
    }
  }

  res.setHeader('Allow', ['GET', 'POST', 'OPTIONS']);
  return res.status(405).json({ ok: false, error: `Method ${req.method} not allowed.` });
}

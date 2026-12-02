/* global process */
/**
 * Vercel Serverless Function: /api/send-sms
 * Proxies SMS dispatches and status checks to either:
 *   - TextBee (Android SMS Gateway via local PH SIM — bypasses A2P sender blocks)
 *   - Infobip (Cloud SMS API)
 * Reads credentials from Vercel env vars OR Admin-only Supabase
 * `sms_gateway_config` table (using the caller's verified Admin JWT).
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

function toE164Ph(cleanPhNumber) {
  if (!cleanPhNumber) return '';
  return '+63' + cleanPhNumber.slice(1);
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
 * Resolve SMS gateway config from Vercel env vars first, then fall back to
 * the Admin-only `sms_gateway_config` table in Supabase using the caller's JWT.
 */
async function resolveGatewayConfig(req) {
  const envTextbeeKey = String(process.env.TEXTBEE_API_KEY || '').trim();
  const envTextbeeDevice = String(process.env.TEXTBEE_DEVICE_ID || '').trim();
  if (envTextbeeKey) {
    return {
      provider: 'textbee',
      apiKey: envTextbeeKey,
      baseUrl: envTextbeeDevice,
      sender: '',
      configError: null,
    };
  }

  const envInfobipKey = String(process.env.INFOBIP_API_KEY || '').trim();
  const envInfobipBase = cleanHost(process.env.INFOBIP_BASE_URL || '');
  const envInfobipSender = String(process.env.INFOBIP_SENDER || 'ServiceSMS').trim();
  if (envInfobipKey && envInfobipBase) {
    return {
      provider: 'infobip',
      apiKey: envInfobipKey,
      baseUrl: envInfobipBase,
      sender: envInfobipSender,
      configError: null,
    };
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
      provider: 'textbee',
      apiKey: '',
      baseUrl: '',
      sender: 'ServiceSMS',
      configError: 'Missing Supabase runtime configuration on Vercel.',
    };
  }

  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      provider: 'textbee',
      apiKey: '',
      baseUrl: '',
      sender: 'ServiceSMS',
      configError: 'Admin authentication required to load SMS gateway configuration.',
    };
  }

  try {
    const cfgRes = await fetch(
      `https://${supabaseUrl}/rest/v1/sms_gateway_config?id=eq.1&select=provider,base_url,api_key,sender_id`,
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
          provider: 'textbee',
          apiKey: '',
          baseUrl: '',
          sender: 'ServiceSMS',
          needsMigration: true,
          configError:
            'Database migration 043_sms_gateway_config.sql has not been applied in Supabase yet.',
        };
      }
      return {
        provider: 'textbee',
        apiKey: '',
        baseUrl: '',
        sender: 'ServiceSMS',
        configError: 'Unable to read SMS gateway config from Supabase.',
      };
    }

    const rows = await cfgRes.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    const provider = String(row?.provider || 'infobip').toLowerCase() === 'textbee'
      ? 'textbee'
      : 'infobip';

    if (!row || !row.api_key || (provider === 'infobip' && !row.base_url)) {
      return {
        provider,
        apiKey: '',
        baseUrl: '',
        sender: 'ServiceSMS',
        needsConfig: true,
        configError: null,
      };
    }

    return {
      provider,
      apiKey: String(row.api_key).trim(),
      baseUrl: provider === 'infobip' ? cleanHost(row.base_url) : String(row.base_url || '').trim(),
      sender: String(row.sender_id || 'ServiceSMS').trim() || 'ServiceSMS',
      configError: null,
    };
  } catch (err) {
    return {
      provider: 'textbee',
      apiKey: '',
      baseUrl: '',
      sender: 'ServiceSMS',
      configError: err.message || 'Failed to load SMS gateway credentials.',
    };
  }
}

async function handleTextbeeStatus(cfg, res) {
  const response = await fetch('https://api.textbee.dev/api/v1/gateway/devices', {
    method: 'GET',
    headers: {
      'x-api-key': cfg.apiKey,
      Accept: 'application/json',
    },
  });

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }

  if (response.status === 401 || response.status === 403) {
    return res.status(401).json({
      ok: false,
      error: data?.message || data?.error || 'Invalid or unauthorized TextBee API key.',
    });
  }

  if (!response.ok) {
    return res.status(response.status).json({
      ok: false,
      error: data?.message || data?.error || text || 'Unable to reach TextBee gateway.',
    });
  }

  const devices = Array.isArray(data?.data) ? data.data : [];
  const target = cfg.baseUrl
    ? devices.find((d) => String(d?._id) === cfg.baseUrl)
    : devices.find((d) => d?.enabled && d?.isDefault) ||
      devices.find((d) => d?.enabled) ||
      devices[0];

  if (!target) {
    return res.status(200).json({
      ok: true,
      account: {
        provider: 'textbee',
        account_id: 'no-device',
        account_name: 'TextBee (No Phone Linked)',
        status: 'Pending',
        credit_balance: 'Android SIM',
        notice: cfg.baseUrl
          ? `Device ID ${cfg.baseUrl} was not found in your TextBee account.`
          : 'No Android phone is linked yet. Install the TextBee app and scan your QR code at app.textbee.dev.',
      },
    });
  }

  const deviceLabel = [target.brand, target.model].filter(Boolean).join(' ').trim() || target.name || 'Android Phone';
  const shortId = String(target._id || '').slice(-6) || 'device';

  return res.status(200).json({
    ok: true,
    account: {
      provider: 'textbee',
      account_id: shortId,
      account_name: `TextBee — ${deviceLabel}`,
      status: target.enabled ? 'Active' : 'Pending',
      credit_balance: 'Local PH SIM',
      notice: target.enabled
        ? null
        : 'Linked Android device is currently disabled in the TextBee app/dashboard.',
    },
  });
}

async function handleTextbeeSend(cfg, cleanNumber, cleanMessage, res) {
  const e164 = toE164Ph(cleanNumber);
  const payload = {
    recipients: [e164],
    message: cleanMessage,
  };
  if (cfg.baseUrl) {
    payload.deviceId = cfg.baseUrl;
  }

  const response = await fetch('https://api.textbee.dev/api/v1/gateway/send-sms', {
    method: 'POST',
    headers: {
      'x-api-key': cfg.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const rawText = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = rawText;
  }

  if (response.ok) {
    return res.status(200).json({
      ok: true,
      delivered: true,
      simulated: false,
      number: cleanNumber,
      message: cleanMessage,
      gatewayStatus: 'Sent via Android SIM',
      gatewayMessage: 'Queued on your linked TextBee Android phone for local SIM delivery.',
      gatewayResponse: parsed,
    });
  }

  const errMsg =
    (typeof parsed === 'object' && (parsed?.message || parsed?.error)) ||
    rawText ||
    'TextBee gateway error.';

  return res.status(response.status).json({
    ok: false,
    delivered: false,
    simulated: false,
    number: cleanNumber,
    error: errMsg,
  });
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const cfg = await resolveGatewayConfig(req);

  // ── GET: Account / Device Status Check ─────────────────────────────────────
  if (req.method === 'GET') {
    if (cfg.configError) {
      return res.status(200).json({
        ok: true,
        account: {
          provider: cfg.provider,
          account_id: 'setup',
          account_name: 'SMS Gateway Setup Required',
          status: 'Pending',
          credit_balance: 'Not Configured',
          needsMigration: Boolean(cfg.needsMigration),
          notice: cfg.configError,
        },
      });
    }

    if (!cfg.apiKey || (cfg.provider === 'infobip' && !cfg.baseUrl)) {
      return res.status(200).json({
        ok: true,
        account: {
          provider: cfg.provider,
          account_id: 'unconfigured',
          account_name: 'SMS Gateway Not Configured',
          status: 'Pending',
          credit_balance: 'Not Configured',
          needsConfig: true,
          notice: 'Save your SMS Gateway credentials below to activate live SMS.',
        },
      });
    }

    try {
      if (cfg.provider === 'textbee') {
        return await handleTextbeeStatus(cfg, res);
      }

      const hostPrefix = cfg.baseUrl.split('.')[0] || 'infobip';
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

      if (response.status === 403) {
        return res.status(200).json({
          ok: true,
          account: {
            provider: 'infobip',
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
          provider: 'infobip',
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
        error: err.message || 'Server error while checking SMS gateway.',
      });
    }
  }

  // ── POST: Dispatch SMS ─────────────────────────────────────────────────────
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

      if (!cfg.apiKey || (cfg.provider === 'infobip' && !cfg.baseUrl)) {
        return res.status(200).json({
          ok: true,
          delivered: false,
          simulated: true,
          number: cleanNumber,
          message: cleanMessage,
          gatewayStatus: 'Not Configured / Simulated',
          gatewayMessage:
            cfg.configError ||
            'Configure your SMS Gateway credentials in SMS Gateway settings to send live SMS.',
        });
      }

      if (cfg.provider === 'textbee') {
        return await handleTextbeeSend(cfg, cleanNumber, cleanMessage, res);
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

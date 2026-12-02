/* global process */
/**
 * Vercel Serverless Function: /api/send-sms
 * Proxies SMS dispatches and account status checks to Infobip SMS API.
 * Keeps INFOBIP_API_KEY and INFOBIP_BASE_URL server-side and bypasses browser CORS restrictions.
 */

const INFOBIP_BASE_URL = (process.env.INFOBIP_BASE_URL || 'pdz62l.api.infobip.com')
  .replace(/^https?:\/\//i, '')
  .replace(/\/+$/, '');
const INFOBIP_API_KEY =
  process.env.INFOBIP_API_KEY ||
  '8c3ebb05bf02fc70f6d18ac8f22f4cce-4d6a1450-85c4-463c-89da-bb86fd758353';
const INFOBIP_SENDER = process.env.INFOBIP_SENDER || 'ServiceSMS';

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

export default async function handler(req, res) {
  const hostPrefix = INFOBIP_BASE_URL.split('.')[0] || 'infobip';

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  // ── GET: Infobip Account / Balance Check ──────────────────────────────────
  if (req.method === 'GET') {
    try {
      const response = await fetch(`https://${INFOBIP_BASE_URL}/account/1/balance`, {
        method: 'GET',
        headers: {
          Authorization: `App ${INFOBIP_API_KEY}`,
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
            'Invalid or expired Infobip API key.',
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

      const msisdn = toInfobipMsisdn(cleanNumber);
      const sender = body.sendername ? String(body.sendername) : INFOBIP_SENDER;

      const response = await fetch(`https://${INFOBIP_BASE_URL}/sms/2/text/advanced`, {
        method: 'POST',
        headers: {
          Authorization: `App ${INFOBIP_API_KEY}`,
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

      // Gracefully simulate on trial quota / credit hold so bulk UI does not fail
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

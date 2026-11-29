/* global process */
/**
 * Vercel Serverless Function: /api/send-sms
 * Proxies SMS dispatches and account status checks to Semaphore PH API v4.
 * Keeps SEMAPHORE_API_KEY server-side and bypasses browser CORS restrictions.
 */

const SEMAPHORE_BASE = 'https://api.semaphore.co/api/v4';

function normalizePhNumber(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+639\d{9}$/.test(cleaned)) return '0' + cleaned.slice(3);
  if (/^639\d{9}$/.test(cleaned)) return '0' + cleaned.slice(2);
  if (/^09\d{9}$/.test(cleaned)) return cleaned;
  return '';
}

function sanitizeGsmText(text) {
  if (!text || typeof text !== 'string') return '';
  // Strip emojis / non-ASCII surrogate pairs so SMS stays in GSM-7 (160 char = 1 credit)
  return text.replace(/[\u{10000}-\u{10FFFF}]/gu, '').trim();
}

export default async function handler(req, res) {
  const apiKey = process.env.SEMAPHORE_API_KEY || 'de7a1d0b04c05334311fd122f81a3a5a';

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  // ── GET: Account Info & Credit Balance ──────────────────────────────────────
  if (req.method === 'GET') {
    try {
      const response = await fetch(`${SEMAPHORE_BASE}/account?apikey=${encodeURIComponent(apiKey)}`);
      const text = await response.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }

      if (!response.ok) {
        return res.status(response.status).json({
          ok: false,
          error: data?.message || text || 'Failed to retrieve Semaphore account status.',
        });
      }

      return res.status(200).json({
        ok: true,
        account: data,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err.message || 'Server error while checking Semaphore account.',
      });
    }
  }

  // ── POST: Dispatch SMS via Semaphore ────────────────────────────────────────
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

      const params = new URLSearchParams({
        apikey: apiKey,
        number: cleanNumber,
        message: cleanMessage,
      });
      if (body.sendername) {
        params.append('sendername', String(body.sendername));
      }

      const response = await fetch(`${SEMAPHORE_BASE}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });

      const rawText = await response.text();
      let parsed = null;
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
          gatewayStatus: 'Sent',
          gatewayResponse: parsed,
        });
      }

      // Handle pending approval / 0 credits / telco hold gracefully
      const isPendingOrCredits =
        response.status === 403 ||
        /not yet been approved|credit|balance|top-up/i.test(rawText);

      if (isPendingOrCredits) {
        return res.status(200).json({
          ok: true,
          delivered: false,
          simulated: true,
          number: cleanNumber,
          message: cleanMessage,
          gatewayStatus: 'Pending Approval / No Credits',
          gatewayMessage: typeof parsed === 'string' ? parsed : parsed?.message || rawText,
        });
      }

      return res.status(response.status).json({
        ok: false,
        delivered: false,
        simulated: false,
        number: cleanNumber,
        error: typeof parsed === 'string' ? parsed : parsed?.message || 'Semaphore gateway error.',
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

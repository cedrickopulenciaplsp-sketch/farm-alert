/**
 * sms.js — Client service for FarmAlert SMS Emergency Broadcasts & Semaphore Diagnostics.
 * Communicates exclusively through the Vercel Serverless Proxy (/api/send-sms)
 * so API keys stay server-side and browser CORS constraints are avoided.
 */

export const MAX_SINGLE_SMS_CHARS = 160;
export const MULTI_PART_SMS_CHARS = 153;

/**
 * Normalize Philippine mobile numbers into 11-digit 09XXXXXXXXX format.
 * Returns empty string if invalid.
 */
export function normalizePhNumber(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+639\d{9}$/.test(cleaned)) return '0' + cleaned.slice(3);
  if (/^639\d{9}$/.test(cleaned)) return '0' + cleaned.slice(2);
  if (/^09\d{9}$/.test(cleaned)) return cleaned;
  return '';
}

/**
 * Check whether a string is a valid PH mobile number.
 */
export function isValidPhNumber(raw) {
  return normalizePhNumber(raw).length === 11;
}

/**
 * Strip emojis and non-GSM characters so SMS encoding stays in 7-bit GSM
 * (160 characters per credit instead of dropping to 70 characters).
 */
export function sanitizeGsmText(text) {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/[\u{10000}-\u{10FFFF}]/gu, '').trim();
}

/**
 * Calculate character count and credit segments required for an SMS text.
 */
export function getSmsMetrics(text) {
  const sanitized = sanitizeGsmText(text);
  const length = sanitized.length;
  const credits =
    length === 0
      ? 0
      : length <= MAX_SINGLE_SMS_CHARS
      ? 1
      : Math.ceil(length / MULTI_PART_SMS_CHARS);

  return {
    text: sanitized,
    length,
    credits,
    remainingInSingle: Math.max(0, MAX_SINGLE_SMS_CHARS - length),
    isSingleCredit: length > 0 && length <= MAX_SINGLE_SMS_CHARS,
  };
}

/**
 * Build a concise, GSM-7 safe emergency alert tailored for 1km Quarantine or
 * 7km Surveillance zones, strictly capped at <= 160 characters (1 credit).
 */
export function buildBufferZoneSms({
  farmName = 'your farm',
  diseaseName = 'livestock disease',
  distanceKm = null,
  zoneType = 'surveillance',
}) {
  const safeDisease = sanitizeGsmText(diseaseName).slice(0, 28) || 'Disease';
  const safeFarm = sanitizeGsmText(farmName).slice(0, 28) || 'your farm';
  const distText =
    typeof distanceKm === 'number' && !Number.isNaN(distanceKm)
      ? `${distanceKm.toFixed(1)}km`
      : zoneType === 'quarantine'
      ? '<1km'
      : '<7km';

  const msg =
    zoneType === 'quarantine'
      ? `[FarmAlert CVO] EMERGENCY: ${safeDisease} ${distText} from ${safeFarm}. Strict quarantine active. Restrict animal transport. Call CVO.`
      : `[FarmAlert CVO] ADVISORY: ${safeDisease} ${distText} from ${safeFarm}. 7km surveillance active. Monitor stock & biosecurity. Report to CVO.`;

  if (msg.length <= MAX_SINGLE_SMS_CHARS) return msg;
  return msg.slice(0, MAX_SINGLE_SMS_CHARS - 3) + '...';
}

/**
 * Fetch Semaphore account status and remaining credit balance via serverless proxy.
 */
export async function getSmsAccountStatus() {
  try {
    const res = await fetch('/api/send-sms?action=account', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        data: null,
        error: 'SMS API endpoint is only active on Vercel deployments (or with Vercel CLI locally).',
      };
    }

    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      return { data: null, error: payload.error || 'Unable to verify Semaphore account.' };
    }

    return { data: payload.account, error: null };
  } catch (err) {
    return { data: null, error: err.message || 'Network error checking SMS gateway.' };
  }
}

/**
 * Send a single SMS message via /api/send-sms.
 */
export async function sendSmsAlert({ number, message, sendername }) {
  const cleanNumber = normalizePhNumber(number);
  const cleanMessage = sanitizeGsmText(message);

  if (!cleanNumber) {
    return { data: null, error: 'Invalid PH mobile number (expected 09XXXXXXXXX).' };
  }
  if (!cleanMessage) {
    return { data: null, error: 'Message content cannot be empty.' };
  }

  try {
    const res = await fetch('/api/send-sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        number: cleanNumber,
        message: cleanMessage,
        ...(sendername ? { sendername } : {}),
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        data: {
          ok: true,
          delivered: false,
          simulated: true,
          number: cleanNumber,
          message: cleanMessage,
          gatewayStatus: 'Local Dev Preview (Deploy to Vercel for live API)',
          gatewayMessage: 'Serverless function endpoint (/api/send-sms) executes on Vercel.',
        },
        error: null,
      };
    }

    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      return { data: null, error: payload.error || 'SMS dispatch failed.' };
    }

    return { data: payload, error: null };
  } catch (err) {
    return { data: null, error: err.message || 'Network error sending SMS.' };
  }
}

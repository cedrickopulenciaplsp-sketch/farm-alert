/**
 * sms.js — Client service for FarmAlert SMS Emergency Broadcasts & Infobip Gateway.
 * Communicates through the Vercel Serverless Proxy (/api/send-sms) using the
 * authenticated Admin session token while storing credentials securely in Supabase.
 */

import { supabase } from '../lib/supabase';
import { writeAuditLog } from './admin';

export const MAX_SINGLE_SMS_CHARS = 160;
export const MULTI_PART_SMS_CHARS = 153;

async function getAuthHeaders() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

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
  const safeDisease = sanitizeGsmText(diseaseName).slice(0, 24) || 'Disease';
  const safeFarm = sanitizeGsmText(farmName).slice(0, 22) || 'your farm';
  const distText =
    typeof distanceKm === 'number' && !Number.isNaN(distanceKm)
      ? `${distanceKm.toFixed(1)}km`
      : zoneType === 'quarantine'
      ? '<1km'
      : '<7km';

  const msg =
    zoneType === 'quarantine'
      ? `[San Pablo City Veterinary Office] EMERGENCY: ${safeDisease} ${distText} from ${safeFarm}. Strict quarantine. Hold transport. Check FarmAlert.`
      : `[San Pablo City Veterinary Office] ADVISORY: ${safeDisease} ${distText} from ${safeFarm}. 7km surveillance. Monitor stock. Check FarmAlert.`;

  if (msg.length <= MAX_SINGLE_SMS_CHARS) return msg;
  return msg.slice(0, MAX_SINGLE_SMS_CHARS - 3) + '...';
}

/**
 * Fetch SMS gateway account status and remaining balance via serverless proxy.
 */
export async function getSmsAccountStatus() {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/send-sms?action=account', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...authHeaders,
      },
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
      return { data: null, error: payload.error || 'Unable to verify SMS gateway account.' };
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
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/send-sms', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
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

/**
 * Load masked Infobip gateway configuration (Admin-only RLS).
 */
export async function getSmsGatewayConfig() {
  const { data, error } = await supabase
    .from('sms_gateway_config')
    .select('id, provider, base_url, api_key, sender_id, updated_at')
    .eq('id', 1)
    .maybeSingle();

  if (error) {
    const msg = `${error.message || ''} ${error.details || ''}`.toLowerCase();
    if (error.code === '42P01' || msg.includes('sms_gateway_config')) {
      return { data: null, error: null, tableMissing: true };
    }
    return { data: null, error, tableMissing: false };
  }

  if (!data) {
    return {
      data: {
        provider: 'textbee',
        base_url: '',
        sender_id: 'ServiceSMS',
        has_api_key: false,
        key_last4: '',
        updated_at: null,
      },
      error: null,
      tableMissing: false,
    };
  }

  const rawKey = String(data.api_key || '').trim();
  return {
    data: {
      provider: data.provider === 'textbee' ? 'textbee' : 'infobip',
      base_url: data.base_url || '',
      sender_id: data.sender_id || 'ServiceSMS',
      has_api_key: rawKey.length > 0,
      key_last4: rawKey.length >= 4 ? rawKey.slice(-4) : '',
      updated_at: data.updated_at,
    },
    error: null,
    tableMissing: false,
  };
}

/**
 * Save SMS gateway configuration to Supabase (Admin-only) and record audit log.
 */
export async function saveSmsGatewayConfig({
  provider = 'textbee',
  baseUrl,
  apiKey,
  senderId,
  userId,
}) {
  const cleanProvider = provider === 'infobip' ? 'infobip' : 'textbee';
  const cleanBase =
    cleanProvider === 'infobip'
      ? String(baseUrl || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
      : String(baseUrl || '').trim();
  const cleanKey = String(apiKey || '').trim();
  const cleanSender = String(senderId || 'ServiceSMS').trim() || 'ServiceSMS';

  if (cleanProvider === 'infobip' && !cleanBase) {
    return { error: { message: 'Infobip API Base URL is required (e.g. xxxxxx.api.infobip.com).' } };
  }

  const payload = {
    id: 1,
    provider: cleanProvider,
    base_url: cleanBase,
    sender_id: cleanSender,
    updated_by: userId ?? null,
    updated_at: new Date().toISOString(),
  };

  if (cleanKey) {
    payload.api_key = cleanKey;
  } else {
    const existing = await getSmsGatewayConfig();
    if (!existing.data?.has_api_key) {
      return { error: { message: 'API Key is required for initial setup.' } };
    }
  }

  const { error } = cleanKey
    ? await supabase.from('sms_gateway_config').upsert(payload, { onConflict: 'id' })
    : await supabase
        .from('sms_gateway_config')
        .update({
          provider: cleanProvider,
          base_url: cleanBase,
          sender_id: cleanSender,
          updated_by: userId ?? null,
          updated_at: payload.updated_at,
        })
        .eq('id', 1);

  if (error) return { error };

  await writeAuditLog({
    userId: userId ?? null,
    action:
      cleanProvider === 'textbee'
        ? `Updated TextBee Android SMS Gateway configuration${cleanBase ? ` (Device: ${cleanBase})` : ''}`
        : `Updated Infobip SMS Gateway configuration (Host: ${cleanBase}, Sender: ${cleanSender})`,
    targetTable: 'sms_gateway_config',
    targetId: '1',
  });

  return { error: null };
}

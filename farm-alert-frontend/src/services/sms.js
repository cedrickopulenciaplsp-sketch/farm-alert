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
 * Restrict mobile input to valid PH numeric characters and length:
 * - '+63...' capped at 13 characters (+639XXXXXXXXX)
 * - '63...'  capped at 12 digits (639XXXXXXXXX)
 * - '09...'  capped at 11 digits (09XXXXXXXXX)
 */
export function sanitizePhPhoneInput(raw) {
  const cleaned = String(raw || '')
    .replace(/[^\d+]/g, '')
    .replace(/(?!^)\+/g, '');
  if (cleaned.startsWith('+')) return cleaned.slice(0, 13);
  if (cleaned.startsWith('63')) return cleaned.slice(0, 12);
  return cleaned.slice(0, 11);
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

export const SMS_DISPATCH_TABLE = 'sms_dispatch';

/**
 * Build a searchable lookup directory of registered farm and barangay focal numbers.
 */
export function buildContactDirectory(farms = [], barangays = []) {
  const list = [];
  for (const f of farms) {
    const phone = normalizePhNumber(f.contact_number || '');
    if (!phone) continue;
    list.push({
      key: `farm-${f.farm_id}`,
      farmId: f.farm_id,
      kind: 'farm',
      classification: 'Registered Farm',
      phone,
      label: `${f.farm_name} (Brgy. ${f.barangay_name || 'San Pablo'})`,
    });
  }
  for (const b of barangays) {
    const phone = normalizePhNumber(b.contact_number || '');
    if (!phone) continue;
    list.push({
      key: `brgy-${b.barangay_id}`,
      barangayId: b.barangay_id,
      kind: 'barangay',
      classification: 'Barangay Focal',
      phone,
      label: `${b.contact_person || 'Barangay Focal'} - Brgy. ${b.barangay_name}`,
    });
  }
  return list;
}

/**
 * Resolve a phone number against registered farm & barangay focal contacts.
 */
export function resolveRecipientContact(rawPhone, directory = []) {
  const phone = normalizePhNumber(rawPhone || '');
  if (!phone) return null;
  const matches = directory.filter((c) => c.phone === phone);
  if (matches.length === 0) return null;
  const farmMatches = matches.filter((m) => m.kind === 'farm');
  if (farmMatches.length > 0) {
    return {
      kind: 'farm',
      classification: 'Registered Farm',
      label: farmMatches.map((m) => m.label).join(', '),
    };
  }
  return matches[0];
}

export function formatRelativeSmsTime(isoString) {
  if (!isoString) return '';
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(isoString).toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function parseSmsDispatchRow(row) {
  let meta = {};
  if (row?.target_id) {
    try {
      meta = JSON.parse(row.target_id);
    } catch {
      meta = {};
    }
  }
  const createdAt = row?.created_at || null;
  const timestamp = createdAt
    ? new Date(createdAt).toLocaleString('en-PH', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return {
    id: row?.log_id ?? `${createdAt}-${Math.random()}`,
    createdAt,
    timestamp,
    sentBy: row?.users?.full_name || 'City Veterinarian (Admin)',
    number: meta.phone || '',
    classification: meta.classification || 'Unregistered',
    contactLabel: meta.contactLabel || '',
    status: meta.status || 'Sent',
    statusType: meta.statusType || 'success',
    detail: meta.detail || '',
    text: meta.text || row?.action || '',
    source: meta.source || 'sms_gateway',
    outbreakKey: meta.outbreakKey || null,
  };
}

/**
 * Record a single recipient SMS dispatch into shared Supabase audit_logs
 * so all Admins see sent history, classification, and duplicate indicators in real time.
 */
export async function logSmsDispatch({
  userId = null,
  number = '',
  classification = 'Unregistered',
  contactLabel = '',
  status = 'Sent via Telco',
  statusType = 'success',
  detail = '',
  messageText = '',
  source = 'sms_gateway',
  outbreakKey = null,
} = {}) {
  const shortAction = `SMS [${classification}] ${number} - ${status}`.slice(0, 150);
  const metadata = JSON.stringify({
    phone: number,
    classification,
    contactLabel,
    status,
    statusType,
    detail,
    text: String(messageText || '').slice(0, 480),
    source,
    outbreakKey,
  });

  return writeAuditLog({
    userId,
    action: shortAction,
    targetTable: SMS_DISPATCH_TABLE,
    targetId: metadata,
  });
}

/**
 * Fetch shared SMS dispatch history across all Admins from audit_logs.
 */
export async function getSmsDispatchHistory(limit = 100) {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('log_id, action, target_table, target_id, created_at, users(full_name)')
    .eq('target_table', SMS_DISPATCH_TABLE)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) return { data: [], error };
  const parsed = (data ?? []).map(parseSmsDispatchRow).filter((r) => Boolean(r.number));
  return { data: parsed, error: null };
}

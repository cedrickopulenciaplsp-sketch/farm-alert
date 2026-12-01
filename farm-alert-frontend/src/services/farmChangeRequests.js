import { supabase } from '../lib/supabase';
import { writeAuditLog } from './admin';

export const ALLOWED_CHANGE_FIELDS = [
  'farm_name',
  'owner_name',
  'contact_number',
  'head_count',
  'male_swine_population',
  'female_swine_population',
  'male_population',
  'female_population',
  'status',
];

const FIELD_LABELS = {
  farm_name: 'Farm Name',
  owner_name: 'Owner Name',
  contact_number: 'Contact Number',
  head_count: 'Total Head Count',
  male_swine_population: 'Male Swine',
  female_swine_population: 'Female Swine',
  male_population: 'Male Poultry',
  female_population: 'Female Poultry',
  status: 'Operational Status',
};

export function formatFieldValue(key, val) {
  if (val === null || val === undefined || val === '') return '—';
  if (key === 'status' && val === 'Active/Quarantine') return 'Active';
  return String(val);
}

/**
 * Build a normalized list of changed fields with human-readable labels and Before/After values.
 */
export function getChangeDiffItems(requestedChanges = {}, previousValues = {}) {
  return Object.keys(requestedChanges)
    .filter((k) => ALLOWED_CHANGE_FIELDS.includes(k))
    .map((key) => ({
      key,
      label: FIELD_LABELS[key] || key,
      from: formatFieldValue(key, previousValues?.[key]),
      to: formatFieldValue(key, requestedChanges[key]),
    }));
}

function summarizeChanges(requestedChanges = {}) {
  const keys = Object.keys(requestedChanges).filter((k) => ALLOWED_CHANGE_FIELDS.includes(k));
  if (keys.length === 0) return 'no fields';
  return keys.map((k) => FIELD_LABELS[k] || k).join(', ');
}

function isMissingTableError(error) {
  if (!error) return false;
  const msg = `${error.message || ''} ${error.details || ''}`.toLowerCase();
  return error.code === '42P01' || msg.includes('farm_profile_change_requests');
}

/**
 * Fetch profile change requests (scoped by optional farmId or status).
 * Joins farm metadata (`farms(farm_name, owner_name, barangays(barangay_name))`).
 */
export async function getFarmChangeRequests({ farmId = null, status = null } = {}) {
  let query = supabase
    .from('farm_profile_change_requests')
    .select(`
      request_id,
      farm_id,
      requested_by,
      requested_by_email,
      requested_changes,
      previous_values,
      reason,
      status,
      admin_notes,
      reviewed_by,
      reviewed_at,
      created_at,
      farms (
        farm_name,
        owner_name,
        barangays ( barangay_name )
      )
    `)
    .order('created_at', { ascending: false });

  if (farmId) query = query.eq('farm_id', farmId);
  if (status) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) {
    if (isMissingTableError(error)) {
      return { data: [], error: null, tableMissing: true };
    }
    return { data: null, error, tableMissing: false };
  }

  return { data: data ?? [], error: null, tableMissing: false };
}

/**
 * Submit a Farmer Profile Change Request (Pending Admin Approval) and log it to audit_logs.
 */
export async function submitFarmChangeRequest({
  farm,
  requestedChanges,
  reason,
  userId,
  userEmail,
}) {
  if (!farm?.farm_id) {
    return { data: null, error: { message: 'Missing linked farm holding.' } };
  }

  const sanitizedChanges = {};
  const previousValues = {};

  for (const key of ALLOWED_CHANGE_FIELDS) {
    if (!(key in (requestedChanges || {}))) continue;
    const nextVal = requestedChanges[key];
    const prevVal = farm[key] ?? null;
    const isEquivalentStatus =
      key === 'status' &&
      formatFieldValue('status', nextVal) === formatFieldValue('status', prevVal);
    if (!isEquivalentStatus && String(nextVal ?? '') !== String(prevVal ?? '')) {
      sanitizedChanges[key] = nextVal;
      previousValues[key] = prevVal;
    }
  }

  if (Object.keys(sanitizedChanges).length === 0) {
    return { data: null, error: { message: 'No fields were modified compared to current farm records.' } };
  }

  const cleanReason = (reason ?? '').trim();
  if (!cleanReason) {
    return { data: null, error: { message: 'Please provide a brief reason for your change request.' } };
  }

  const { data, error } = await supabase
    .from('farm_profile_change_requests')
    .insert({
      farm_id: farm.farm_id,
      requested_by: userId ?? null,
      requested_by_email: userEmail ?? null,
      requested_changes: sanitizedChanges,
      previous_values: previousValues,
      reason: cleanReason,
      status: 'Pending',
    })
    .select()
    .single();

  if (error) return { data: null, error };

  await writeAuditLog({
    userId: userId ?? null,
    action: `Submitted profile change request for '${farm.farm_name}' (${summarizeChanges(sanitizedChanges)}) — Reason: ${cleanReason}`,
    targetTable: 'farm_profile_change_requests',
    targetId: data?.request_id ?? farm.farm_id,
  });

  return { data, error: null };
}

/**
 * Approve a pending Farmer Profile Change Request (Admin only).
 * Applies whitelisted changes to `farms`, updates request status, and records audit logs.
 */
export async function approveFarmChangeRequest({ request, adminUserId, adminNotes = '' }) {
  if (!request?.request_id || !request?.farm_id) {
    return { error: { message: 'Invalid change request record.' } };
  }

  const farmPatch = {};
  for (const key of ALLOWED_CHANGE_FIELDS) {
    if (key in (request.requested_changes || {})) {
      farmPatch[key] = request.requested_changes[key];
    }
  }

  if (Object.keys(farmPatch).length === 0) {
    return { error: { message: 'Request contains no applicable farm fields.' } };
  }

  const { error: farmErr } = await supabase
    .from('farms')
    .update(farmPatch)
    .eq('farm_id', request.farm_id);

  if (farmErr) return { error: farmErr };

  const { error: reqErr } = await supabase
    .from('farm_profile_change_requests')
    .update({
      status: 'Approved',
      reviewed_by: adminUserId ?? null,
      reviewed_at: new Date().toISOString(),
      admin_notes: adminNotes?.trim() || null,
    })
    .eq('request_id', request.request_id);

  if (reqErr) return { error: reqErr };

  const farmName = request.farms?.farm_name || 'Unknown Farm';
  await writeAuditLog({
    userId: adminUserId ?? null,
    action: `Approved profile change request for '${farmName}' (${summarizeChanges(farmPatch)})`,
    targetTable: 'farm_profile_change_requests',
    targetId: request.request_id,
  });

  return { error: null };
}

/**
 * Reject a pending Farmer Profile Change Request (Admin only) and record in audit_logs.
 */
export async function rejectFarmChangeRequest({ request, adminUserId, adminNotes = '' }) {
  if (!request?.request_id) {
    return { error: { message: 'Invalid change request record.' } };
  }

  const cleanNote = adminNotes?.trim() || 'Declined by City Veterinarian.';
  const { error: reqErr } = await supabase
    .from('farm_profile_change_requests')
    .update({
      status: 'Rejected',
      reviewed_by: adminUserId ?? null,
      reviewed_at: new Date().toISOString(),
      admin_notes: cleanNote,
    })
    .eq('request_id', request.request_id);

  if (reqErr) return { error: reqErr };

  const farmName = request.farms?.farm_name || 'Unknown Farm';
  await writeAuditLog({
    userId: adminUserId ?? null,
    action: `Rejected profile change request for '${farmName}' (${summarizeChanges(request.requested_changes)}) — Note: ${cleanNote}`,
    targetTable: 'farm_profile_change_requests',
    targetId: request.request_id,
  });

  return { error: null };
}

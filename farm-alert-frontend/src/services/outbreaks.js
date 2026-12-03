import { supabase } from '../lib/supabase';

// ---------------------------------------------------------------------------
// outbreaks.js — Supabase API wrappers for the Outbreak Alerts domain
//
// All reads use the `v_outbreaks_enriched` view (defined in 004_views.sql) which
// already includes barangay_name, disease_name, and acknowledged_by_name.
// ---------------------------------------------------------------------------

const DIFF_DIAG_NOTE_REGEX = /\[Differential Diagnosis:\s*Presumptive\s+(.+?)\s*->\s*Confirmed\s+([^|\]]+?)(?:\s*\|\s*Ref:\s*([^\]]+?))?\]/i;
const DIFF_DIAG_AUDIT_REGEX = /^DiffDiag:\s*Suspected\s+(.+?)\s*->\s*Confirmed\s+([^[]+?)(?:\s*\[([^\]]+)\])?$/i;
const OUTCOME_AUDIT_REGEX = /^Outcome:\s*Died\s+(\d+)\s*\|\s*Saved\s+(\d+)(?:\s*\|\s*(.+))?$/i;
const OUTCOME_NOTE_REGEX = /\[Case Outcome:\s*Died\s+(\d+)\s*,\s*Saved\s+(\d+)(?:\s*\|\s*([^\]]+))?\]/i;

/**
 * Parse differential diagnosis metadata from a disease_reports.additional_notes string.
 */
export function parseDiffDiagFromNotes(notes) {
  if (!notes || typeof notes !== 'string') {
    return { hasDiffDiag: false, presumptiveDisease: null, confirmedDisease: null, labRef: null, cleanNotes: notes || '' };
  }
  const match = notes.match(DIFF_DIAG_NOTE_REGEX);
  if (!match) {
    return { hasDiffDiag: false, presumptiveDisease: null, confirmedDisease: null, labRef: null, cleanNotes: notes };
  }
  const presumptiveDisease = match[1]?.trim() || null;
  const confirmedDisease   = match[2]?.trim() || null;
  const labRef             = match[3]?.trim() || null;
  const cleanNotes         = notes.replace(DIFF_DIAG_NOTE_REGEX, '').trim();

  if (!presumptiveDisease || presumptiveDisease === confirmedDisease) {
    return { hasDiffDiag: false, presumptiveDisease: null, confirmedDisease: null, labRef: null, cleanNotes };
  }
  return {
    hasDiffDiag: true,
    presumptiveDisease,
    confirmedDisease,
    labRef,
    cleanNotes,
  };
}

/**
 * Build an updated additional_notes string embedding or clearing the Differential Diagnosis tag.
 */
export function formatDiffDiagNotes(existingNotes, presumptiveDisease, confirmedDisease, labRef) {
  const { cleanNotes } = parseDiffDiagFromNotes(existingNotes || '');
  if (!presumptiveDisease || presumptiveDisease === confirmedDisease) {
    return cleanNotes || null;
  }
  const refSegment = labRef && labRef.trim() ? ` | Ref: ${labRef.trim()}` : '';
  const tag = `[Differential Diagnosis: Presumptive ${presumptiveDisease} -> Confirmed ${confirmedDisease}${refSegment}]`;
  return cleanNotes ? `${tag}\n${cleanNotes}` : tag;
}

/**
 * Parse differential diagnosis metadata from an audit_logs.action string.
 */
export function parseDiffDiagAction(action) {
  if (!action || typeof action !== 'string') return null;
  const match = action.trim().match(DIFF_DIAG_AUDIT_REGEX);
  if (!match) return null;
  return {
    presumptiveDisease: match[1]?.trim() || null,
    confirmedDisease:   match[2]?.trim() || null,
    labRef:             match[3]?.trim() || null,
  };
}

/**
 * Parse final outcome metadata (died / saved / notes) from an audit_logs.action string.
 */
export function parseOutcomeAction(action) {
  if (!action || typeof action !== 'string') return null;
  const match = action.trim().match(OUTCOME_AUDIT_REGEX);
  if (!match) return null;
  return {
    died:  Number(match[1]),
    saved: Number(match[2]),
    notes: match[3]?.trim() || null,
  };
}

function formatOutcomeReportNotes(existingNotes, died, saved, notes) {
  const cleaned = (existingNotes || '').replace(OUTCOME_NOTE_REGEX, '').trim();
  const noteSeg = notes && notes.trim() ? ` | ${notes.trim()}` : '';
  const tag = `[Case Outcome: Died ${died}, Saved ${saved}${noteSeg}]`;
  return cleaned ? `${tag}\n${cleaned}` : tag;
}

/**
 * Fetch all outbreak alerts, with optional status filtering, enriched with
 * Differential Diagnosis history (presumptive vs confirmed disease) and farm livestock_type_id.
 *
 * @param {object}  options
 * @param {string}  [options.status]    - filter by status ('Active', 'Resolved')
 * @returns {Promise<{ data: Array, error: object|null }>}
 */
export async function getOutbreaks({ status = null } = {}) {
  let query = supabase
    .from('v_outbreaks_enriched')
    .select('*')
    .order('date_triggered', { ascending: false });

  if (status) {
    query = query.eq('status', status);
  }

  const [outbreaksRes, auditRes, farmsRes] = await Promise.all([
    query,
    supabase
      .from('audit_logs')
      .select('target_id, action, created_at')
      .eq('target_table', 'outbreak_alerts')
      .or('action.ilike.DiffDiag:%,action.ilike.Outcome:%')
      .order('created_at', { ascending: false }),
    supabase
      .from('farms')
      .select('farm_id, livestock_type_id, latitude, longitude, head_count'),
  ]);

  if (outbreaksRes.error || !outbreaksRes.data) {
    return { data: outbreaksRes.data, error: outbreaksRes.error };
  }

  // Map latest differential diagnosis and outcome logs per outbreak_id
  const diffMap = new Map();
  const outcomeMap = new Map();
  if (auditRes.data) {
    for (const log of auditRes.data) {
      if (!log.target_id) continue;
      if (!diffMap.has(log.target_id)) {
        const parsedDiff = parseDiffDiagAction(log.action);
        if (parsedDiff) diffMap.set(log.target_id, parsedDiff);
      }
      if (!outcomeMap.has(log.target_id)) {
        const parsedOutcome = parseOutcomeAction(log.action);
        if (parsedOutcome) outcomeMap.set(log.target_id, parsedOutcome);
      }
    }
  }

  // Map farm_id -> livestock_type_id, GPS coordinates, and head_count
  const farmMetaMap = new Map();
  if (farmsRes.data) {
    for (const f of farmsRes.data) {
      farmMetaMap.set(f.farm_id, {
        livestock_type_id: f.livestock_type_id,
        latitude:          f.latitude,
        longitude:         f.longitude,
        head_count:        f.head_count,
      });
    }
  }

  const enriched = outbreaksRes.data.map((o) => {
    const diff = diffMap.get(o.outbreak_id);
    const hasDiff = diff && diff.presumptiveDisease && diff.presumptiveDisease !== o.disease_name;
    const outcome = outcomeMap.get(o.outbreak_id);
    const farmMeta = o.farm_id ? farmMetaMap.get(o.farm_id) : null;
    return {
      ...o,
      presumptive_disease_name: hasDiff ? diff.presumptiveDisease : (o.presumptive_disease_name || null),
      lab_reference:            hasDiff ? (diff.labRef || null) : (o.lab_reference || null),
      final_mortalities:        o.final_mortalities ?? outcome?.died ?? null,
      animals_saved:            o.animals_saved ?? outcome?.saved ?? null,
      outcome_notes:            o.outcome_notes ?? outcome?.notes ?? null,
      farm_head_count:          o.farm_head_count ?? farmMeta?.head_count ?? null,
      livestock_type_id:        farmMeta?.livestock_type_id ?? null,
      latitude:                 o.latitude  ?? farmMeta?.latitude  ?? null,
      longitude:                o.longitude ?? farmMeta?.longitude ?? null,
    };
  });

  return { data: enriched, error: null };
}

/**
 * Fetch a single outbreak alert by its primary key.
 *
 * @param {string} id  - outbreak_id (UUID)
 * @returns {Promise<{ data: object|null, error: object|null }>}
 */
export async function getOutbreakById(id) {
  const { data, error } = await supabase
    .from('v_outbreaks_enriched')
    .select('*')
    .eq('outbreak_id', id)
    .single();

  return { data, error };
}

/**
 * Update an existing outbreak alert (e.g., acknowledging or resolving it).
 *
 * @param {string} id           - outbreak_id (UUID)
 * @param {object} outbreakData - partial object with fields to update
 * @returns {Promise<{ data: object|null, error: object|null }>}
 */
export async function updateOutbreak(id, outbreakData) {
  const { data, error } = await supabase
    .from('outbreak_alerts')
    .update(outbreakData)
    .eq('outbreak_id', id)
    .select()
    .single();

  return { data, error };
}

/**
 * Reclassify an incident's disease based on RADDL Differential Diagnosis while
 * preserving the original presumptive (suspected) disease in the case history.
 *
 * @param {object} params
 * @param {object} params.outbreak        - current enriched outbreak object
 * @param {string} params.newDiseaseId    - confirmed disease UUID
 * @param {string} params.newDiseaseName  - confirmed disease display name
 * @param {string} [params.labRef]        - optional RADDL lab reference number
 * @param {string} [params.userId]        - user_id performing the reclassification
 * @returns {Promise<{ data: object|null, error: object|null }>}
 */
export async function reclassifyOutbreakDisease({
  outbreak,
  newDiseaseId,
  newDiseaseName,
  labRef = '',
  userId = null,
}) {
  const presumptiveName = outbreak.presumptive_disease_name || outbreak.disease_name;
  const cleanRef = (labRef || '').trim();

  // 1. Update outbreak_alerts with the confirmed disease_id and mark lab_result = 'Positive'
  const { error: alertErr } = await supabase
    .from('outbreak_alerts')
    .update({
      disease_id: newDiseaseId,
      lab_result: 'Positive',
    })
    .eq('outbreak_id', outbreak.outbreak_id);

  if (alertErr) {
    return { data: null, error: alertErr };
  }

  // 2. Locate linked disease_reports row(s) and update disease_id + additional_notes
  let targetReports = [];
  if (outbreak.report_id) {
    const { data: repData } = await supabase
      .from('disease_reports')
      .select('report_id, additional_notes')
      .eq('report_id', outbreak.report_id);
    if (repData && repData.length > 0) targetReports = repData;
  }

  if (targetReports.length === 0 && outbreak.farm_id && outbreak.disease_id) {
    const { data: repData } = await supabase
      .from('disease_reports')
      .select('report_id, additional_notes')
      .eq('farm_id', outbreak.farm_id)
      .eq('disease_id', outbreak.disease_id)
      .neq('status', 'Resolved');
    if (repData && repData.length > 0) targetReports = repData;
  }

  for (const rep of targetReports) {
    const updatedNotes = formatDiffDiagNotes(
      rep.additional_notes,
      presumptiveName,
      newDiseaseName,
      cleanRef
    );
    await supabase
      .from('disease_reports')
      .update({
        disease_id:       newDiseaseId,
        additional_notes: updatedNotes,
      })
      .eq('report_id', rep.report_id);
  }

  // 3. Record structured Differential Diagnosis entry in audit_logs (capped <= 148 chars for VARCHAR(150))
  const refSuffix = cleanRef ? ` [${cleanRef.slice(0, 24)}]` : '';
  const actionStr = `DiffDiag: Suspected ${presumptiveName} -> Confirmed ${newDiseaseName}${refSuffix}`.slice(0, 148);

  await supabase.from('audit_logs').insert({
    user_id:      userId,
    action:       actionStr,
    target_table: 'outbreak_alerts',
    target_id:    String(outbreak.outbreak_id),
  });

  const isDiff = presumptiveName !== newDiseaseName;

  return {
    data: {
      disease_id:               newDiseaseId,
      disease_name:             newDiseaseName,
      lab_result:               'Positive',
      presumptive_disease_name: isDiff ? presumptiveName : null,
      lab_reference:            isDiff ? (cleanRef || null) : null,
    },
    error: null,
  };
}

/**
 * Resolve/close an incident or outbreak while recording the final outcome
 * (mortalities/culled, livestock saved/recovered, remarks, and optional herd deduction).
 *
 * Persists to `outbreak_alerts` outcome columns when Migration 045 is applied,
 * and always embeds structured records in `disease_reports.additional_notes` and
 * `audit_logs` so historical tallies work with zero downtime.
 */
export async function resolveOutbreakWithOutcome({
  outbreak,
  finalMortalities = 0,
  animalsSaved = 0,
  outcomeNotes = '',
  deductFromHerd = false,
  wasNegative = false,
  userId = null,
}) {
  const died  = Math.max(0, Number(finalMortalities) || 0);
  const saved = Math.max(0, Number(animalsSaved) || 0);
  const cleanNotes = (outcomeNotes || '').trim();

  // 1. Update outbreak_alerts (try extended outcome columns first; fallback if Migration 045 not yet applied)
  let { error: alertErr } = await supabase
    .from('outbreak_alerts')
    .update({
      status:            'Resolved',
      final_mortalities: died,
      animals_saved:     saved,
      outcome_notes:     cleanNotes || null,
      resolved_at:       new Date().toISOString(),
    })
    .eq('outbreak_id', outbreak.outbreak_id);

  if (alertErr && (alertErr.code === '42703' || alertErr.code === 'PGRST204' || /column|schema cache/i.test(alertErr.message || ''))) {
    const fallback = await supabase
      .from('outbreak_alerts')
      .update({ status: 'Resolved' })
      .eq('outbreak_id', outbreak.outbreak_id);
    alertErr = fallback.error;
  }

  if (alertErr) {
    return { data: null, error: alertErr };
  }

  // 2. Cascade resolution + outcome note onto linked disease_reports
  let targetReports = [];
  if (outbreak.report_id) {
    const { data: repData } = await supabase
      .from('disease_reports')
      .select('report_id, additional_notes')
      .eq('report_id', outbreak.report_id);
    if (repData?.length) targetReports = repData;
  }

  if (outbreak.farm_id && outbreak.disease_id) {
    const { data: openReps } = await supabase
      .from('disease_reports')
      .select('report_id, additional_notes')
      .eq('farm_id', outbreak.farm_id)
      .eq('disease_id', outbreak.disease_id)
      .neq('status', 'Resolved');
    if (openReps?.length) {
      const seen = new Set(targetReports.map((r) => r.report_id));
      for (const r of openReps) {
        if (!seen.has(r.report_id)) targetReports.push(r);
      }
    }
  }

  for (const rep of targetReports) {
    await supabase
      .from('disease_reports')
      .update({
        status:           'Resolved',
        additional_notes: formatOutcomeReportNotes(rep.additional_notes, died, saved, cleanNotes),
      })
      .eq('report_id', rep.report_id);
  }

  // 3. Optionally deduct final mortalities from the farm's head_count in Farm Registry
  let updatedHeadCount = outbreak.farm_head_count ?? null;
  if (deductFromHerd && outbreak.farm_id && died > 0) {
    const { data: farmRow } = await supabase
      .from('farms')
      .select('head_count')
      .eq('farm_id', outbreak.farm_id)
      .maybeSingle();
    if (farmRow && farmRow.head_count != null) {
      const nextCount = Math.max(0, Number(farmRow.head_count) - died);
      const { error: farmErr } = await supabase
        .from('farms')
        .update({ head_count: nextCount })
        .eq('farm_id', outbreak.farm_id);
      if (!farmErr) updatedHeadCount = nextCount;
    }
  }

  // 4. Write structured Outcome entry + executive audit entry in audit_logs
  const noteSuffix = cleanNotes ? ` | ${cleanNotes}` : '';
  const outcomeAction = `Outcome: Died ${died} | Saved ${saved}${noteSuffix}`.slice(0, 148);
  const summaryAction = (
    wasNegative
      ? `City Veterinarian closed case (lab cleared): ${outbreak.disease_name} at ${outbreak.farm_name || 'farm'} — Died: ${died}, Saved: ${saved}`
      : `City Veterinarian lifted quarantine and resolved outbreak: ${outbreak.disease_name} at ${outbreak.farm_name || 'farm'} — Died: ${died}, Saved: ${saved}`
  ).slice(0, 148);

  await supabase.from('audit_logs').insert([
    {
      user_id:      userId,
      action:       outcomeAction,
      target_table: 'outbreak_alerts',
      target_id:    String(outbreak.outbreak_id),
    },
    {
      user_id:      userId,
      action:       summaryAction,
      target_table: 'outbreak_alerts',
      target_id:    String(outbreak.outbreak_id),
    },
  ]);

  return {
    data: {
      status:            'Resolved',
      final_mortalities: died,
      animals_saved:     saved,
      outcome_notes:     cleanNotes || null,
      farm_head_count:   updatedHeadCount,
    },
    error: null,
  };
}

/**
 * Returns the count of currently Active outbreaks.
 * Used by the Sidebar badge — avoids fetching full records for a simple count.
 *
 * @returns {Promise<{ count: number, error: object|null }>}
 */
export async function getActiveOutbreakCount() {
  const { count, error } = await supabase
    .from('outbreak_alerts')
    .select('*', { count: 'exact', head: true })
    .neq('status', 'Resolved');

  return { count: count ?? 0, error };
}


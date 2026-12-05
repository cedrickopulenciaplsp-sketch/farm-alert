import { supabase } from '../lib/supabase';

// ---------------------------------------------------------------------------
// analytics.js — Supabase API wrappers for Analytics and Mapping views
// ---------------------------------------------------------------------------

/**
 * Fetch geospatial farm data for the Disease Map, enriched with outbreak lab_result
 * and barangay fallback coordinates (Task 5.4).
 */
export async function getMapFarms() {
  const [mapRes, alertsRes, linksRes, brgyRes, farmContactsRes] = await Promise.all([
    supabase.from('v_map_farms').select('*'),
    supabase
      .from('outbreak_alerts')
      .select('outbreak_id, farm_id, barangay_id, disease_id, status, lab_result, checkpoint_issued, blood_sample_taken_date, diseases ( disease_name, livestock_types ( type_name ) )')
      .neq('status', 'Resolved'),
    supabase.from('outbreak_farm_links').select('outbreak_id, farm_id'),
    supabase.from('barangays').select('barangay_name, latitude, longitude'),
    supabase.from('farms').select('farm_id, contact_number, head_count, facility_address'),
  ]);

  if (mapRes.error) return { data: null, error: mapRes.error };

  const alerts = alertsRes.data ?? [];
  const links  = linksRes.data ?? [];
  const brgyCoords = Object.fromEntries(
    (brgyRes.data ?? []).map((b) => [b.barangay_name, { lat: b.latitude, lng: b.longitude }])
  );
  const farmMetaById = Object.fromEntries(
    (farmContactsRes.data ?? []).map((f) => [
      f.farm_id,
      {
        contact_number: f.contact_number ?? null,
        head_count: f.head_count ?? null,
        facility_address: f.facility_address ?? null,
      },
    ])
  );

  const enriched = (mapRes.data ?? []).map((farm) => {
    // Check direct farm_id or linked via outbreak_farm_links
    const linkedAlertIds = new Set(links.filter(l => l.farm_id === farm.farm_id).map(l => l.outbreak_id));
    const farmAlert = alerts.find((a) => a.farm_id === farm.farm_id || linkedAlertIds.has(a.outbreak_id));
    const fallback  = brgyCoords[farm.barangay_name];
    const meta      = farmMetaById[farm.farm_id];
    const resolvedLat = farm.latitude  ?? fallback?.lat ?? null;
    const resolvedLng = farm.longitude ?? fallback?.lng ?? null;
    const matchesBarangayFallback =
      fallback?.lat != null &&
      fallback?.lng != null &&
      resolvedLat != null &&
      resolvedLng != null &&
      Math.abs(Number(resolvedLat) - Number(fallback.lat)) < 0.00015 &&
      Math.abs(Number(resolvedLng) - Number(fallback.lng)) < 0.00015;
    const isApproxLocation = farm.latitude == null || farm.longitude == null || matchesBarangayFallback;

    return {
      ...farm,
      contact_number:          meta?.contact_number ?? null,
      head_count:              meta?.head_count ?? null,
      facility_address:        meta?.facility_address ?? null,
      latitude:                resolvedLat,
      longitude:               resolvedLng,
      is_approximate_location: isApproxLocation,
      lab_result:              farmAlert?.lab_result ?? null,
      checkpoint_issued:       farmAlert?.checkpoint_issued ?? false,
      outbreak_status:         farmAlert?.status ?? null,
      latest_disease:          farmAlert?.diseases?.disease_name ?? farm.latest_disease ?? null,
      outbreak_livestock_type: farmAlert?.diseases?.livestock_types?.type_name ?? null,
    };
  });

  return { data: enriched, error: null };
}

/**
 * Fetch overall summary counts for the main Dashboard.
 */
export async function getDashboardSummary() {
  const [farmsRes, activeReportsRes, outbreaksRes, mortalitiesRes] = await Promise.all([
    supabase.from('farms').select('*', { count: 'exact', head: true }),
    supabase.from('disease_reports').select('*', { count: 'exact', head: true }).neq('status', 'Resolved'),
    supabase.from('outbreak_alerts').select('*', { count: 'exact', head: true }).neq('status', 'Resolved'),
    // Sum all mortalities from non-resolved reports
    supabase.from('disease_reports').select('mortalities').neq('status', 'Resolved'),
  ]);

  const totalMortalities = mortalitiesRes.data
    ? mortalitiesRes.data.reduce((sum, row) => sum + (row.mortalities || 0), 0)
    : 0;

  return {
    totalFarms: farmsRes.count || 0,
    activeReports: activeReportsRes.count || 0,
    activeOutbreaks: outbreaksRes.count || 0,
    totalMortalities,
    error: farmsRes.error || activeReportsRes.error || outbreaksRes.error || mortalitiesRes.error
  };
}

/**
 * Fetch the current count of active outbreak alerts.
 * Used by the Analytics page stat card.
 * @param {string} [barangayId] - Optional barangay UUID filter or 'all'
 */
export async function getActiveOutbreaks(barangayId = 'all') {
  let query = supabase
    .from('outbreak_alerts')
    .select('*', { count: 'exact', head: true })
    .neq('status', 'Resolved');
  if (barangayId && barangayId !== 'all') {
    query = query.eq('barangay_id', barangayId);
  }
  const { count, error } = await query;
  return { count: count || 0, error };
}

/**
 * Fetch enriched disease_reports for client-side analytics filtering.
 * @param {object} options
 * @param {string|null} options.since - ISO date string to filter from
 * @param {string|null} options.diseaseId - disease UUID to filter by
 */
export async function getFilteredReports({ since = null, diseaseId = null } = {}) {
  let query = supabase
    .from('v_reports_enriched')
    .select('report_id, date_reported, disease_id, disease_name, severity, barangay_name, created_at, mortalities, animals_affected');

  if (since) query = query.gte('date_reported', since);
  if (diseaseId) query = query.eq('disease_id', diseaseId);

  const { data, error } = await query.order('date_reported', { ascending: true });
  return { data, error };
}

// ---------------------------------------------------------------------------
// Helper — resolve a time-range string to an ISO from-date string
// ---------------------------------------------------------------------------
function getFromDate(timeRange) {
  const now = new Date();
  if (timeRange === '30d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  }
  if (timeRange === '6m') {
    const d = new Date(now);
    d.setMonth(d.getMonth() - 6);
    return d.toISOString().split('T')[0];
  }
  if (timeRange === 'ytd') {
    return `${now.getFullYear()}-01-01`;
  }
  return null; // 'all' — no filter
}

/**
 * Analytics: Monthly Case Trends
 * @param {string} timeRange - '30d' | '6m' | 'ytd' | 'all'
 * @param {string} livestockType - 'Swine' | 'Poultry' | 'Both' | 'all'
 * @param {string} barangayId - barangay UUID or 'all'
 */
export async function getMonthlyTrends(timeRange = 'ytd', livestockType = 'all', barangayId = 'all') {
  const fromDate = getFromDate(timeRange);
  const hasBrgy = Boolean(barangayId && barangayId !== 'all');

  let query = supabase
    .from('disease_reports')
    .select(`
      date_reported, animals_affected, mortalities,
      diseases!inner ( livestock_types!inner ( type_name ) )${hasBrgy ? ', farms!inner ( barangay_id )' : ''}
    `)
    .order('date_reported', { ascending: true });

  if (fromDate) query = query.gte('date_reported', fromDate);
  if (livestockType !== 'all') {
    query = query.eq('diseases.livestock_types.type_name', livestockType);
  }
  if (hasBrgy) {
    query = query.eq('farms.barangay_id', barangayId);
  }

  const { data, error } = await query;
  if (error) return { data: null, error };

  // Aggregate by month in JS
  const map = {};
  (data ?? []).forEach((r) => {
    const d = new Date(r.date_reported);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-PH', { month: 'short', year: 'numeric' });
    if (!map[key]) {
      map[key] = {
        report_month: key,
        month_label: label,
        total_reports: 0,
        total_animals_affected: 0,
        total_mortalities: 0,
      };
    }
    map[key].total_reports += 1;
    map[key].total_animals_affected += r.animals_affected ?? 0;
    map[key].total_mortalities += r.mortalities ?? 0;
  });

  const sorted = Object.values(map).sort((a, b) =>
    a.report_month.localeCompare(b.report_month)
  );
  return { data: sorted, error: null };
}

/**
 * Analytics: Case distribution by disease.
 * @param {object} filters
 * @param {string} [filters.livestockType] - 'Swine' | 'Poultry' | 'Both' | 'all'
 * @param {string} [filters.timeRange]    - '30d' | '6m' | 'ytd' | 'all'
 * @param {string} [filters.barangayId]   - barangay UUID or 'all'
 */
export async function getDiseaseBreakdown(filters = {}) {
  const { livestockType = 'all', timeRange = 'all', barangayId = 'all' } = filters;
  const fromDate = getFromDate(timeRange);
  const hasBrgy = Boolean(barangayId && barangayId !== 'all');

  // Fetch from base table with filters, aggregate client-side
  let query = supabase
    .from('disease_reports')
    .select(`
      disease_id,
      animals_affected,
      mortalities,
      diseases!inner ( disease_name, livestock_types!inner ( type_name ) )${hasBrgy ? ', farms!inner ( barangay_id )' : ''}
    `);

  if (fromDate) query = query.gte('date_reported', fromDate);
  if (livestockType !== 'all') {
    query = query.eq('diseases.livestock_types.type_name', livestockType);
  }
  if (hasBrgy) {
    query = query.eq('farms.barangay_id', barangayId);
  }

  const { data, error } = await query;
  if (error) return { data: null, error };

  const map = {};
  (data ?? []).forEach((r) => {
    const name = r.diseases?.disease_name ?? 'Unknown';
    const type = r.diseases?.livestock_types?.type_name ?? 'Unknown';
    if (!map[name]) {
      map[name] = { disease_name: name, livestock_type: type, total_reports: 0, total_animals_affected: 0, total_mortalities: 0 };
    }
    map[name].total_reports += 1;
    map[name].total_animals_affected += r.animals_affected ?? 0;
    map[name].total_mortalities += r.mortalities ?? 0;
  });

  const sorted = Object.values(map).sort((a, b) =>
    b.total_reports - a.total_reports ||
    (a.disease_name ?? '').localeCompare(b.disease_name ?? '')
  );
  return { data: sorted, error: null };
}

/**
 * Analytics: Disease density by barangay.
 * @param {object} filters
 * @param {string} [filters.timeRange]     - '30d' | '6m' | 'ytd' | 'all'
 * @param {string} [filters.livestockType] - 'Swine' | 'Poultry' | 'Both' | 'all'
 */
export async function getBarangayHotspots(filters = {}) {
  const { timeRange = 'all', livestockType = 'all' } = filters;
  const fromDate = getFromDate(timeRange);

  // If no filters at all, use the view directly
  if (!fromDate && livestockType === 'all') {
    const { data, error } = await supabase
      .from('v_analytics_by_barangay')
      .select('*')
      .order('total_reports', { ascending: false })
      .order('barangay_name', { ascending: true });
    if (error) return { data, error };
    const sorted = [...(data ?? [])]
      .filter((b) => (b.total_reports ?? 0) > 0)
      .sort((a, b) =>
        (b.total_reports ?? 0) - (a.total_reports ?? 0) ||
        (a.barangay_name ?? '').localeCompare(b.barangay_name ?? '')
      );
    return { data: sorted, error: null };
  }

  // Otherwise query base tables so we can filter by livestock type
  let query = supabase
    .from('disease_reports')
    .select(`
      report_id, animals_affected, mortalities,
      farms!inner ( barangay_id, barangays!inner ( barangay_name, classification ) ),
      diseases!inner ( livestock_types!inner ( type_name ) )
    `);

  if (fromDate) query = query.gte('date_reported', fromDate);
  if (livestockType !== 'all') {
    query = query.eq('diseases.livestock_types.type_name', livestockType);
  }

  const { data, error } = await query;
  if (error) return { data: null, error };

  const map = {};
  (data ?? []).forEach((r) => {
    const b = r.farms?.barangays;
    const key = r.farms?.barangay_id;
    if (!key) return;
    if (!map[key]) {
      map[key] = {
        barangay_id: key,
        barangay_name: b?.barangay_name ?? 'Unknown',
        classification: b?.classification ?? 0,
        total_reports: 0,
        total_animals_affected: 0,
        total_mortalities: 0,
      };
    }
    map[key].total_reports += 1;
    map[key].total_animals_affected += r.animals_affected ?? 0;
    map[key].total_mortalities += r.mortalities ?? 0;
  });

  const sorted = Object.values(map).sort((a, b) =>
    b.total_reports - a.total_reports ||
    (a.barangay_name ?? '').localeCompare(b.barangay_name ?? '')
  );
  return { data: sorted, error: null };
}

/**
 * Derive the Hotspot Barangay summary, handling ties at the top.
 * @param {Array} barangays
 * @returns {{ value: string, sub: string, title?: string, isTied: boolean }}
 */
export function getHotspotSummary(barangays = []) {
  const withCases = (barangays ?? []).filter((b) => (b?.total_reports ?? 0) > 0);
  if (withCases.length === 0) {
    return { value: '—', sub: 'No cases in period', title: undefined, isTied: false };
  }

  const maxCases = Math.max(...withCases.map((b) => b.total_reports ?? 0));
  const topList = withCases
    .filter((b) => (b.total_reports ?? 0) === maxCases)
    .sort((a, b) => (a.barangay_name ?? '').localeCompare(b.barangay_name ?? ''));
  const unit = maxCases === 1 ? 'case' : 'cases';
  const allNames = topList.map((b) => b.barangay_name).join(', ');

  if (topList.length === 1) {
    return {
      value: topList[0].barangay_name,
      sub: `${maxCases} ${unit} (highest in period)`,
      title: `${topList[0].barangay_name} (${maxCases} ${unit})`,
      isTied: false,
    };
  }

  if (topList.length === 2) {
    return {
      value: `${topList[0].barangay_name} & ${topList[1].barangay_name}`,
      sub: `Tied at ${maxCases} ${unit} each`,
      title: `${allNames} (${maxCases} ${unit} each)`,
      isTied: true,
    };
  }

  return {
    value: `${topList[0].barangay_name} +${topList.length - 1} more`,
    sub: `${topList.length} barangays tied at ${maxCases} ${unit}`,
    title: `${allNames} (${maxCases} ${unit} each)`,
    isTied: true,
  };
}

/**
 * Analytics: Severity breakdown.
 * @param {string} timeRange - '30d' | '6m' | 'ytd' | 'all'
 * @param {string} livestockType - 'Swine' | 'Poultry' | 'Both' | 'all'
 * @param {string} barangayId - barangay UUID or 'all'
 */
export async function getSeverityBreakdown(timeRange = 'all', livestockType = 'all', barangayId = 'all') {
  const fromDate = getFromDate(timeRange);
  const hasBrgy = Boolean(barangayId && barangayId !== 'all');

  // If no filters at all, use the view directly
  if (!fromDate && livestockType === 'all' && !hasBrgy) {
    const { data, error } = await supabase
      .from('v_analytics_by_severity')
      .select('*');
    return { data, error };
  }

  // Otherwise query base tables to support filters
  let query = supabase
    .from('disease_reports')
    .select(`
      severity, animals_affected, mortalities,
      diseases!inner ( livestock_types!inner ( type_name ) )${hasBrgy ? ', farms!inner ( barangay_id )' : ''}
    `);

  if (fromDate) query = query.gte('date_reported', fromDate);
  if (livestockType !== 'all') {
    query = query.eq('diseases.livestock_types.type_name', livestockType);
  }
  if (hasBrgy) {
    query = query.eq('farms.barangay_id', barangayId);
  }

  const { data, error } = await query;
  if (error) return { data: null, error };

  const ORDER = { Critical: 1, Severe: 2, Moderate: 3, Mild: 4 };
  const map = {};
  (data ?? []).forEach((r) => {
    const key = r.severity ?? 'Unknown';
    if (!map[key]) {
      map[key] = { severity: key, total_reports: 0, total_animals_affected: 0, total_mortalities: 0 };
    }
    map[key].total_reports += 1;
    map[key].total_animals_affected += r.animals_affected ?? 0;
    map[key].total_mortalities += r.mortalities ?? 0;
  });

  const sorted = Object.values(map).sort(
    (a, b) => (ORDER[a.severity] ?? 5) - (ORDER[b.severity] ?? 5)
  );
  return { data: sorted, error: null };
}

// ---------------------------------------------------------------------------
// Convenience: load all 4 datasets at once (used on initial page mount)
// ---------------------------------------------------------------------------
export async function getAllAnalytics(options = {}) {
  const { timeRange = 'ytd', livestockType = 'all', barangayId = 'all' } = options;

  const [monthly, disease, barangay, severity] = await Promise.all([
    getMonthlyTrends(timeRange, livestockType, barangayId),
    getDiseaseBreakdown({ livestockType, timeRange, barangayId }),
    getBarangayHotspots({ timeRange, livestockType }),
    getSeverityBreakdown(timeRange, livestockType, barangayId),
  ]);

  return { monthly, disease, barangay, severity };
}

/**
 * Analytics: Pest control interventions by pest type (from pest_control_logs).
 */
export async function getPestControlActivity() {
  const { data, error } = await supabase
    .from('pest_control_logs')
    .select('pest_type');
  if (error) return { data: null, error };

  // Aggregate client-side: count occurrences of each pest_type
  const map = {};
  (data ?? []).forEach(r => {
    const key = r.pest_type || 'Unknown';
    map[key] = (map[key] || 0) + 1;
  });
  const aggregated = Object.entries(map)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([pest_type, count]) => ({ pest_type, count }));
  return { data: aggregated, error: null };
}

/**
 * Analytics: Farm status distribution (Active / Inactive / Quarantine).
 */
export async function getFarmStatusBreakdown() {
  const { data, error } = await supabase
    .from('farms')
    .select('status');
  if (error) return { data: null, error };

  const map = {};
  (data ?? []).forEach(r => {
    map[r.status] = (map[r.status] || 0) + 1;
  });
  const result = Object.entries(map).map(([status, count]) => ({ status, count }));
  return { data: result, error: null };
}

/**
 * Analytics: Disease report status distribution (Active / Under Monitoring / Resolved).
 * @param {string} [barangayId] - Optional barangay UUID or 'all'
 */
export async function getReportStatusBreakdown(barangayId = 'all') {
  const hasBrgy = Boolean(barangayId && barangayId !== 'all');
  let query = supabase
    .from('disease_reports')
    .select(hasBrgy ? 'status, farms!inner ( barangay_id )' : 'status');
  if (hasBrgy) {
    query = query.eq('farms.barangay_id', barangayId);
  }
  const { data, error } = await query;
  if (error) return { data: null, error };

  const map = {};
  (data ?? []).forEach(r => {
    map[r.status] = (map[r.status] || 0) + 1;
  });
  const result = Object.entries(map).map(([status, count]) => ({ status, count }));
  return { data: result, error: null };
}

/**
 * Analytics: Pest control compliance distribution (Compliant / Non-Compliant).
 * @param {string} [barangayId] - Optional barangay UUID or 'all'
 */
export async function getComplianceBreakdown(barangayId = 'all') {
  const hasBrgy = Boolean(barangayId && barangayId !== 'all');
  let query = supabase
    .from('pest_compliance_logs')
    .select(hasBrgy ? 'farm_id, compliance_status, farms!inner ( barangay_id )' : 'farm_id, compliance_status')
    .order('evaluation_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (hasBrgy) {
    query = query.eq('farms.barangay_id', barangayId);
  }
  const { data, error } = await query;
  if (error) return { data: null, error };

  const seenFarms = new Set();
  const map = {};
  (data ?? []).forEach(r => {
    if (!r.farm_id || seenFarms.has(r.farm_id)) return;
    seenFarms.add(r.farm_id);
    const key = r.compliance_status || 'Unknown';
    map[key] = (map[key] || 0) + 1;
  });
  const result = Object.entries(map).map(([status, count]) => ({ status, count }));
  return { data: result, error: null };
}

/**
 * Fetch recent login events (timestamp + IP) from the public login_logs table.
 */
export async function getRecentLogins() {
  const { data, error } = await supabase
    .from('login_logs')
    .select('login_time, ip_address, device_info')
    .order('login_time', { ascending: false })
    .limit(10);
    
  if (error) {
    console.error("Error fetching login logs:", error);
    return { data: null, error };
  }
  return { data: data ?? [], error: null };
}

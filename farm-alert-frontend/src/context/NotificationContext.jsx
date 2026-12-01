import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { calculateHaversineDistanceKm } from '../utils/geo';
import { getFarmChangeRequests, getChangeDiffItems } from '../services/farmChangeRequests';

// ---------------------------------------------------------------------------
// NotificationContext — real-time alerts for outbreaks and critical reports
// Read state is persisted in localStorage to survive page refreshes.
// ---------------------------------------------------------------------------

const STORAGE_KEY = 'farmalert-read-notifications';
const REPORT_WINDOW_HOURS = 48;

const NotificationContext = createContext(null);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function getReadIds() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveReadIds(ids) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
}

function buildOutbreakNotification(outbreak) {
  return {
    id: `outbreak-${outbreak.outbreak_id}`,
    type: 'outbreak',
    severity: 'critical',
    title: `Outbreak Alert: ${outbreak.disease_name}`,
    message: `Active outbreak detected in ${outbreak.barangay_name}. ${outbreak.farms_affected_count ?? 0} farm(s) affected.`,
    timestamp: outbreak.date_triggered,
    link: '/outbreaks',
    raw: outbreak,
  };
}

function buildReportNotification(report) {
  const sev = report.severity?.toLowerCase();
  return {
    id: `report-${report.report_id}`,
    type: 'report',
    severity: sev,
    title: `${report.severity} Report: ${report.disease_name ?? 'Unknown Disease'}`,
    message: `A ${report.severity?.toLowerCase()} disease report was logged${report.barangay_name ? ` in ${report.barangay_name}` : ''}.`,
    timestamp: report.date_reported ?? report.created_at,
    link: '/reports',
    raw: report,
  };
}

function buildChangeRequestNotification(req) {
  const diffs = getChangeDiffItems(req.requested_changes, req.previous_values);
  const fieldsText = diffs.map((d) => d.label).join(', ') || 'farm profile';
  return {
    id: `change-req-${req.request_id}`,
    type: 'change_request',
    severity: 'severe',
    title: `Profile Update Request: ${req.farms?.farm_name || 'Farm Holding'}`,
    message: `${req.requested_by_email || 'Farmer'} requested changes (${fieldsText}). Click to review in Farms.`,
    timestamp: req.created_at,
    link: '/farms',
    raw: req,
  };
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------
export function NotificationProvider({ children }) {
  const { session, role, userFarmId, loading: authLoading } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [farmerBarangay, setFarmerBarangay] = useState(null);
  const [readIds, setReadIds] = useState(() => getReadIds());
  const notifRef = useRef(notifications);
  notifRef.current = notifications;

  // Scope notifications for farmer role to their own farm / barangay
  useEffect(() => {
    let active = true;
    if (!session || role !== 'farmer' || !userFarmId) {
      return () => { active = false; };
    }
    supabase
      .from('v_farms_enriched')
      .select('farm_id, barangay_id, barangay_name, latitude, longitude')
      .eq('farm_id', userFarmId)
      .single()
      .then(({ data }) => {
        if (active && data) {
          setFarmerBarangay({
            farm_id:       data.farm_id,
            barangay_id:   data.barangay_id,
            barangay_name: data.barangay_name,
            latitude:      data.latitude,
            longitude:     data.longitude,
          });
        }
      });
    return () => { active = false; };
  }, [session, role, userFarmId]);

  // ── Initial fetch — only run once auth session is ready ──────────────────
  const loadInitial = useCallback(async () => {
    if (!session) return; // Don't fetch without auth

    const windowStart = new Date(
      Date.now() - REPORT_WINDOW_HOURS * 60 * 60 * 1000
    ).toISOString();

    const [{ data: outbreaks, error: e1 }, { data: reports, error: e2 }, { data: farmCoords }, changeReqRes] =
      await Promise.all([
        // Active outbreaks — use the enriched view (has disease_name, barangay_name)
        supabase
          .from('v_outbreaks_enriched')
          .select('*')
          .neq('status', 'Resolved')
          .order('date_triggered', { ascending: false }),

        // Recent Severe/Critical reports — use enriched view (has disease_name, barangay_name)
        supabase
          .from('v_reports_enriched')
          .select('report_id, farm_id, disease_name, severity, date_reported, created_at, barangay_name')
          .in('severity', ['Severe', 'Critical'])
          .gte('created_at', windowStart)
          .order('created_at', { ascending: false })
          .limit(20),

        // Coordinates for proximity-based 1km / 7km farmer alerts
        supabase
          .from('farms')
          .select('farm_id, latitude, longitude'),

        // Pending farmer profile change requests (Admin only)
        role === 'admin'
          ? getFarmChangeRequests({ status: 'Pending' })
          : Promise.resolve({ data: [] }),
      ]);

    if (e1) console.error('[NotificationContext] outbreaks fetch error:', e1);
    if (e2) console.error('[NotificationContext] reports fetch error:', e2);

    const coordsMap = new Map();
    if (farmCoords) {
      for (const f of farmCoords) {
        coordsMap.set(f.farm_id, { latitude: f.latitude, longitude: f.longitude });
      }
    }

    const outbreaksWithCoords = (outbreaks ?? []).map((o) => {
      const coords = o.farm_id ? coordsMap.get(o.farm_id) : null;
      return {
        ...o,
        latitude:  o.latitude  ?? coords?.latitude  ?? null,
        longitude: o.longitude ?? coords?.longitude ?? null,
      };
    });

    const outbreakNotifs    = outbreaksWithCoords.map(buildOutbreakNotification);
    const reportNotifs      = (reports ?? []).map(buildReportNotification);
    const changeReqNotifs   = role === 'admin'
      ? (changeReqRes?.data ?? []).map(buildChangeRequestNotification)
      : [];

    // Merge and sort by timestamp descending
    const merged = [...outbreakNotifs, ...reportNotifs, ...changeReqNotifs].sort(
      (a, b) => new Date(b.timestamp) - new Date(a.timestamp)
    );

    setNotifications(merged);
  }, [session, role]);

  // Load once auth is ready
  useEffect(() => {
    if (!authLoading && session) {
      loadInitial();
    }
  }, [authLoading, session, loadInitial]);

  // ── Real-time: outbreak_alerts ────────────────────────────────────────────
  useEffect(() => {
    if (!session) return;

    const channel = supabase
      .channel('notif-outbreaks')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'outbreak_alerts' },
        async (payload) => {
          // Fetch enriched record from the view (raw table doesn't have disease_name etc.)
          const { data } = await supabase
            .from('v_outbreaks_enriched')
            .select('*')
            .eq('outbreak_id', payload.new.outbreak_id)
            .single();
          if (!data) return;
          let enrichedOutbreak = data;
          if (data.farm_id && (!data.latitude || !data.longitude)) {
            const { data: fCoords } = await supabase
              .from('farms')
              .select('latitude, longitude')
              .eq('farm_id', data.farm_id)
              .single();
            if (fCoords) {
              enrichedOutbreak = {
                ...data,
                latitude:  fCoords.latitude,
                longitude: fCoords.longitude,
              };
            }
          }
          const notif = buildOutbreakNotification(enrichedOutbreak);
          setNotifications(prev => {
            if (prev.some(n => n.id === notif.id)) return prev;
            return [notif, ...prev];
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'outbreak_alerts' },
        (payload) => {
          // Remove from notifications list when outbreak is no longer Active
          if (payload.new.status !== 'Active') {
            const removeId = `outbreak-${payload.new.outbreak_id}`;
            setNotifications(prev => prev.filter(n => n.id !== removeId));
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [session]);

  // ── Real-time: farm_profile_change_requests (Admin only) ──────────────────
  useEffect(() => {
    if (!session || role !== 'admin') return;

    const channel = supabase
      .channel('notif-farm-change-requests')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'farm_profile_change_requests' },
        async (payload) => {
          const { data } = await supabase
            .from('farm_profile_change_requests')
            .select('*, farms(farm_name)')
            .eq('request_id', payload.new.request_id)
            .single();
          const notif = buildChangeRequestNotification(data ?? payload.new);
          setNotifications(prev => {
            if (prev.some(n => n.id === notif.id)) return prev;
            return [notif, ...prev];
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'farm_profile_change_requests' },
        (payload) => {
          if (payload.new.status !== 'Pending') {
            const removeId = `change-req-${payload.new.request_id}`;
            setNotifications(prev => prev.filter(n => n.id !== removeId));
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [session, role]);

  // ── Real-time: disease_reports ────────────────────────────────────────────
  useEffect(() => {
    if (!session) return;

    const channel = supabase
      .channel('notif-reports')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'disease_reports' },
        async (payload) => {
          const sev = payload.new.severity;
          if (sev !== 'Severe' && sev !== 'Critical') return;

          // Fetch enriched record from v_reports_enriched (has disease_name, barangay_name)
          const { data } = await supabase
            .from('v_reports_enriched')
            .select('report_id, farm_id, disease_name, severity, date_reported, created_at, barangay_name')
            .eq('report_id', payload.new.report_id)
            .single();

          const notif = buildReportNotification(data ?? payload.new);
          setNotifications(prev => {
            if (prev.some(n => n.id === notif.id)) return prev;
            return [notif, ...prev];
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [session]);

  // ── Read state management ─────────────────────────────────────────────────
  const markAsRead = useCallback((id) => {
    setReadIds(prev => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveReadIds(next);
      return next;
    });
  }, []);

  const markAllAsRead = useCallback(() => {
    const allIds = notifRef.current.map(n => n.id);
    setReadIds(prev => {
      const next = [...new Set([...prev, ...allIds])];
      saveReadIds(next);
      return next;
    });
  }, []);

  const clearNotification = useCallback((id) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
    setReadIds(prev => {
      const next = prev.filter(rid => rid !== id);
      saveReadIds(next);
      return next;
    });
  }, []);

  // ── Derived values ────────────────────────────────────────────────────────
  const activeFarmerBrgy =
    role === 'farmer' && farmerBarangay?.farm_id === userFarmId
      ? farmerBarangay
      : null;

  const scopedNotifications = role === 'farmer'
    ? notifications
        .map((n) => {
          if (!userFarmId && !activeFarmerBrgy) return null;
          const matchesFarm = Boolean(n.raw?.farm_id && userFarmId && n.raw.farm_id === userFarmId);
          const matchesBrgy = Boolean(
            activeFarmerBrgy &&
            ((n.raw?.barangay_id && n.raw.barangay_id === activeFarmerBrgy.barangay_id) ||
              (n.raw?.barangay_name && n.raw.barangay_name === activeFarmerBrgy.barangay_name))
          );

          let proximityDist = null;
          if (
            n.type === 'outbreak' &&
            !matchesFarm &&
            activeFarmerBrgy?.latitude &&
            activeFarmerBrgy?.longitude &&
            n.raw?.latitude &&
            n.raw?.longitude
          ) {
            const dist = calculateHaversineDistanceKm(
              activeFarmerBrgy.latitude,
              activeFarmerBrgy.longitude,
              n.raw.latitude,
              n.raw.longitude
            );
            if (dist != null && dist <= 7.0) {
              proximityDist = dist;
            }
          }

          if (!matchesFarm && !matchesBrgy && proximityDist == null) return null;

          if (proximityDist != null) {
            const zoneLabel = proximityDist <= 1.0 ? '1 km Quarantine Zone' : '7 km Surveillance Zone';
            return {
              ...n,
              title: `${zoneLabel}: ${n.raw?.disease_name ?? 'Outbreak Alert'}`,
              message: `Located ${proximityDist.toFixed(2)} km from your farm in Brgy. ${n.raw?.barangay_name}. Follow CVO biosecurity protocols.`,
            };
          }

          return n;
        })
        .filter(Boolean)
    : notifications;

  const enriched = scopedNotifications.map(n => ({ ...n, read: readIds.includes(n.id) }));
  const unreadCount = enriched.filter(n => !n.read).length;

  const value = {
    notifications: enriched,
    unreadCount,
    markAsRead,
    markAllAsRead,
    clearNotification,
    refresh: loadInitial,
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------
export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used inside <NotificationProvider>');
  return ctx;
}

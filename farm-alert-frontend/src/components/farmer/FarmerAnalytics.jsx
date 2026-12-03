import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  ChartLineUp,
  Heartbeat,
  ClipboardText,
  ShieldCheck,
  MapPin,
  CaretDown,
  CaretUp,
} from '@phosphor-icons/react';
import { calculateHaversineDistanceKm } from '../../utils/geo';
import styles from './FarmerAnalytics.module.css';

function buildLastSixMonths() {
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-PH', { month: 'short' });
    months.push({ key, label, sick: 0, mortalities: 0, reports: 0 });
  }
  return months;
}

export default function FarmerAnalytics({
  farm,
  myReports = [],
  outbreaks = [],
  latestCompliance = null,
}) {
  const [expanded, setExpanded] = useState(true);

  const metrics = useMemo(() => {
    const headCount = Number(farm?.head_count) || 0;
    const totalSick = myReports.reduce((sum, r) => sum + (Number(r.animals_affected) || 0), 0);
    const totalMortalities = myReports.reduce((sum, r) => sum + (Number(r.mortalities) || 0), 0);
    const activeReports = myReports.filter((r) => r.status !== 'Resolved').length;
    const resolvedReports = myReports.length - activeReports;

    const healthyEstimated = headCount > 0 ? Math.max(0, headCount - totalMortalities) : null;
    const survivalRate =
      headCount > 0
        ? Math.max(0, Math.min(100, ((headCount - totalMortalities) / headCount) * 100)).toFixed(1)
        : null;

    // Monthly 6-month trend for this farmer's own reports
    const buckets = buildLastSixMonths();
    const bucketByKey = new Map(buckets.map((b) => [b.key, b]));
    for (const rep of myReports) {
      if (!rep.date_reported) continue;
      const dt = new Date(rep.date_reported);
      if (Number.isNaN(dt.getTime())) continue;
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const bucket = bucketByKey.get(key);
      if (bucket) {
        bucket.sick += Number(rep.animals_affected) || 0;
        bucket.mortalities += Number(rep.mortalities) || 0;
        bucket.reports += 1;
      }
    }
    const hasMonthlyActivity = buckets.some((b) => b.sick > 0 || b.mortalities > 0 || b.reports > 0);

    // Anonymized barangay + 7 km surveillance watch (excludes private farm names)
    const areaDiseaseMap = new Map();
    let activeAreaCount = 0;

    for (const o of outbreaks) {
      const sameBarangay =
        farm &&
        ((o.barangay_id != null && o.barangay_id === farm.barangay_id) ||
          (o.barangay_name && o.barangay_name === farm.barangay_name));

      const distKm =
        farm?.latitude != null && farm?.longitude != null && o.latitude != null && o.longitude != null
          ? calculateHaversineDistanceKm(farm.latitude, farm.longitude, o.latitude, o.longitude)
          : null;

      const inSevenKm = distKm != null && distKm <= 7;
      if (!sameBarangay && !inSevenKm) continue;

      const isActive = o.status !== 'Resolved' && o.lab_result !== 'Negative';
      if (isActive) activeAreaCount += 1;

      const diseaseName = o.disease_name || 'Unspecified Disease';
      const existing = areaDiseaseMap.get(diseaseName) ?? { disease: diseaseName, active: 0, archived: 0, total: 0 };
      if (isActive) existing.active += 1;
      else existing.archived += 1;
      existing.total += 1;
      areaDiseaseMap.set(diseaseName, existing);
    }

    const areaDiseases = Array.from(areaDiseaseMap.values())
      .sort((a, b) => b.active - a.active || b.total - a.total)
      .slice(0, 5);

    const physPass = Boolean(latestCompliance?.passed_physical_inspection);
    const docsPass = Boolean(latestCompliance?.passed_documentation);
    const bioStatus = latestCompliance?.compliance_status || latestCompliance?.status || 'Uninspected';
    const bioSub = latestCompliance
      ? `${[physPass ? 'Physical' : null, docsPass ? 'Docs' : null].filter(Boolean).join(' & ') || 'Needs action'}`
      : 'Awaiting CVO visit';

    return {
      headCount,
      totalSick,
      totalMortalities,
      activeReports,
      resolvedReports,
      healthyEstimated,
      survivalRate,
      monthlyData: buckets,
      hasMonthlyActivity,
      areaDiseases,
      activeAreaCount,
      bioStatus,
      bioSub,
    };
  }, [farm, myReports, outbreaks, latestCompliance]);

  if (!farm) return null;

  return (
    <section className={styles.panel} aria-label="Farm Health and Area Analytics">
      <div className={styles.panelHeader}>
        <div className={styles.panelTitleGroup}>
          <div className={styles.panelIcon}>
            <ChartLineUp size={16} weight="duotone" aria-hidden="true" />
          </div>
          <div>
            <h2 className={styles.panelTitle}>Farm Health &amp; Area Analytics</h2>
            <p className={styles.panelSub}>
              Personal herd metrics for {farm.farm_name} &amp; anonymized 7 km surveillance counts
            </p>
          </div>
        </div>

        <button
          type="button"
          id="farmer-analytics-toggle-btn"
          className={styles.toggleBtn}
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          {expanded ? 'Hide' : 'Show'}
          {expanded ? <CaretUp size={13} aria-hidden="true" /> : <CaretDown size={13} aria-hidden="true" />}
        </button>
      </div>

      {expanded && (
        <div className={styles.panelBody}>
          {/* 4-Tile KPI Summary Strip */}
          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span className={styles.kpiLabel}>Herd Survival Rate</span>
                <Heartbeat size={14} className={styles.kpiIconBrand} aria-hidden="true" />
              </div>
              <p className={styles.kpiValue}>
                {metrics.survivalRate != null ? `${metrics.survivalRate}%` : '—'}
              </p>
              <p className={styles.kpiSub}>
                {metrics.headCount > 0
                  ? `${metrics.healthyEstimated.toLocaleString()} / ${metrics.headCount.toLocaleString()} heads healthy`
                  : 'Head count not set'}
              </p>
            </div>

            <div className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span className={styles.kpiLabel}>Submitted Reports</span>
                <ClipboardText size={14} className={styles.kpiIconInfo} aria-hidden="true" />
              </div>
              <p className={styles.kpiValue}>{myReports.length}</p>
              <p className={styles.kpiSub}>
                {metrics.activeReports} active · {metrics.resolvedReports} resolved
              </p>
            </div>

            <div className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span className={styles.kpiLabel}>Biosecurity Status</span>
                <ShieldCheck size={14} className={styles.kpiIconBrand} aria-hidden="true" />
              </div>
              <p className={styles.kpiValueSm}>{metrics.bioStatus}</p>
              <p className={styles.kpiSub}>{metrics.bioSub}</p>
            </div>

            <div className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span className={styles.kpiLabel}>7 km / Brgy Watch</span>
                <MapPin
                  size={14}
                  className={metrics.activeAreaCount > 0 ? styles.kpiIconWarn : styles.kpiIconBrand}
                  aria-hidden="true"
                />
              </div>
              <p className={styles.kpiValue}>{metrics.activeAreaCount}</p>
              <p className={styles.kpiSub}>
                {metrics.activeAreaCount > 0
                  ? `Active alert${metrics.activeAreaCount === 1 ? '' : 's'} nearby`
                  : `Brgy. ${farm.barangay_name} clear`}
              </p>
            </div>
          </div>

          {/* 2-Column Responsive Chart Grid */}
          <div className={styles.chartsGrid}>
            {/* Chart 1: Personal Farm Health Timeline */}
            <div className={styles.chartCard}>
              <div className={styles.chartHeader}>
                <h3 className={styles.chartTitle}>My Farm Cases (Last 6 Months)</h3>
                <span className={styles.chartMeta}>
                  {metrics.totalSick} sick · {metrics.totalMortalities} mortalities total
                </span>
              </div>

              {!metrics.hasMonthlyActivity ? (
                <div className={styles.chartEmpty}>
                  <p className={styles.chartEmptyTitle}>No sick or mortality cases in the last 6 months</p>
                  <p className={styles.chartEmptySub}>
                    Monthly sick and mortality counts will appear here whenever reports are submitted.
                  </p>
                </div>
              ) : (
                <div className={styles.chartWrap}>
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={metrics.monthlyData} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '4px',
                          border: '1px solid var(--color-border)',
                          background: 'var(--color-surface)',
                          fontSize: 12,
                          boxShadow: 'none',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} iconSize={8} />
                      <Bar dataKey="sick" name="Sick Heads" fill="#d97706" radius={[3, 3, 0, 0]} maxBarSize={26} />
                      <Bar dataKey="mortalities" name="Mortalities" fill="#dc2626" radius={[3, 3, 0, 0]} maxBarSize={26} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Chart 2: Anonymized Barangay & 7 km Surveillance Disease Watch */}
            <div className={styles.chartCard}>
              <div className={styles.chartHeader}>
                <h3 className={styles.chartTitle}>Nearby Monitored Diseases</h3>
                <span className={styles.chartMeta}>
                  Brgy. {farm.barangay_name} &amp; 7 km zone (anonymized)
                </span>
              </div>

              {metrics.areaDiseases.length === 0 ? (
                <div className={styles.chartEmpty}>
                  <p className={styles.chartEmptyTitle}>No recorded cases in your barangay or 7 km buffer</p>
                  <p className={styles.chartEmptySub}>
                    Aggregated disease counts appear here without exposing private farm identities.
                  </p>
                </div>
              ) : (
                <div className={styles.chartWrap}>
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart
                      data={metrics.areaDiseases}
                      layout="vertical"
                      margin={{ top: 8, right: 16, bottom: 0, left: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--color-border)" />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="disease"
                        width={118}
                        tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '4px',
                          border: '1px solid var(--color-border)',
                          background: 'var(--color-surface)',
                          fontSize: 12,
                          boxShadow: 'none',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} iconSize={8} />
                      <Bar dataKey="active" name="Active" stackId="area" fill="#dc2626" radius={[0, 0, 0, 0]} barSize={16} />
                      <Bar dataKey="archived" name="Cleared / Past" stackId="area" fill="#1e6e47" radius={[0, 3, 3, 0]} barSize={16} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

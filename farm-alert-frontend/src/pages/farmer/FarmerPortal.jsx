import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Siren,
  ShieldCheck,
  ShieldWarning as ShieldAlert,
  Tractor,
  MapPin,
  CheckCircle as CheckCircle2,
  Flask,
  ClipboardText as ClipboardList,
  PencilSimple as Edit2,
  Phone,
  Clock,
  DeviceMobile,
  DownloadSimple,
  X,
} from '@phosphor-icons/react';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../hooks/useRealtime';
import { getFarms } from '../../services/farms';
import { getReports } from '../../services/reports';
import { getOutbreaks, parseDiffDiagFromNotes } from '../../services/outbreaks';
import { getComplianceLogs } from '../../services/compliance';
import { getFarmChangeRequests, getChangeDiffItems } from '../../services/farmChangeRequests';
import { getFarmExposure } from '../../utils/geo';
import Button from '../../components/shared/Button';
import Card from '../../components/shared/Card';
import Modal from '../../components/shared/Modal';
import LoadingSpinner from '../../components/shared/LoadingSpinner';
import ReportForm from '../../components/reports/ReportForm';
import ProfileChangeRequestModal from '../../components/farmer/ProfileChangeRequestModal';
import FarmerAnalytics from '../../components/farmer/FarmerAnalytics';
import styles from './FarmerPortal.module.css';

export default function FarmerPortal() {
  const { userFarmId } = useAuth();

  const [farms, setFarms]               = useState([]);
  const [selectedFarmId, setSelectedFarmId] = useState(userFarmId || '');
  const [reports, setReports]           = useState([]);
  const [outbreaks, setOutbreaks]       = useState([]);
  const [complianceLogs, setComplianceLogs] = useState([]);
  const [changeRequests, setChangeRequests] = useState([]);
  const [loading, setLoading]           = useState(true);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [changeModalOpen, setChangeModalOpen] = useState(false);
  const [activeTab, setActiveTab]             = useState('overview');
  const [installPrompt, setInstallPrompt]     = useState(() => window.__deferredPwaPrompt || null);
  const [isStandalone, setIsStandalone]       = useState(
    () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
  );
  const [installBannerDismissed, setInstallBannerDismissed] = useState(
    () => sessionStorage.getItem('farmalert_pwa_dismissed') === '1'
  );
  const isIosSafari = useMemo(() => {
    const ua = window.navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    return isIos && isSafari;
  }, []);

  useEffect(() => {
    const onInstallable = () => setInstallPrompt(window.__deferredPwaPrompt || null);
    const onInstalled = () => {
      setInstallPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('farmalert:pwa-installable', onInstallable);
    window.addEventListener('farmalert:pwa-installed', onInstalled);
    return () => {
      window.removeEventListener('farmalert:pwa-installable', onInstallable);
      window.removeEventListener('farmalert:pwa-installed', onInstalled);
    };
  }, []);

  async function handleInstallApp() {
    if (!installPrompt) return;
    installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(() => null);
    window.__deferredPwaPrompt = null;
    setInstallPrompt(null);
    if (choice?.outcome === 'accepted') {
      setIsStandalone(true);
    }
  }

  function dismissInstallBanner() {
    sessionStorage.setItem('farmalert_pwa_dismissed', '1');
    setInstallBannerDismissed(true);
  }

  const loadPortalData = useCallback(async () => {
    const [fRes, rRes, oRes, cRes, crRes] = await Promise.all([
      getFarms(),
      getReports(),
      getOutbreaks(),
      getComplianceLogs(),
      userFarmId ? getFarmChangeRequests({ farmId: userFarmId }) : Promise.resolve({ data: [] }),
    ]);

    // Data privacy: a registered farmer only ever sees their own linked holding.
    const allFarms = fRes.data ?? [];
    const farmList = userFarmId
      ? allFarms.filter((f) => f.farm_id === userFarmId)
      : [];
    setFarms(farmList);
    setReports(rRes.data ?? []);
    setOutbreaks(oRes.data ?? []);
    setComplianceLogs(cRes.data ?? []);
    setChangeRequests(crRes.data ?? []);

    setSelectedFarmId((prev) => {
      if (prev && farmList.some((f) => f.farm_id === prev)) return prev;
      if (userFarmId && farmList.some((f) => f.farm_id === userFarmId)) return userFarmId;
      return farmList[0]?.farm_id ?? '';
    });

    setLoading(false);
  }, [userFarmId]);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  // Live Realtime updates when Inspector/Admin updates blood sample, lab result, or resolves outbreak
  useRealtime('disease_reports', () => loadPortalData());
  useRealtime('outbreak_alerts', () => loadPortalData());
  useRealtime('farms',           () => loadPortalData());
  useRealtime('pest_compliance_logs', () => loadPortalData());
  useRealtime('farm_profile_change_requests', () => loadPortalData());

  // Auto-refresh when farmer switches back to the tab/window, plus periodic poll safety net
  useEffect(() => {
    const handleFocus = () => loadPortalData();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') loadPortalData();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    // 10s poll safety net to guarantee fresh state
    const interval = setInterval(() => {
      loadPortalData();
    }, 10000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, [loadPortalData]);

  const selectedFarm = useMemo(
    () => farms.find((f) => f.farm_id === selectedFarmId) ?? farms[0] ?? null,
    [farms, selectedFarmId]
  );

  // Reports belonging to this farmer's holding
  const myReports = useMemo(() => {
    if (!selectedFarm) return [];
    return reports.filter((r) => r.farm_id === selectedFarm.farm_id);
  }, [reports, selectedFarm]);

  const activeOutbreaks = useMemo(() => {
    return outbreaks.filter(
      (o) => o.status !== 'Resolved' && o.lab_result !== 'Negative'
    );
  }, [outbreaks]);

  const ownFarmOutbreaks = useMemo(() => {
    if (!selectedFarm) return [];
    return activeOutbreaks.filter((o) => o.farm_id === selectedFarm.farm_id);
  }, [activeOutbreaks, selectedFarm]);

  const farmExposure = useMemo(() => {
    if (!selectedFarm) return { zone: 'safe', minDistance: null, nearestOutbreak: null };
    return getFarmExposure(selectedFarm, activeOutbreaks);
  }, [selectedFarm, activeOutbreaks]);

  // Active outbreaks in the farmer's barangay (Task 4.5 fallback)
  const barangayOutbreaks = useMemo(() => {
    if (!selectedFarm) return [];
    return activeOutbreaks.filter(
      (o) =>
        o.barangay_id === selectedFarm.barangay_id ||
        o.barangay_name === selectedFarm.barangay_name
    );
  }, [activeOutbreaks, selectedFarm]);

  // Latest biosecurity compliance inspection for this farm (Task 4.2)
  const latestCompliance = useMemo(() => {
    if (!selectedFarm) return null;
    const farmLogs = complianceLogs.filter((c) => c.farm_id === selectedFarm.farm_id);
    return farmLogs[0] ?? null;
  }, [complianceLogs, selectedFarm]);

  function handleFarmChange(e) {
    setSelectedFarmId(e.target.value);
  }

  if (loading) {
    return (
      <div className={styles.page} style={{ alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <LoadingSpinner size={40} />
      </div>
    );
  }

  const bioStatus = latestCompliance?.compliance_status || latestCompliance?.status || 'Not Yet Inspected';
  const bioCls =
    bioStatus === 'Compliant'
      ? styles.bioCompliant
      : bioStatus === 'Non-Compliant'
      ? styles.bioNonCompliant
      : styles.bioPending;

  const hasActiveFarmIncident = Boolean(
    selectedFarm &&
    outbreaks.some(
      (o) =>
        o.status !== 'Resolved' &&
        o.lab_result !== 'Negative' &&
        o.farm_id === selectedFarm.farm_id
    )
  );
  const rawFarmStatus = selectedFarm?.status || 'Active';
  const holdingStatusLabel = hasActiveFarmIncident || rawFarmStatus === 'Quarantine'
    ? 'Under Quarantine'
    : rawFarmStatus === 'Active/Quarantine'
    ? 'Active'
    : rawFarmStatus;
  const holdingStatusColor =
    holdingStatusLabel === 'Under Quarantine'
      ? 'var(--color-danger)'
      : holdingStatusLabel === 'Active'
      ? 'var(--color-success)'
      : 'var(--color-text-primary)';

  return (
    <div className={`${styles.page} page-enter`}>
      {/* ── Hero Banner & Quick Report Button (Tasks 4.1 & 4.3) ──────────── */}
      <section className={styles.heroBanner}>
        <div className={styles.heroLeft}>
          <span className={styles.roleTag}>
            <Tractor size={13} weight="duotone" />
            Livestock Raiser Portal
          </span>
          <h1 className={styles.heroTitle}>
            {selectedFarm ? selectedFarm.farm_name : 'My Registered Farm'}
          </h1>
          <p className={styles.heroSub}>
            {selectedFarm
              ? `Owner: ${selectedFarm.owner_name} · Brgy. ${selectedFarm.barangay_name}, San Pablo City`
              : 'Direct CVO Disease Reporting & Barangay Biosecurity Advisory'}
          </p>
        </div>

        <div className={styles.heroActions}>
          {farms.length > 1 && (
            <select
              id="farmer-portal-farm-select"
              className={styles.farmSwitchSelect}
              value={selectedFarm?.farm_id || ''}
              onChange={handleFarmChange}
              aria-label="Select registered farm"
              title="Switch farm holding"
            >
              {farms.map((f) => (
                <option key={f.farm_id} value={f.farm_id}>
                  {f.farm_name} (Brgy. {f.barangay_name})
                </option>
              ))}
            </select>
          )}

          <button
            id="farmer-report-sick-animals-btn"
            type="button"
            className={styles.reportEmergencyBtn}
            disabled={!selectedFarm}
            onClick={() => setReportModalOpen(true)}
            style={!selectedFarm ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
            title={!selectedFarm ? 'No registered farm is linked to your account yet' : 'Report sick animals'}
          >
            <Siren size={18} weight="fill" aria-hidden="true" />
            + Report Sick Animals
          </button>
        </div>
      </section>

      {/* ── Installable Mobile App Prompt (Android PWA / iOS Home Screen) ── */}
      {!isStandalone && !installBannerDismissed && (installPrompt || isIosSafari) && (
        <div className={styles.installBanner} role="region" aria-label="Install FarmAlert Mobile App">
          <div className={styles.installBannerInfo}>
            <div className={styles.installBannerIcon}>
              <DeviceMobile size={18} weight="duotone" aria-hidden="true" />
            </div>
            <div>
              <p className={styles.installBannerTitle}>Install FarmAlert Mobile App</p>
              <p className={styles.installBannerSub}>
                {installPrompt
                  ? 'Add to your home screen for one-tap access to disease reporting and barangay alerts.'
                  : 'On iPhone/iPad: tap Share in Safari, then choose Add to Home Screen.'}
              </p>
            </div>
          </div>
          <div className={styles.installBannerActions}>
            {installPrompt && (
              <Button
                id="farmer-install-pwa-btn"
                variant="primary"
                size="sm"
                onClick={handleInstallApp}
              >
                <DownloadSimple size={14} aria-hidden="true" />
                Install App
              </Button>
            )}
            <button
              type="button"
              className={styles.installDismissBtn}
              onClick={dismissInstallBanner}
              aria-label="Dismiss install prompt"
              title="Dismiss"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ── Task 4.5: Localized GIS Buffer Zone & Barangay Advisory Card ──── */}
      {ownFarmOutbreaks.length > 0 ? (
        <div className={styles.advisoryAlert} role="alert">
          <ShieldAlert size={24} weight="duotone" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <h2 className={styles.advisoryTitle}>
              Active Disease Incident on Your Farm ({selectedFarm?.farm_name})
            </h2>
            <p className={styles.advisoryDesc}>
              Your farm holding currently has an active incident for{' '}
              <strong>
                {ownFarmOutbreaks.map((o) => o.disease_name).filter((v, i, a) => a.indexOf(v) === i).join(', ')}
              </strong>
              . A <strong>1 km Quarantine Zone</strong> and <strong>7 km Surveillance Zone</strong> are projected around your farm. Strictly prohibit animal movement in or out of the premises and coordinate with the assigned CVO Veterinary Inspector.
            </p>
          </div>
        </div>
      ) : farmExposure.zone === 'quarantine' ? (
        <div className={styles.advisoryAlert} role="alert">
          <ShieldAlert size={24} weight="duotone" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <h2 className={styles.advisoryTitle}>
              1 km Quarantine Zone Alert — Immediate Biosecurity Lockdown
            </h2>
            <p className={styles.advisoryDesc}>
              Your farm is located <strong>{farmExposure.minDistance?.toFixed(2)} km</strong> from an active{' '}
              <strong>{farmExposure.nearestOutbreak?.disease_name || 'disease'}</strong> incident in{' '}
              <strong>Brgy. {farmExposure.nearestOutbreak?.barangay_name}</strong> (inside the{' '}
              <strong>1 km Infected / Quarantine Zone</strong>). Strictly enforce animal movement lockdown, footbaths, and immediately report any fever or mortality using the red button above.
            </p>
          </div>
        </div>
      ) : farmExposure.zone === 'surveillance' ? (
        <div className={styles.advisoryWarning} role="alert">
          <ShieldAlert size={24} weight="duotone" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <h2 className={styles.advisoryTitle}>
              7 km Surveillance Zone Advisory — Elevated Monitoring
            </h2>
            <p className={styles.advisoryDesc}>
              Your farm is located <strong>{farmExposure.minDistance?.toFixed(2)} km</strong> from an active{' '}
              <strong>{farmExposure.nearestOutbreak?.disease_name || 'disease'}</strong> incident in{' '}
              <strong>Brgy. {farmExposure.nearestOutbreak?.barangay_name}</strong> (inside the{' '}
              <strong>7 km Surveillance Zone</strong>). Strictly enforce footbaths, restrict visitor and livestock transport, and immediately report any fever or mortality using the red button above.
            </p>
          </div>
        </div>
      ) : barangayOutbreaks.length > 0 ? (
        <div className={styles.advisoryAlert} role="alert">
          <ShieldAlert size={24} weight="duotone" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <h2 className={styles.advisoryTitle}>
              Active Disease Advisory in Barangay {selectedFarm?.barangay_name}
            </h2>
            <p className={styles.advisoryDesc}>
              The City Veterinary Office is currently monitoring{' '}
              <strong>
                {barangayOutbreaks.map((o) => o.disease_name).filter((v, i, a) => a.indexOf(v) === i).join(', ')}
              </strong>{' '}
              in <strong>Brgy. {selectedFarm?.barangay_name}</strong>. Strictly enforce footbaths, restrict visitor and livestock transport within the <strong>1km Quarantine / 7km Surveillance Zone</strong>, and immediately report any fever or mortality using the red button above.
            </p>
          </div>
        </div>
      ) : (
        <div className={styles.advisorySafe}>
          <CheckCircle2 size={22} weight="duotone" style={{ flexShrink: 0 }} />
          <div>
            <h2 className={styles.advisoryTitle}>
              No Active Disease Alerts in Barangay {selectedFarm?.barangay_name || 'Your Area'} or Nearby Buffer Zones
            </h2>
            <p className={styles.advisoryDesc}>
              Your farm is outside active 1 km Quarantine and 7 km Surveillance zones. Continue routine disinfection and biosecurity protocols.
            </p>
          </div>
        </div>
      )}

      {/* ── Main Content: Unlinked Notice OR Tabbed Overview / Farm Profile ─ */}
      {!selectedFarm ? (
        <Card>
          <Card.Body>
            <div style={{ textAlign: 'center', padding: '1.5rem 1rem', color: 'var(--color-text-muted)' }}>
              <Tractor size={32} style={{ margin: '0 auto 0.5rem', opacity: 0.6 }} />
              <p style={{ fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: 4 }}>
                No Registered Farm Linked Yet
              </p>
              <p style={{ fontSize: '0.85rem' }}>
                Please ask the San Pablo City Veterinary Office Admin to link your Google account to your registered farm in User Accounts.
              </p>
            </div>
          </Card.Body>
        </Card>
      ) : (
        <>
          <div className={styles.portalTabs} role="tablist" aria-label="Farmer portal sections">
            <button
              type="button"
              id="farmer-tab-overview"
              role="tab"
              aria-selected={activeTab === 'overview'}
              className={`${styles.portalTabBtn} ${activeTab === 'overview' ? styles.portalTabActive : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              Overview &amp; Analytics
              <span className={styles.portalTabCount}>{myReports.length}</span>
            </button>
            <button
              type="button"
              id="farmer-tab-profile"
              role="tab"
              aria-selected={activeTab === 'profile'}
              className={`${styles.portalTabBtn} ${activeTab === 'profile' ? styles.portalTabActive : ''}`}
              onClick={() => setActiveTab('profile')}
            >
              My Farm Profile
              {changeRequests.some((r) => r.status === 'Pending') && (
                <span className={styles.portalTabCountWarn}>Pending</span>
              )}
            </button>
          </div>

          {activeTab === 'overview' ? (
            <>
              {/* Analytics right at the top below the advisory & report button */}
              <FarmerAnalytics
                farm={selectedFarm}
                myReports={myReports}
                outbreaks={outbreaks}
                latestCompliance={latestCompliance}
              />

              {/* Live Disease Reports Tracker */}
              <Card>
                <Card.Header title={`My Submitted Disease Reports (${myReports.length})`} />
                <Card.Body>
                  {myReports.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--color-text-muted)' }}>
                      <ClipboardList size={32} style={{ margin: '0 auto 0.5rem', opacity: 0.6 }} />
                      <p style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: 4 }}>
                        No disease reports submitted for {selectedFarm?.farm_name}
                      </p>
                      <p style={{ fontSize: '0.85rem' }}>
                        If you notice sick animals or unusual mortalities, click <strong>+ Report Sick Animals</strong> above to alert CVO inspectors immediately.
                      </p>
                    </div>
                  ) : (
                    <div className={styles.trackerList}>
                      {myReports.map((report) => {
                        // Match corresponding outbreak alert for this farm + disease
                        const linkedAlert = outbreaks.find(
                          (o) =>
                            (o.report_id && o.report_id === report.report_id) ||
                            (o.farm_id === report.farm_id && o.disease_id === report.disease_id)
                        );

                        const isResolved     = report.status === 'Resolved' || linkedAlert?.status === 'Resolved' || linkedAlert?.lab_result === 'Negative';
                        const hasBloodSample = Boolean(linkedAlert?.blood_sample_taken_date) || linkedAlert?.status === 'Acknowledged' || isResolved;
                        const labResult      = linkedAlert?.lab_result || (isResolved ? 'Negative' : 'Pending');

                        const parsedDiff = parseDiffDiagFromNotes(report.additional_notes);
                        const presumptiveDisease =
                          parsedDiff.presumptiveDisease ||
                          (linkedAlert?.presumptive_disease_name && linkedAlert.presumptive_disease_name !== report.disease_name
                            ? linkedAlert.presumptive_disease_name
                            : null);
                        const labRef = parsedDiff.labRef || linkedAlert?.lab_reference || null;

                        const dateStr = report.date_reported
                          ? new Date(report.date_reported).toLocaleDateString('en-PH', {
                              year: 'numeric', month: 'short', day: 'numeric',
                            })
                          : '—';

                        return (
                          <div key={report.report_id} className={styles.trackerCard}>
                            <div className={styles.trackerHeader}>
                              <div>
                                <h3 className={styles.trackerDisease}>{report.disease_name}</h3>
                                {presumptiveDisease && presumptiveDisease !== report.disease_name && (
                                  <div style={{ fontSize: '0.775rem', color: 'var(--color-brand)', fontWeight: 600, marginTop: '2px' }}>
                                    RADDL Differential Diagnosis: Originally reported as Suspected {presumptiveDisease}
                                    {labRef ? ` (Ref: ${labRef})` : ''}
                                  </div>
                                )}
                                <span className={styles.trackerMeta}>
                                  Reported {dateStr} · <strong>{report.animals_affected ?? 0} sick</strong>
                                  {Number(report.mortalities) > 0 ? ` · ${report.mortalities} dead` : ''}
                                </span>
                              </div>
                              <span
                                className={`${styles.bioBadge} ${
                                  isResolved
                                    ? styles.bioCompliant
                                    : labResult === 'Positive'
                                    ? styles.bioNonCompliant
                                    : styles.bioPending
                                }`}
                              >
                                {isResolved
                                  ? 'Cleared / Resolved'
                                  : labResult === 'Positive'
                                  ? 'Confirmed Positive (Quarantine)'
                                  : hasBloodSample
                                  ? 'Inspector Dispatched / Lab Testing'
                                  : 'Received by CVO'}
                              </span>
                            </div>

                            {/* 4-Step Live Progress Stepper */}
                            <div className={styles.stepperGrid}>
                              {/* Step 1 */}
                              <div className={`${styles.stepBox} ${styles.stepDone}`}>
                                <span className={styles.stepNum}>Step 1</span>
                                <span className={styles.stepTitle}>Report Submitted</span>
                                <span className={styles.stepSub}>Received by CVO ({dateStr})</span>
                              </div>

                              {/* Step 2 */}
                              <div className={`${styles.stepBox} ${hasBloodSample ? styles.stepDone : styles.stepActive}`}>
                                <span className={styles.stepNum}>Step 2</span>
                                <span className={styles.stepTitle}>Blood Sampling</span>
                                <span className={styles.stepSub}>
                                  {linkedAlert?.blood_sample_taken_date
                                    ? `Sampled on ${linkedAlert.blood_sample_taken_date}`
                                    : hasBloodSample
                                    ? 'Inspector Acknowledged'
                                    : 'Awaiting Inspector Dispatch'}
                                </span>
                              </div>

                              {/* Step 3 */}
                              <div
                                className={`${styles.stepBox} ${
                                  labResult === 'Positive'
                                    ? styles.stepAlert
                                    : labResult === 'Negative'
                                    ? styles.stepDone
                                    : hasBloodSample
                                    ? styles.stepActive
                                    : ''
                                }`}
                              >
                                <span className={styles.stepNum}>Step 3</span>
                                <span className={styles.stepTitle}>
                                  <Flask size={13} style={{ display: 'inline', marginRight: 3 }} />
                                  Lab Result: {labResult}
                                </span>
                                <span className={styles.stepSub}>
                                  {labResult === 'Positive'
                                    ? '1km/7km Quarantine Active'
                                    : labResult === 'Negative'
                                    ? 'Negative — No Infection'
                                    : 'Laboratory analysis in progress'}
                                </span>
                              </div>

                              {/* Step 4 */}
                              <div className={`${styles.stepBox} ${isResolved ? styles.stepDone : ''}`}>
                                <span className={styles.stepNum}>Step 4</span>
                                <span className={styles.stepTitle}>
                                  {isResolved ? 'Resolved & Cleared' : 'Final Resolution'}
                                </span>
                                <span className={styles.stepSub}>
                                  {isResolved
                                    ? 'Alert lifted by City Veterinarian'
                                    : 'Pending City Veterinarian clearance'}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card.Body>
              </Card>
            </>
          ) : (
            /* Separate My Farm Profile & Biosecurity Tab */
            <div className={styles.topGrid}>
              <Card>
                <Card.Header title="My Farm Profile">
                  <Button
                    id="farmer-request-update-btn"
                    variant="secondary"
                    size="sm"
                    onClick={() => setChangeModalOpen(true)}
                  >
                    <Edit2 size={14} weight="duotone" />
                    Request Update
                  </Button>
                </Card.Header>
                <Card.Body>
                  <div className={styles.dossierGrid}>
                    <div className={styles.dossierItem}>
                      <span className={styles.dossierLabel}>Farm Name</span>
                      <span className={styles.dossierValue}>{selectedFarm.farm_name}</span>
                    </div>
                    <div className={styles.dossierItem}>
                      <span className={styles.dossierLabel}>Barangay</span>
                      <span className={styles.dossierValue}>
                        <MapPin size={13} style={{ display: 'inline', marginRight: 4, color: 'var(--color-brand)' }} />
                        {selectedFarm.barangay_name}
                      </span>
                    </div>
                    <div className={styles.dossierItem}>
                      <span className={styles.dossierLabel}>Livestock Raised</span>
                      <span className={styles.dossierValue}>{selectedFarm.livestock_type_name || 'Livestock'}</span>
                    </div>
                    <div className={styles.dossierItem}>
                      <span className={styles.dossierLabel}>Registered Head Count</span>
                      <span className={styles.dossierValue}>{selectedFarm.head_count ?? 0} heads</span>
                    </div>
                    <div className={styles.dossierItem} style={{ gridColumn: '1 / -1' }}>
                      <span className={styles.dossierLabel}>Registered Mobile (SMS Alerts)</span>
                      <span className={styles.dossierValue}>
                        <Phone size={13} style={{ display: 'inline', marginRight: 4, color: 'var(--color-brand)' }} />
                        {selectedFarm.contact_number || 'Not registered — click Request Update to add'}
                      </span>
                    </div>
                  </div>

                  {changeRequests.length > 0 && (
                    <div className={styles.changeReqListBox}>
                      <div className={styles.changeReqHeader}>
                        <Clock size={14} weight="duotone" />
                        <span>Profile Change Requests ({changeRequests.length})</span>
                      </div>
                      <ul className={styles.changeReqList}>
                        {changeRequests.slice(0, 3).map((req) => {
                          const diffs = getChangeDiffItems(req.requested_changes, req.previous_values);
                          const statusCls =
                            req.status === 'Approved'
                              ? styles.bioCompliant
                              : req.status === 'Rejected'
                              ? styles.bioNonCompliant
                              : styles.bioPending;
                          return (
                            <li key={req.request_id} className={styles.changeReqItem}>
                              <div className={styles.changeReqTop}>
                                <span className={`${styles.changeReqBadge} ${statusCls}`}>
                                  {req.status}
                                </span>
                                <span className={styles.changeReqDate}>
                                  {new Date(req.created_at).toLocaleDateString('en-PH', {
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric',
                                  })}
                                </span>
                              </div>
                              <p className={styles.changeReqDiff}>
                                {diffs.map((d) => `${d.label}: ${d.from} -> ${d.to}`).join(' | ')}
                              </p>
                              <p className={styles.changeReqReason}>Reason: {req.reason}</p>
                              {req.admin_notes && (
                                <p className={styles.changeReqAdminNote}>CVO Note: {req.admin_notes}</p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </Card.Body>
              </Card>

              <Card>
                <Card.Header title="Biosecurity & Quarantine Status" />
                <Card.Body className={styles.bioStatusBox}>
                  <div>
                    <span className={`${styles.bioBadge} ${bioCls}`}>
                      <ShieldCheck size={16} weight="duotone" />
                      Biosecurity: {bioStatus}
                    </span>
                    <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: '0.6rem', lineHeight: 1.5 }}>
                      {latestCompliance?.notes
                        ? `Latest CVO Inspector Note: "${latestCompliance.notes}"`
                        : 'Regularly maintain perimeter fencing, footbaths, and visitor logbooks as required by the San Pablo City Veterinary Office.'}
                    </p>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', borderTop: '1px solid var(--color-border)', paddingTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span>Holding Status:</span>
                    <strong style={{ color: holdingStatusColor }}>{holdingStatusLabel}</strong>
                  </div>
                </Card.Body>
              </Card>
            </div>
          )}
        </>
      )}

      {/* ── Task 4.3: Report Sick Animals Modal ──────────────────────────── */}
      <Modal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        title={`Report Sick Animals — ${selectedFarm?.farm_name || 'My Farm'}`}
        size="lg"
      >
        <ReportForm
          prefilledFarmId={selectedFarm?.farm_id || ''}
          onSuccess={() => {
            setReportModalOpen(false);
            loadPortalData();
          }}
          onCancel={() => setReportModalOpen(false)}
        />
      </Modal>
      {/* ── Profile Change Request Modal ────────────────────────────────── */}
      {changeModalOpen && selectedFarm && (
        <ProfileChangeRequestModal
          isOpen={changeModalOpen}
          onClose={() => setChangeModalOpen(false)}
          farm={selectedFarm}
          hasActiveIncident={hasActiveFarmIncident}
          onSubmitted={() => {
            setChangeModalOpen(false);
            loadPortalData();
          }}
        />
      )}
    </div>
  );
}

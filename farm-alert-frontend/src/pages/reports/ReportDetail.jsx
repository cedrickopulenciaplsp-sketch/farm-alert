import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CaretRight,
  Bug,
  MapPin,
  User,
  Users,
  Skull,
  Calendar,
  ClipboardText as ClipboardList,
  WarningCircle as AlertCircle,
  ArrowsClockwise as RefreshCw,
  CheckCircle as CheckCircle2,
  Heartbeat as Activity,
  Clock,
  Flask,
  ShieldCheck,
} from '@phosphor-icons/react';
import { getReportById } from '../../services/reports';
import { parseDiffDiagFromNotes } from '../../services/outbreaks';
import Button from '../../components/shared/Button';
import Card from '../../components/shared/Card';
import LoadingSpinner from '../../components/shared/LoadingSpinner';
import styles from './ReportDetail.module.css';

// ---------------------------------------------------------------------------
// Severity colour map
// ---------------------------------------------------------------------------
const SEVERITY_COLORS = {
  Low:      { bg: 'var(--badge-mild-bg)',  color: 'var(--badge-mild-text)'  },
  Medium:   { bg: 'var(--badge-mod-bg)',   color: 'var(--badge-mod-text)'   },
  High:     { bg: 'var(--badge-sev-bg)',   color: 'var(--badge-sev-text)'   },
  Critical: { bg: 'var(--badge-crit-bg)',  color: 'var(--badge-crit-text)'  },
};

// ---------------------------------------------------------------------------
// Severity badge
// ---------------------------------------------------------------------------
function SeverityBadge({ severity }) {
  const p = SEVERITY_COLORS[severity] ?? { bg: 'var(--badge-default-bg)', color: 'var(--badge-default-text)' };
  return (
    <span className={styles.severityBadge} style={{ background: p.bg, color: p.color }}>
      <span className={styles.badgeDot} style={{ background: p.color }} aria-hidden="true" />
      {severity}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------
const STATUS_META = {
  Active:             { icon: Activity,      cls: 'statusActive'   },
  Resolved:           { icon: CheckCircle2,  cls: 'statusResolved' },
  'Under Monitoring': { icon: Clock,         cls: 'statusMonitor'  },
};

function StatusBadge({ status }) {
  const meta = STATUS_META[status] ?? { icon: Activity, cls: 'statusActive' };
  const Icon = meta.icon;
  return (
    <span className={`${styles.statusBadge} ${styles[meta.cls]}`}>
      <Icon size={12} aria-hidden="true" />
      {status}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Info row — label + value pair used inside the detail grid
// ---------------------------------------------------------------------------
function InfoRow({ icon: Icon, label, children }) {
  return (
    <div className={styles.infoRow}>
      <div className={styles.infoLabel}>
        <Icon size={14} className={styles.infoIcon} aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className={styles.infoValue}>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ReportDetail — main page
// ---------------------------------------------------------------------------
export default function ReportDetail() {
  const { id }     = useParams();
  const navigate   = useNavigate();

  const [report,      setReport]      = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState(null);

  // ── Load report ───────────────────────────────────────────────────────────
  async function loadReport() {
    setLoading(true);
    setError(null);
    const { data, error: fetchError } = await getReportById(id);
    if (fetchError) setError(fetchError.message);
    else            setReport(data);
    setLoading(false);
  }

  useEffect(() => { loadReport(); }, [id]); // eslint-disable-line

  // ── Format date ───────────────────────────────────────────────────────────
  function fmtDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-PH', {
      year: 'numeric', month: 'long', day: 'numeric',
    });
  }

  // ── Render states ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className={styles.page}>
        <div className={styles.loadingWrapper}>
          <LoadingSpinner size={40} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.page}>
        <div className={styles.errorWrapper}>
          <AlertCircle size={24} className={styles.errorIcon} />
          <p className={styles.errorText}>{error}</p>
          <Button id="retry-report-detail-btn" variant="ghost" size="sm" onClick={loadReport}>
            <RefreshCw size={14} /> Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!report) return null;

  const isResolved = report.status === 'Resolved';
  const diffDiag   = parseDiffDiagFromNotes(report.additional_notes);

  // ── Full render ───────────────────────────────────────────────────────────
  return (
    <div className={styles.page}>

      {/* ── Back nav ───────────────────────────────────────────────────────── */}
      <div className={styles.backNav}>
        <button
          id="back-to-reports-btn"
          className={styles.backBtn}
          onClick={() => navigate('/reports')}
          aria-label="Back to Disease Reports"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Disease Reports
        </button>
      </div>

      {/* ── Page header ────────────────────────────────────────────────────── */}
      <header className={styles.pageHeader}>
        <div className={styles.titleGroup}>
          <div className={styles.reportIconWrap}>
            <Bug size={18} aria-hidden="true" />
          </div>
          <div>
            <h1 className={styles.pageTitle}>{report.disease_name}</h1>
            <p className={styles.pageSubtitle}>{report.farm_name}</p>
          </div>
        </div>
        <StatusBadge status={report.status} />
      </header>

      {/* ── Differential Diagnosis Banner (if reclassified by RADDL) ──────── */}
      {diffDiag.hasDiffDiag && (
        <div className={styles.diffDiagBanner}>
          <Flask size={16} aria-hidden="true" className={styles.diffDiagIcon} />
          <div className={styles.diffDiagContent}>
            <span className={styles.diffDiagTitle}>RADDL Differential Diagnosis Reclassification</span>
            <span className={styles.diffDiagDesc}>
              Initial Presumptive Report: <strong>{diffDiag.presumptiveDisease}</strong>
              {' -> '}Definitive Confirmed Pathogen: <strong>{report.disease_name}</strong>
              {diffDiag.labRef ? ` (RADDL Ref: ${diffDiag.labRef})` : ''}
            </span>
          </div>
        </div>
      )}

      {/* ── Main grid ──────────────────────────────────────────────────────── */}
      <div className={styles.grid}>

        {/* ── Left — report info ─────────────────────────────────────────── */}
        <div className={styles.leftColumn}>
          <Card className={styles.infoCard}>
            <Card.Header title="Report Information" className={styles.cardHeader} />
            <Card.Body className={styles.infoBody}>
              <InfoRow icon={Bug} label={diffDiag.hasDiffDiag ? 'Confirmed Disease' : 'Disease'}>
                <span className={styles.valueText}>{report.disease_name}</span>
              </InfoRow>
              {diffDiag.hasDiffDiag && (
                <InfoRow icon={Flask} label="Initial Presumptive">
                  <span className={styles.valueText}>
                    {diffDiag.presumptiveDisease}
                    {diffDiag.labRef ? ` (Ref: ${diffDiag.labRef})` : ''}
                  </span>
                </InfoRow>
              )}
              <InfoRow icon={MapPin} label="Farm">
                <div>
                  <span className={styles.valueText}>{report.farm_name}</span>
                  <span className={styles.valueSub}>{report.owner_name}</span>
                </div>
              </InfoRow>
              <InfoRow icon={MapPin} label="Barangay">
                <span className={styles.valueText}>{report.barangay_name}</span>
              </InfoRow>
              <InfoRow icon={Users} label="Animals Affected">
                <span className={styles.valueText}>
                  {report.animals_affected ?? report.cases ?? 0} heads sick
                </span>
              </InfoRow>
              <InfoRow icon={Skull} label="Mortalities">
                <span
                  className={styles.valueText}
                  style={Number(report.mortalities) > 0 ? { color: 'var(--color-danger)', fontWeight: 700 } : undefined}
                >
                  {report.mortalities ?? 0} heads dead
                </span>
              </InfoRow>
              <InfoRow icon={Calendar} label="Date Reported">
                <span className={styles.valueText}>{fmtDate(report.date_reported)}</span>
              </InfoRow>
              <InfoRow icon={User} label="Encoded By">
                <span className={styles.valueText}>{report.encoded_by_name ?? '—'}</span>
              </InfoRow>
              <InfoRow icon={Clock} label="Submitted At">
                <span className={styles.valueText}>{fmtDate(report.created_at)}</span>
              </InfoRow>
            </Card.Body>
          </Card>

          {/* Clinical notes */}
          {diffDiag.cleanNotes && (
            <Card className={styles.notesCard}>
              <Card.Header className={styles.cardHeader}>
                <div className={styles.cardHeaderInner}>
                  <ClipboardList size={15} className={styles.headerIcon} aria-hidden="true" />
                  <span>Clinical Notes</span>
                </div>
              </Card.Header>
              <Card.Body>
                <p className={styles.clinicalNotes}>{diffDiag.cleanNotes}</p>
              </Card.Body>
            </Card>
          )}
        </div>

        {/* ── Right — Field Response Protocol (DA-BAI SOP) ────────────────── */}
        <div className={styles.rightColumn}>
          <Card className={styles.statusCard}>
            <Card.Header title="Field Response Protocol (DA-BAI SOP)" className={styles.cardHeader} />
            <Card.Body className={styles.statusBody}>
              {isResolved ? (
                <>
                  <div
                    className={styles.statusBtnResolved}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.6rem',
                      padding: '0.75rem 0.875rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid hsl(145, 55%, 50%)',
                      fontSize: 'var(--text-sm)',
                      lineHeight: 1.5,
                    }}
                  >
                    <CheckCircle2 size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      This disease report has been officially cleared and resolved through the City Veterinary Office Field Response Protocol.
                    </span>
                  </div>
                  <Button
                    id="view-case-archive-btn"
                    variant="secondary"
                    onClick={() => navigate('/outbreaks')}
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    <span>View Case Archive in Incident Response</span>
                    <CaretRight size={14} aria-hidden="true" />
                  </Button>
                </>
              ) : (
                <>
                  <p className={styles.statusHelp}>
                    In accordance with DA-BAI surveillance standards, disease case resolution requires field inspector dispatch, RADDL laboratory verification, and executive quarantine clearance.
                  </p>
                  <Button
                    id="manage-in-incident-response-btn"
                    variant="primary"
                    onClick={() => navigate('/outbreaks')}
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    <ShieldCheck size={15} aria-hidden="true" />
                    <span>Manage in Incident Response</span>
                    <CaretRight size={14} aria-hidden="true" />
                  </Button>
                </>
              )}
            </Card.Body>
          </Card>

          {/* Quick summary card */}
          <Card className={styles.summaryCard}>
            <Card.Body className={styles.summaryBody}>
              <div className={styles.summaryItem}>
                <span className={styles.summaryLabel}>Livestock Type</span>
                <span className={styles.summaryValue}>{report.livestock_type_name ?? '—'}</span>
              </div>
              <div className={styles.summaryDivider} />
              <div className={styles.summaryItem}>
                <span className={styles.summaryLabel}>Current Status</span>
                <StatusBadge status={report.status} />
              </div>
            </Card.Body>
          </Card>
        </div>
      </div>
    </div>
  );
}

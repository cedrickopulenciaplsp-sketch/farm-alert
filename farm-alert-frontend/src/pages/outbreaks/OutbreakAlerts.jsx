import { useState, useEffect, useCallback } from 'react';
import { useRealtime } from '../../hooks/useRealtime';
import {
  ShieldWarning as ShieldAlert,
  MapPin,
  Calendar,
  Users,
  Skull,
  CheckCircle as CheckCircle2,
  WarningCircle as AlertCircle,
  ArrowsClockwise as RefreshCw,
  Funnel as Filter,
  Siren,
  Tractor,
  MagnifyingGlass,
  Flask,
  PaperPlaneTilt,
  ShieldCheck,
} from '@phosphor-icons/react';
import { getOutbreaks, updateOutbreak, reclassifyOutbreakDisease, resolveOutbreakWithOutcome } from '../../services/outbreaks';
import { getDiseases } from '../../services/diseases';
import { writeAuditLog } from '../../services/admin';
import { useAuth } from '../../context/AuthContext';
import Button from '../../components/shared/Button';
import Card from '../../components/shared/Card';
import SkeletonLoader from '../../components/shared/SkeletonLoader';
import Modal from '../../components/shared/Modal';
import { Select, Input } from '../../components/shared/FormElements';
import styles from './OutbreakAlerts.module.css';

// ---------------------------------------------------------------------------
// Incident stage — derived from DB status + RADDL lab result.
//
//   DB status      lab_result   ->  Stage shown
//   Active         (any*)       ->  Suspected Incident (awaiting dispatch)
//   Acknowledged   Pending      ->  Under Investigation
//   any open       Positive     ->  Confirmed Outbreak
//   any open       Negative     ->  Lab Negative (awaiting case closure)
//   Resolved       Negative     ->  Lab Cleared (closed)
//   Resolved       other        ->  Resolved (closed)
// ---------------------------------------------------------------------------
function getStage(o) {
  const lab = o.lab_result || 'Pending';
  if (o.status === 'Resolved') return lab === 'Negative' ? 'cleared' : 'resolved';
  if (o.status === 'Active')   return 'suspected';
  if (lab === 'Positive')      return 'confirmed';
  if (lab === 'Negative')      return 'negative';
  return 'investigating';
}

const STAGE_META = {
  suspected: {
    label: 'Suspected Incident',
    cls:   'stageSuspected',
    note:  'Report received. Not yet an outbreak — awaiting the City Veterinarian\'s dispatch order for field investigation.',
  },
  investigating: {
    label: 'Under Investigation',
    cls:   'stageInvestigating',
    note:  'Veterinary Inspector dispatched. Samples are collected on-site and submitted to RADDL for laboratory confirmation.',
  },
  confirmed: {
    label: 'Confirmed Outbreak',
    cls:   'stageConfirmed',
    note:  'RADDL result is POSITIVE. 1 km Quarantine and 7 km Surveillance zones are projected on the Disease Map.',
  },
  negative: {
    label: 'Lab Negative',
    cls:   'stageCleared',
    note:  'RADDL result is NEGATIVE — no outbreak. Awaiting the City Veterinarian to formally close the case.',
  },
  cleared: {
    label: 'Lab Cleared — Closed',
    cls:   'stageResolved',
    note:  'Laboratory ruled out the disease. Case closed by the City Veterinarian.',
  },
  resolved: {
    label: 'Resolved — Quarantine Lifted',
    cls:   'stageResolved',
    note:  'Quarantine lifted and case closed by the City Veterinarian.',
  },
};

const STAGE_ORDER = { suspected: 0, confirmed: 1, investigating: 2, negative: 3, resolved: 4, cleared: 5 };
const isClosedStage = (stage) => stage === 'cleared' || stage === 'resolved';

function StageBadge({ stage }) {
  const meta = STAGE_META[stage];
  return (
    <span className={`${styles.statusBadge} ${styles[meta.cls]}`}>
      <span className={styles.stageDot} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

function formatDate(value, withTime = false) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

// ---------------------------------------------------------------------------
// Summary stats
// ---------------------------------------------------------------------------
function SummaryStats({ outbreaks }) {
  const counts = outbreaks.reduce((acc, o) => {
    const s = getStage(o);
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});

  const awaitingClosure = counts.negative ?? 0;
  const closed          = (counts.cleared ?? 0) + (counts.resolved ?? 0);

  return (
    <div className={`${styles.statsRow} ${styles.statsRowFour}`}>
      <div className={`${styles.statCard} ${styles.statWarning}`}>
        <Siren size={18} aria-hidden="true" className={styles.statIcon} />
        <div>
          <p className={styles.statValue}>{counts.suspected ?? 0}</p>
          <p className={styles.statLabel}>Suspected Incidents</p>
          <p className={styles.statHint}>Awaiting dispatch</p>
        </div>
      </div>
      <div className={`${styles.statCard} ${styles.statInfo}`}>
        <MagnifyingGlass size={18} aria-hidden="true" className={styles.statIcon} />
        <div>
          <p className={styles.statValue}>{counts.investigating ?? 0}</p>
          <p className={styles.statLabel}>Under Investigation</p>
          <p className={styles.statHint}>Awaiting RADDL result</p>
        </div>
      </div>
      <div className={`${styles.statCard} ${styles.statDanger}`}>
        <ShieldAlert size={18} aria-hidden="true" className={styles.statIcon} />
        <div>
          <p className={styles.statValue}>{counts.confirmed ?? 0}</p>
          <p className={styles.statLabel}>Confirmed Outbreaks</p>
          <p className={styles.statHint}>Lab positive · quarantine</p>
        </div>
      </div>
      <div className={`${styles.statCard} ${styles.statSuccess}`}>
        <CheckCircle2 size={18} aria-hidden="true" className={styles.statIcon} />
        <div>
          <p className={styles.statValue}>{closed}</p>
          <p className={styles.statLabel}>Cleared / Resolved</p>
          <p className={styles.statHint}>
            {awaitingClosure > 0
              ? `${awaitingClosure} lab negative awaiting closure`
              : 'Lab negative or lifted'}
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step wrapper
// ---------------------------------------------------------------------------
function Step({ num, title, authority, state = '', children }) {
  const authCls =
    authority === 'City Veterinarian' ? styles.authorityAdmin : styles.authorityStaff;
  return (
    <div className={`${styles.sopStep} ${state}`}>
      <div className={styles.stepLabelCol}>
        <span className={styles.stepNum}>{String(num).padStart(2, '0')}</span>
        <div className={styles.stepMeta}>
          <span className={styles.stepName}>{title}</span>
          <span className={`${styles.authorityLine} ${authCls}`}>{authority}</span>
        </div>
      </div>
      <div className={styles.stepBody}>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// IncidentCard
// ---------------------------------------------------------------------------
function IncidentCard({ outbreak, onDispatch, onResolve, onSopUpdate, onOpenDiffDiag, isAdmin }) {
  const [busy, setBusy]               = useState(false);
  const [sopUpdating, setSopUpdating] = useState(false);
  const [bloodDate, setBloodDate]     = useState(outbreak.blood_sample_taken_date || '');
  const [labResult, setLabResult]     = useState(outbreak.lab_result || 'Pending');
  const [checkpoint, setCheckpoint]   = useState(Boolean(outbreak.checkpoint_issued));

  // Keep local inputs in sync with realtime updates from other tabs/users
  useEffect(() => { setBloodDate(outbreak.blood_sample_taken_date || ''); }, [outbreak.blood_sample_taken_date]);
  useEffect(() => { setLabResult(outbreak.lab_result || 'Pending'); }, [outbreak.lab_result]);
  useEffect(() => { setCheckpoint(Boolean(outbreak.checkpoint_issued)); }, [outbreak.checkpoint_issued]);

  const stage       = getStage(outbreak);
  const meta        = STAGE_META[stage];
  const isClosed    = stage === 'cleared' || stage === 'resolved';
  const isDispatched = outbreak.status !== 'Active';
  const farmLabel   = outbreak.farm_name || outbreak.affected_farms_list || 'Affected Farm';
  const sick        = Number(outbreak.total_animals_affected) || 0;
  const dead        = Number(outbreak.total_mortalities) || 0;
  const hasDiffDiag = Boolean(
    outbreak.presumptive_disease_name &&
    outbreak.presumptive_disease_name !== outbreak.disease_name
  );

  async function handleDispatch() {
    setBusy(true);
    await onDispatch(outbreak);
    setBusy(false);
  }

  async function handleSopChange(field, value) {
    const payload = {};
    if (field === 'bloodDate') {
      setBloodDate(value);
      payload.blood_sample_taken_date = value || null;
    }
    if (field === 'labResult') {
      if (!isAdmin) return;
      setLabResult(value);
      payload.lab_result = value;
      // A quarantine checkpoint only exists for a confirmed (positive) outbreak
      if (value !== 'Positive' && checkpoint) {
        setCheckpoint(false);
        payload.checkpoint_issued = false;
      }
    }
    if (field === 'checkpoint') {
      if (!isAdmin) return;
      setCheckpoint(value);
      payload.checkpoint_issued = value;
    }

    setSopUpdating(true);
    await onSopUpdate(outbreak, field, payload);
    setSopUpdating(false);
  }

  return (
    <article
      className={styles.outbreakCard}
      aria-label={`${meta.label}: ${outbreak.disease_name} at ${farmLabel}`}
    >
      {/* Header band */}
      <div className={styles.cardHeader}>
        <div className={styles.cardTitleGroup}>
          <div className={`${styles.outbreakIcon} ${stage === 'confirmed' ? styles.outbreakIconActive : ''}`}>
            <ShieldAlert size={16} aria-hidden="true" />
          </div>
          <div>
            <h2 className={styles.diseaseName}>
              {stage === 'suspected' || stage === 'investigating' ? 'Suspected ' : ''}
              {outbreak.disease_name} — <span style={{ color: 'var(--color-brand)' }}>{farmLabel}</span>
            </h2>
            <div className={styles.locationRow}>
              <MapPin size={12} aria-hidden="true" className={styles.locationIcon} />
              <span className={styles.barangayName}>Brgy. {outbreak.barangay_name}</span>
            </div>
          </div>
        </div>
        <StageBadge stage={stage} />
      </div>

      {/* Case Metadata & Summary */}
      <div className={styles.cardBody}>
        {/* Differential Diagnosis Banner (Presumptive vs Confirmed) */}
        {hasDiffDiag && (
          <div className={styles.diffDiagBanner}>
            <Flask size={14} aria-hidden="true" className={styles.diffDiagBannerIcon} />
            <div className={styles.diffDiagBannerBody}>
              <span className={styles.diffDiagBannerLabel}>RADDL Differential Diagnosis:</span>
              <span className={styles.diffDiagBannerText}>
                Initial Presumptive Report:{' '}
                <strong className={styles.presumptiveTag}>{outbreak.presumptive_disease_name}</strong>
                {' -> '}Definitive Lab Confirmation:{' '}
                <strong className={styles.confirmedTag}>{outbreak.disease_name}</strong>
                {outbreak.lab_reference && (
                  <span className={styles.labRefPill}>Ref: {outbreak.lab_reference}</span>
                )}
              </span>
            </div>
          </div>
        )}

        {/* Meta */}
        <div className={styles.metaRow}>
          <div className={styles.metaItem}>
            <Calendar size={12} aria-hidden="true" className={styles.metaIcon} />
            <span>Reported {formatDate(outbreak.date_triggered)}</span>
          </div>
          <div className={styles.metaItem}>
            <Tractor size={12} aria-hidden="true" className={styles.metaIcon} />
            <span>{farmLabel}</span>
          </div>
          <div className={styles.metaItem}>
            <Users size={12} aria-hidden="true" className={styles.metaIcon} />
            <span>
              {sick > 0
                ? `${sick} head${sick !== 1 ? 's' : ''} sick (reported)`
                : 'Head count to be verified on-site'}
            </span>
          </div>
          {dead > 0 && (
            <div className={styles.metaItem} style={{ color: 'var(--color-danger)', fontWeight: 600 }}>
              <Skull size={12} aria-hidden="true" className={styles.metaIcon} />
              <span>{dead} mortalit{dead !== 1 ? 'ies' : 'y'}</span>
            </div>
          )}
        </div>

        {/* What this stage means — answers "is this an outbreak?" at a glance */}
        <p className={styles.stageNote}>
          <strong>{meta.label}:</strong> {meta.note}
        </p>

        {/* Final Case Outcome strip (shown on every archived / closed case) */}
        {isClosed && (() => {
          const hasExplicitOutcome =
            outbreak.final_mortalities != null || outbreak.animals_saved != null;
          const recordedDied = hasExplicitOutcome ? (Number(outbreak.final_mortalities) || 0) : dead;
          const herdBase = outbreak.farm_head_count != null ? Number(outbreak.farm_head_count) : null;
          const computedSaved = hasExplicitOutcome
            ? (Number(outbreak.animals_saved) || 0)
            : herdBase != null
              ? Math.max(0, herdBase - dead)
              : null;

          return (
            <div className={styles.outcomeBanner}>
              <CheckCircle2 size={14} aria-hidden="true" className={styles.outcomeBannerIcon} />
              <div className={styles.outcomeBannerBody}>
                <span className={styles.outcomeBannerLabel}>Case Outcome:</span>
                <span className={styles.outcomeStatDied}>
                  {recordedDied} {recordedDied === 1 ? 'mortality / culled' : 'mortalities / culled'}
                </span>
                <span className={styles.outcomeSep} aria-hidden="true">·</span>
                {computedSaved != null ? (
                  <span className={styles.outcomeStatSaved}>
                    {computedSaved.toLocaleString()} livestock saved
                  </span>
                ) : (
                  <span className={styles.outcomeStatNeutral}>
                    {stage === 'cleared' ? 'Cleared without culling' : 'Quarantine completed & lifted'}
                  </span>
                )}
                {!hasExplicitOutcome && (
                  <span className={styles.outcomeLegacyPill}>Intake Record</span>
                )}
                {outbreak.outcome_notes && (
                  <span className={styles.outcomeNoteText}> — {outbreak.outcome_notes}</span>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Field Response Protocol (integrated full-bleed inside card) */}
      <div className={styles.sopSection}>
          <div className={styles.sopHeader}>
            <h4 className={styles.sopTitle}>Field Response Protocol (DA-BAI SOP)</h4>
            {checkpoint && !isClosed && (
              <span className={styles.checkpointBadge}>CHECKPOINT ACTIVE</span>
            )}
          </div>

          <div className={styles.sopSteps}>
            {/* Step 1 — Dispatch order */}
            <Step
              num={1}
              title="Dispatch Order"
              authority="City Veterinarian"
              state={isDispatched ? styles.stepDone : ''}
            >
              {isDispatched ? (
                <span className={styles.stepText}>
                  <PaperPlaneTilt size={14} aria-hidden="true" style={{ color: 'hsl(145, 60%, 36%)' }} />
                  Inspector dispatched {outbreak.dispatched_at ? formatDate(outbreak.dispatched_at, true) : ''}
                  {(outbreak.dispatched_by_name || outbreak.acknowledged_by_name) &&
                    ` by ${outbreak.dispatched_by_name || outbreak.acknowledged_by_name}`}
                </span>
              ) : isAdmin ? (
                <Button
                  id={`dispatch-inspector-${outbreak.outbreak_id}`}
                  variant="primary"
                  size="sm"
                  loading={busy}
                  onClick={handleDispatch}
                >
                  <PaperPlaneTilt size={13} aria-hidden="true" />
                  Dispatch Inspector
                </Button>
              ) : (
                <span className={styles.stepTextMuted}>
                  Awaiting dispatch order from the City Veterinarian.
                </span>
              )}
            </Step>

            {/* Step 2 — Blood sample collection */}
            <Step
              num={2}
              title="Blood Sample Collection"
              authority="Veterinary Inspector"
              state={
                !isDispatched ? `${styles.stepDisabled} ${styles.stepPending}` :
                bloodDate ? styles.stepDone : ''
              }
            >
              <input
                type="date"
                className={styles.sopInput}
                value={bloodDate}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => handleSopChange('bloodDate', e.target.value)}
                disabled={!isDispatched || sopUpdating || isClosed}
                aria-label="Blood sample collection date"
              />
            </Step>

            {/* Step 3 — RADDL laboratory result (City Veterinarian / Admin only) */}
            <Step
              num={3}
              title="RADDL Laboratory Result"
              authority="City Veterinarian"
              state={
                !bloodDate || !isDispatched ? `${styles.stepDisabled} ${styles.stepPending}` :
                labResult === 'Positive' ? styles.stepDanger :
                labResult === 'Negative' ? styles.stepDone : ''
              }
            >
              {isAdmin ? (
                <div className={styles.step3Stack}>
                  <select
                    className={styles.sopInput}
                    value={labResult}
                    onChange={(e) => handleSopChange('labResult', e.target.value)}
                    disabled={!isDispatched || !bloodDate || sopUpdating || isClosed}
                    aria-label="RADDL laboratory result"
                  >
                    <option value="Pending">Pending — samples at laboratory</option>
                    <option value="Positive">Positive — Confirmed Outbreak</option>
                    <option value="Negative">Negative — Lab Cleared (no outbreak)</option>
                  </select>

                  {isDispatched && bloodDate && !isClosed && (
                    <div className={styles.diffDiagStepRow}>
                      <span className={styles.diffDiagStepHint}>
                        {hasDiffDiag
                          ? `Presumptive: ${outbreak.presumptive_disease_name} -> Confirmed: ${outbreak.disease_name}`
                          : 'Lab found a different pathogen than suspected?'}
                      </span>
                      <button
                        type="button"
                        id={`diff-diag-btn-${outbreak.outbreak_id}`}
                        className={styles.diffDiagBtn}
                        onClick={() => onOpenDiffDiag(outbreak)}
                        disabled={sopUpdating}
                      >
                        <Flask size={13} aria-hidden="true" />
                        {hasDiffDiag
                          ? 'Update Differential Diagnosis'
                          : 'Differential Diagnosis (Change Disease)'}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <span className={!isDispatched || !bloodDate ? styles.stepTextMuted : styles.stepText}>
                  {!isDispatched || !bloodDate
                    ? 'Awaiting blood sample collection before RADDL review.'
                    : labResult === 'Positive'
                    ? 'Positive — Outbreak confirmed by the City Veterinarian.'
                    : labResult === 'Negative'
                    ? 'Negative — Lab Cleared (no outbreak).'
                    : 'Pending — awaiting RADDL confirmation from the City Veterinarian.'}
                </span>
              )}
            </Step>

            {/* Step 4 — Quarantine checkpoint (confirmed outbreaks only) */}
            {labResult === 'Positive' && (
              <Step
                num={4}
                title="Quarantine Checkpoint Order"
                authority="City Veterinarian"
                state={`${styles.stepFullSpan} ${isClosed ? styles.stepDone : styles.stepDanger}`}
              >
                {isAdmin && !isClosed ? (
                  <label className={styles.checkpointToggle}>
                    <input
                      type="checkbox"
                      checked={checkpoint}
                      onChange={(e) => handleSopChange('checkpoint', e.target.checked)}
                      disabled={sopUpdating}
                    />
                    <span>Order a physical movement checkpoint within the 1 km quarantine zone</span>
                  </label>
                ) : (
                  <span className={styles.stepText}>
                    {isClosed
                      ? (checkpoint
                          ? 'Checkpoint order lifted upon outbreak resolution.'
                          : 'Quarantine protocol completed and lifted upon resolution.')
                      : (checkpoint
                          ? 'Checkpoint ordered by the City Veterinarian.'
                          : 'Awaiting checkpoint order from the City Veterinarian.')}
                  </span>
                )}
              </Step>
            )}
          </div>
        </div>

      {/* Executive resolution — City Veterinarian only */}
      {!isClosed && (stage === 'negative' || stage === 'confirmed') && (
        <div className={styles.cardActions}>
          {isAdmin ? (
            <Button
              id={`resolve-incident-${outbreak.outbreak_id}`}
              variant={stage === 'negative' ? 'primary' : 'secondary'}
              size="sm"
              loading={busy}
              onClick={() => onResolve(outbreak)}
            >
              <ShieldCheck size={13} aria-hidden="true" />
              {stage === 'negative' ? 'Close Case (Lab Cleared)' : 'Lift Quarantine & Resolve'}
            </Button>
          ) : (
            <span className={styles.awaitingPill}>
              Awaiting City Veterinarian resolution
            </span>
          )}
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------
function EmptyState({ hasFilters, onClear, viewMode, archiveCount, onOpenArchive }) {
  const isActiveClear = !hasFilters && viewMode === 'active';
  return (
    <div className={styles.emptyState}>
      <div className={`${styles.emptyIcon} ${isActiveClear ? styles.emptyIconClear : ''}`}>
        {isActiveClear
          ? <ShieldCheck size={32} aria-hidden="true" />
          : <ShieldAlert size={32} aria-hidden="true" />}
      </div>
      <h3 className={styles.emptyTitle}>
        {hasFilters
          ? 'No incidents match your filter'
          : viewMode === 'active'
          ? 'No active disease incidents'
          : 'No archived cases yet'}
      </h3>
      <p className={styles.emptyDesc}>
        {hasFilters
          ? 'Try clearing the stage filter to see all cases in this view.'
          : viewMode === 'active'
          ? 'All reported incidents have been triaged and resolved. San Pablo City is under normal surveillance.'
          : 'Resolved and lab-cleared cases will be stored here for audit and epidemiological review.'}
      </p>
      {hasFilters ? (
        <Button variant="ghost" size="sm" id="clear-outbreak-filters-btn" onClick={onClear}>
          Clear filter
        </Button>
      ) : viewMode === 'active' && archiveCount > 0 && (
        <Button variant="secondary" size="sm" id="view-case-archive-btn" onClick={onOpenArchive}>
          <CheckCircle2 size={14} aria-hidden="true" />
          View Case Archive ({archiveCount})
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Confirm resolution modal (records final died / saved outcome for every case)
// ---------------------------------------------------------------------------
function ConfirmModal({ incident, onConfirm, onCancel, busy, error }) {
  const initialDead = incident ? (Number(incident.total_mortalities) || 0) : 0;
  const herdTotal   = incident?.farm_head_count != null ? Number(incident.farm_head_count) : null;
  const sickCount   = incident ? (Number(incident.total_animals_affected) || 0) : 0;
  const calcDefaultSaved = (diedVal) => {
    if (herdTotal != null && herdTotal > 0) return Math.max(0, herdTotal - diedVal);
    if (sickCount > 0) return Math.max(0, sickCount - diedVal);
    return 0;
  };

  const [finalMortalities, setFinalMortalities] = useState(() => String(initialDead));
  const [animalsSaved, setAnimalsSaved]         = useState(() => String(calcDefaultSaved(initialDead)));
  const [savedTouched, setSavedTouched]         = useState(false);
  const [outcomeNotes, setOutcomeNotes]         = useState('');
  const [deductFromHerd, setDeductFromHerd]     = useState(
    () => Boolean(incident && getStage(incident) !== 'negative' && herdTotal != null && herdTotal > 0 && initialDead > 0)
  );
  const [formError, setFormError]               = useState('');

  if (!incident) return null;

  const isNegative = getStage(incident) === 'negative';
  const parsedDied = Math.max(0, Number(finalMortalities) || 0);
  const canDeduct  = herdTotal != null && herdTotal > 0 && parsedDied > 0;

  function handleDiedChange(e) {
    const val = e.target.value;
    setFinalMortalities(val);
    setFormError('');
    if (!savedTouched) {
      const nextDied = Math.max(0, Number(val) || 0);
      setAnimalsSaved(String(calcDefaultSaved(nextDied)));
    }
  }

  function handleSavedChange(e) {
    setSavedTouched(true);
    setAnimalsSaved(e.target.value);
    setFormError('');
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (finalMortalities === '' || Number(finalMortalities) < 0 || Number.isNaN(Number(finalMortalities))) {
      setFormError('Enter valid final mortality / culled head count (0 or higher).');
      return;
    }
    if (animalsSaved === '' || Number(animalsSaved) < 0 || Number.isNaN(Number(animalsSaved))) {
      setFormError('Enter valid livestock saved / recovered head count (0 or higher).');
      return;
    }
    onConfirm({
      finalMortalities: Math.round(Number(finalMortalities)),
      animalsSaved:     Math.round(Number(animalsSaved)),
      outcomeNotes:     outcomeNotes.trim(),
      deductFromHerd:   canDeduct && deductFromHerd,
    });
  }

  return (
    <Modal
      isOpen={!!incident}
      onClose={onCancel}
      title={isNegative ? 'Close Case — Lab Cleared?' : 'Lift Quarantine & Resolve Outbreak?'}
      size="md"
      footer={
        <div className={styles.confirmFooter}>
          <Button id="confirm-cancel-btn" variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button id="confirm-resolve-btn" variant="primary" loading={busy} onClick={handleSubmit}>
            {isNegative ? 'Save Outcome & Close Case' : 'Save Outcome & Lift Quarantine'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className={styles.diffDiagForm}>
        <p className={styles.confirmText}>
          {isNegative
            ? 'RADDL ruled out the suspected disease. Record the final livestock outcome before closing this case:'
            : 'Before lifting the quarantine after terminal disinfection and monitoring, record the final outbreak outcome:'}
        </p>

        {/* Reference herd / intake summary */}
        <div className={styles.presumptiveBox}>
          <div className={styles.presumptiveBoxHeader}>
            <span className={styles.presumptiveBoxTitle}>Baseline Farm &amp; Intake Record</span>
            <span className={styles.presumptiveBadge}>
              {incident.farm_name || incident.affected_farms_list || 'Affected Farm'}
            </span>
          </div>
          <div className={styles.outcomeRefGrid}>
            <span>Total Herd: <strong>{herdTotal != null ? `${herdTotal.toLocaleString()} heads` : '—'}</strong></span>
            <span>Reported Sick: <strong>{sickCount} heads</strong></span>
            <span>Initial Mortalities: <strong>{initialDead} heads</strong></span>
          </div>
        </div>

        {/* Final Died vs Saved inputs */}
        <div className={styles.outcomeInputRow}>
          <Input
            id="outcome-final-mortalities"
            label="Final Mortalities / Culled"
            type="number"
            min={0}
            step={1}
            required
            value={finalMortalities}
            onChange={handleDiedChange}
            disabled={busy}
            hint="Total heads died or culled"
          />
          <Input
            id="outcome-animals-saved"
            label="Livestock Saved"
            type="number"
            min={0}
            step={1}
            required
            value={animalsSaved}
            onChange={handleSavedChange}
            disabled={busy}
            hint={herdTotal != null ? 'Auto-estimated from herd minus mortalities' : 'Heads recovered / remaining safe'}
          />
        </div>

        <Input
          id="outcome-notes"
          label="Final Outcome Remarks (Optional)"
          placeholder={isNegative ? 'e.g. Herd recovered after treatment; no spread observed.' : 'e.g. Terminal disinfection completed; remaining herd cleared.'}
          value={outcomeNotes}
          onChange={(e) => setOutcomeNotes(e.target.value)}
          disabled={busy}
          maxLength={100}
        />

        {canDeduct && (
          <label className={styles.checkpointToggle}>
            <input
              type="checkbox"
              checked={deductFromHerd}
              onChange={(e) => setDeductFromHerd(e.target.checked)}
              disabled={busy}
            />
            <span>
              Deduct {parsedDied} {parsedDied === 1 ? 'mortality' : 'mortalities'} from registered farm head count ({herdTotal.toLocaleString()} -&gt; {Math.max(0, herdTotal - parsedDied).toLocaleString()} heads)
            </span>
          </label>
        )}

        {(formError || error) && (
          <p className={styles.diffDiagError}>{formError || error}</p>
        )}

        <ul className={styles.confirmList}>
          <li>Records the final died &amp; saved tally in the <strong>Case Archive</strong> and <strong>Audit Logs</strong>.</li>
          <li>Marks linked <strong>disease report(s)</strong> as <strong>Resolved</strong> and restores the <strong>farm</strong> to <strong>Active</strong>.</li>
          {!isNegative && <li>Clears the <strong>1 km / 7 km zones</strong> from the Disease Map.</li>}
        </ul>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Differential Diagnosis modal (Option B: Presumptive vs Confirmed Disease)
// ---------------------------------------------------------------------------
function DifferentialDiagnosisModal({ incident, diseases, onConfirm, onCancel, busy, error }) {
  const [selectedDiseaseId, setSelectedDiseaseId] = useState(() => incident?.disease_id || '');
  const [labRef, setLabRef]                       = useState(() => incident?.lab_reference || '');

  if (!incident) return null;

  const presumptiveName = incident.presumptive_disease_name || incident.disease_name;
  const farmLabel       = incident.farm_name || incident.affected_farms_list || 'Affected Farm';

  // Filter diseases by the farm's livestock_type_id (1 = Swine, 2 = Poultry, 3 = Both)
  const matchingDiseases = diseases.filter((d) => {
    if (!incident.livestock_type_id || incident.livestock_type_id === 3) return true;
    return d.livestock_type_id === incident.livestock_type_id || d.livestock_type_id === 3;
  });

  const selectedDiseaseObj  = diseases.find((d) => d.disease_id === selectedDiseaseId);
  const selectedDiseaseName = selectedDiseaseObj?.disease_name || '';

  function handleSubmit(e) {
    e.preventDefault();
    if (!selectedDiseaseId || !selectedDiseaseName) return;
    onConfirm({
      newDiseaseId:   selectedDiseaseId,
      newDiseaseName: selectedDiseaseName,
      labRef,
    });
  }

  return (
    <Modal
      isOpen={!!incident}
      onClose={onCancel}
      title="RADDL Differential Diagnosis"
      size="md"
      footer={
        <div className={styles.confirmFooter}>
          <Button id="diff-diag-cancel-btn" variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            id="diff-diag-save-btn"
            variant="primary"
            loading={busy}
            disabled={!selectedDiseaseId || busy}
            onClick={handleSubmit}
          >
            Confirm &amp; Update Diagnosis
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className={styles.diffDiagForm}>
        <p className={styles.confirmText}>
          If RADDL laboratory testing ruled out the initial suspected disease and confirmed a different pathogen
          at <strong>{farmLabel}</strong>, record the definitive diagnosis below. The original field suspicion will be preserved in the case record.
        </p>

        {/* Presumptive (Suspected) Disease — read-only box */}
        <div className={styles.presumptiveBox}>
          <div className={styles.presumptiveBoxHeader}>
            <span className={styles.presumptiveBoxTitle}>Initial Presumptive Disease (Field Report)</span>
            <span className={styles.presumptiveBadge}>Preserved in History</span>
          </div>
          <div className={styles.presumptiveBoxValue}>{presumptiveName}</div>
        </div>

        {/* Confirmed Disease Select */}
        <Select
          id="diff-diag-disease-select"
          label="Definitive Confirmed Disease (RADDL Result)"
          required
          value={selectedDiseaseId}
          onChange={(e) => setSelectedDiseaseId(e.target.value)}
          disabled={busy}
        >
          <option value="" disabled>Select confirmed disease from library</option>
          {matchingDiseases.map((d) => (
            <option key={d.disease_id} value={d.disease_id}>
              {d.disease_name}
              {d.disease_name === presumptiveName ? ' (Original Presumptive)' : ''}
            </option>
          ))}
        </Select>

        {/* Optional RADDL Lab Sheet Reference */}
        <Input
          id="diff-diag-lab-ref"
          label="RADDL Lab Sheet / Reference No. (Optional)"
          placeholder="e.g. RADDL-4A-2026-089"
          value={labRef}
          onChange={(e) => setLabRef(e.target.value)}
          disabled={busy}
        />

        {error && <p className={styles.diffDiagError}>{error}</p>}

        <ul className={styles.confirmList}>
          <li>
            Retains <strong>{presumptiveName}</strong> as the initial presumptive diagnosis for syndromic surveillance accuracy.
          </li>
          <li>
            Updates the active incident, linked report, and GIS Disease Map to <strong>{selectedDiseaseName || 'the confirmed pathogen'}</strong>.
          </li>
          <li>
            Sets Step 3 RADDL Lab Result to <strong>Positive — Confirmed Outbreak</strong> and logs the reclassification in the <strong>Audit Trail</strong>.
          </li>
        </ul>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export default function OutbreakAlerts() {
  const { user, role, profile } = useAuth();
  const isAdmin = role === 'admin';

  const [outbreaks, setOutbreaks] = useState([]);
  const [diseases,  setDiseases]  = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(null);
  const [viewMode,    setViewMode]    = useState('active');
  const [stageFilter, setStageFilter] = useState('');

  const [pendingResolve, setPendingResolve] = useState(null);
  const [resolving,      setResolving]      = useState(false);
  const [resolveError,   setResolveError]   = useState('');

  const [diffDiagTarget, setDiffDiagTarget] = useState(null);
  const [diffDiagBusy,   setDiffDiagBusy]   = useState(false);
  const [diffDiagError,  setDiffDiagError]  = useState('');

  const loadOutbreaks = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [{ data, error: fetchError }, diseasesRes] = await Promise.all([
      getOutbreaks(),
      getDiseases(),
    ]);
    if (fetchError) setError(fetchError.message);
    else            setOutbreaks(data ?? []);
    if (diseasesRes.data) setDiseases(diseasesRes.data);
    setLoading(false);
  }, []);

  const silentRefresh = useCallback(async () => {
    const { data, error: fetchError } = await getOutbreaks();
    if (!fetchError && data) setOutbreaks(data);
  }, []);

  useEffect(() => { loadOutbreaks(); }, [loadOutbreaks]);

  useEffect(() => {
    const onFocus = () => silentRefresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [silentRefresh]);

  useRealtime('outbreak_alerts', silentRefresh);
  useRealtime('disease_reports', silentRefresh);

  function patchLocal(outbreakId, patch) {
    setOutbreaks(prev => prev.map(o => (o.outbreak_id === outbreakId ? { ...o, ...patch } : o)));
  }

  function describe(o) {
    return `${o.disease_name} at ${o.farm_name || 'farm'} (Brgy. ${o.barangay_name})`;
  }

  // Step 1 — City Veterinarian issues the dispatch order
  async function handleDispatch(o) {
    const { error: updateError } = await updateOutbreak(o.outbreak_id, { status: 'Acknowledged' });
    if (updateError) return;

    patchLocal(o.outbreak_id, {
      status:             'Acknowledged',
      dispatched_at:      new Date().toISOString(),
      dispatched_by_name: profile?.full_name ?? user?.user_metadata?.full_name ?? null,
    });

    await writeAuditLog({
      userId:      profile?.user_id,
      action:      `Dispatched veterinary inspector for suspected ${describe(o)}`,
      targetTable: 'outbreak_alerts',
      targetId:    o.outbreak_id,
    });
  }

  // Steps 2–4 — field data and checkpoint order
  async function handleSopUpdate(o, field, payload) {
    const { error: updateError } = await updateOutbreak(o.outbreak_id, payload);
    if (updateError) return;
    patchLocal(o.outbreak_id, payload);

    let action = null;
    if (field === 'bloodDate' && payload.blood_sample_taken_date) {
      action = `Recorded blood sample collection (${payload.blood_sample_taken_date}) for ${describe(o)}`;
    }
    if (field === 'labResult') {
      action =
        payload.lab_result === 'Positive' ? `RADDL result POSITIVE — Confirmed outbreak: ${describe(o)}` :
        payload.lab_result === 'Negative' ? `RADDL result NEGATIVE — Lab cleared: ${describe(o)}` :
                                            `RADDL result set to Pending for ${describe(o)}`;
    }
    if (field === 'checkpoint') {
      action = `${payload.checkpoint_issued ? 'Ordered' : 'Withdrew'} quarantine checkpoint for ${describe(o)}`;
    }

    if (action) {
      await writeAuditLog({
        userId:      profile?.user_id,
        action,
        targetTable: 'outbreak_alerts',
        targetId:    o.outbreak_id,
      });
    }
  }

  // Differential Diagnosis — reclassify confirmed pathogen while preserving presumptive report (Admin only)
  function handleOpenDiffDiag(o) {
    if (!isAdmin) return;
    setDiffDiagError('');
    setDiffDiagTarget(o);
  }

  async function handleConfirmDiffDiag({ newDiseaseId, newDiseaseName, labRef }) {
    if (!diffDiagTarget) return;
    setDiffDiagBusy(true);
    setDiffDiagError('');

    const { data, error: reclassErr } = await reclassifyOutbreakDisease({
      outbreak:       diffDiagTarget,
      newDiseaseId,
      newDiseaseName,
      labRef,
      userId:         profile?.user_id,
    });

    if (reclassErr) {
      setDiffDiagError(reclassErr.message || 'Failed to update differential diagnosis.');
      setDiffDiagBusy(false);
      return;
    }

    patchLocal(diffDiagTarget.outbreak_id, data);
    setDiffDiagBusy(false);
    setDiffDiagTarget(null);
  }

  // Final step — executive resolution with mandatory outcome record (City Veterinarian only)
  async function confirmResolve({ finalMortalities, animalsSaved, outcomeNotes, deductFromHerd }) {
    if (!pendingResolve || !isAdmin) return;
    setResolving(true);
    setResolveError('');
    const o = pendingResolve;
    const wasNegative = getStage(o) === 'negative';

    const { data, error: resolveErr } = await resolveOutbreakWithOutcome({
      outbreak: o,
      finalMortalities,
      animalsSaved,
      outcomeNotes,
      deductFromHerd,
      wasNegative,
      userId: profile?.user_id,
    });

    if (resolveErr) {
      setResolveError(resolveErr.message || 'Failed to record outcome and resolve case.');
      setResolving(false);
      return;
    }

    patchLocal(o.outbreak_id, data);
    setResolving(false);
    setPendingResolve(null);
  }

  const activeList  = outbreaks.filter(o => !isClosedStage(getStage(o)));
  const archiveList = outbreaks.filter(o => isClosedStage(getStage(o)));
  const scopedList  = viewMode === 'active' ? activeList : archiveList;

  const switchView = (mode) => {
    setViewMode(mode);
    setStageFilter('');
  };

  const hasFilters = !!stageFilter;

  const filtered = stageFilter
    ? scopedList.filter(o => getStage(o) === stageFilter)
    : scopedList;

  const sorted = [...filtered].sort(
    (a, b) => (STAGE_ORDER[getStage(a)] ?? 9) - (STAGE_ORDER[getStage(b)] ?? 9)
  );

  return (
    <div className={`${styles.page} page-enter`}>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>Disease Incidents &amp; Outbreak Response</h1>
          <p className={styles.pageSubtitle}>
            {loading
              ? 'Loading…'
              : `${activeList.length} active · ${archiveList.length} archived · An incident becomes an outbreak only when RADDL confirms a positive result.`}
          </p>
        </div>
        <Button
          id="refresh-outbreaks-btn"
          variant="secondary"
          size="md"
          onClick={loadOutbreaks}
          disabled={loading}
        >
          <RefreshCw size={15} aria-hidden="true" />
          Refresh
        </Button>
      </header>

      {!loading && !error && <SummaryStats outbreaks={outbreaks} />}

      <div className={styles.viewTabs} role="tablist" aria-label="Incident queue view">
        <button
          id="tab-active-incidents"
          type="button"
          role="tab"
          aria-selected={viewMode === 'active'}
          className={`${styles.viewTab} ${viewMode === 'active' ? styles.viewTabActive : ''}`}
          onClick={() => switchView('active')}
        >
          <Siren size={14} aria-hidden="true" />
          Active Incidents
          <span className={styles.viewTabCount}>{activeList.length}</span>
        </button>
        <button
          id="tab-case-archive"
          type="button"
          role="tab"
          aria-selected={viewMode === 'archive'}
          className={`${styles.viewTab} ${viewMode === 'archive' ? styles.viewTabActive : ''}`}
          onClick={() => switchView('archive')}
        >
          <CheckCircle2 size={14} aria-hidden="true" />
          Case Archive
          <span className={styles.viewTabCount}>{archiveList.length}</span>
        </button>
      </div>

      <Card className={styles.filtersCard}>
        <Card.Body className={styles.filtersBody}>
          <Filter size={14} className={styles.filterIcon} aria-hidden="true" />
          <span className={styles.filterLabel}>Filter by stage</span>
          <Select
            id="filter-outbreak-status"
            label=""
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            aria-label="Filter incidents by stage"
            className={styles.filterSelect}
          >
            {viewMode === 'active' ? (
              <>
                <option value="">All Active Stages</option>
                <option value="suspected">Suspected Incident</option>
                <option value="investigating">Under Investigation</option>
                <option value="confirmed">Confirmed Outbreak</option>
                <option value="negative">Lab Negative (Awaiting Closure)</option>
              </>
            ) : (
              <>
                <option value="">All Archived Cases</option>
                <option value="cleared">Lab Cleared — Closed</option>
                <option value="resolved">Resolved — Quarantine Lifted</option>
              </>
            )}
          </Select>
          {hasFilters && (
            <button
              id="clear-outbreak-filter-btn"
              className={styles.clearBtn}
              onClick={() => setStageFilter('')}
            >
              Clear
            </button>
          )}
          <span className={styles.filterLabel} style={{ marginLeft: 'auto' }}>
            <Flask size={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }} />
            {viewMode === 'active'
              ? 'Lab-confirmed outbreaks only appear in red'
              : 'Historical resolved & lab-cleared incidents on record'}
          </span>
        </Card.Body>
      </Card>

      {error ? (
        <Card className={styles.errorCard}>
          <Card.Body className={styles.errorBody}>
            <AlertCircle size={20} className={styles.errorIcon} />
            <p className={styles.errorText}>{error}</p>
            <Button id="retry-outbreaks-btn" variant="ghost" size="sm" onClick={loadOutbreaks}>
              <RefreshCw size={14} /> Retry
            </Button>
          </Card.Body>
        </Card>
      ) : loading ? (
        <SkeletonLoader rows={4} columns={4} type="card" />
      ) : sorted.length === 0 ? (
        <EmptyState
          hasFilters={hasFilters}
          onClear={() => setStageFilter('')}
          viewMode={viewMode}
          archiveCount={archiveList.length}
          onOpenArchive={() => switchView('archive')}
        />
      ) : (
        <div className={styles.outbreakList} role="list" aria-label="Disease incidents list">
          {sorted.map(outbreak => (
            <IncidentCard
              key={outbreak.outbreak_id}
              outbreak={outbreak}
              onDispatch={handleDispatch}
              onResolve={(item) => {
                setResolveError('');
                setPendingResolve(item);
              }}
              onSopUpdate={handleSopUpdate}
              onOpenDiffDiag={handleOpenDiffDiag}
              isAdmin={isAdmin}
            />
          ))}
        </div>
      )}

      <ConfirmModal
        key={pendingResolve?.outbreak_id || 'resolve-closed'}
        incident={pendingResolve}
        onConfirm={confirmResolve}
        onCancel={() => {
          if (!resolving) {
            setPendingResolve(null);
            setResolveError('');
          }
        }}
        busy={resolving}
        error={resolveError}
      />

      <DifferentialDiagnosisModal
        key={diffDiagTarget?.outbreak_id || 'closed'}
        incident={diffDiagTarget}
        diseases={diseases}
        onConfirm={handleConfirmDiffDiag}
        onCancel={() => {
          if (!diffDiagBusy) {
            setDiffDiagTarget(null);
            setDiffDiagError('');
          }
        }}
        busy={diffDiagBusy}
        error={diffDiagError}
      />
    </div>
  );
}

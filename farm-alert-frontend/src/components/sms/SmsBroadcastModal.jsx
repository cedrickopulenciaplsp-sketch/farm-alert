import { useState, useEffect, useMemo } from 'react';
import {
  Phone,
  PaperPlaneTilt,
  CheckCircle as CheckCircle2,
  WarningCircle as AlertCircle,
  Warning as AlertTriangle,
  ArrowsClockwise as RefreshCw,
  Info,
} from '@phosphor-icons/react';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import {
  getSmsAccountStatus,
  sendSmsAlert,
  buildBufferZoneSms,
  getSmsMetrics,
  isValidPhNumber,
  normalizePhNumber,
} from '../../services/sms';
import { writeAuditLog } from '../../services/admin';
import { useAuth } from '../../context/AuthContext';
import styles from './SmsBroadcastModal.module.css';

export default function SmsBroadcastModal({
  isOpen,
  onClose,
  quarantineFarms = [],
  surveillanceFarms = [],
}) {
  const { profile } = useAuth();
  const [accountInfo, setAccountInfo] = useState(null);
  const [accountErr, setAccountErr] = useState('');
  const [checkingAccount, setCheckingAccount] = useState(true);

  const [messageMode, setMessageMode] = useState('auto'); // 'auto' | 'custom'
  const [customMessage, setCustomMessage] = useState(
    '[FarmAlert CVO] ALERT: Disease outbreak reported near your farm. Enforce strict biosecurity & restrict livestock movement. Contact CVO.'
  );

  const allExposed = useMemo(() => {
    const q = quarantineFarms.map(item => ({
      ...item,
      zoneType: 'quarantine',
      normalizedPhone: normalizePhNumber(item.farm?.contact_number || ''),
      hasValidPhone: isValidPhNumber(item.farm?.contact_number || ''),
    }));
    const s = surveillanceFarms.map(item => ({
      ...item,
      zoneType: 'surveillance',
      normalizedPhone: normalizePhNumber(item.farm?.contact_number || ''),
      hasValidPhone: isValidPhNumber(item.farm?.contact_number || ''),
    }));
    return [...q, ...s];
  }, [quarantineFarms, surveillanceFarms]);

  const validRecipients = useMemo(
    () => allExposed.filter(item => item.hasValidPhone),
    [allExposed]
  );

  const unreachableFarms = useMemo(
    () => allExposed.filter(item => !item.hasValidPhone),
    [allExposed]
  );

  const [selectedIds, setSelectedIds] = useState(() =>
    validRecipients.map(item => item.farm.farm_id)
  );
  const [dispatching, setDispatching] = useState(false);
  const [results, setResults] = useState({}); // { [farm_id]: { status, detail, simulated } }
  const [broadcastSummary, setBroadcastSummary] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    async function loadAccount() {
      const { data, error } = await getSmsAccountStatus();
      if (!active) return;
      if (error) {
        setAccountErr(error);
      } else {
        setAccountInfo(data);
      }
      setCheckingAccount(false);
    }
    loadAccount();
    return () => { active = false; };
  }, [isOpen]);

  const selectedRecipients = useMemo(
    () => validRecipients.filter(item => selectedIds.includes(item.farm.farm_id)),
    [validRecipients, selectedIds]
  );

  const sampleAutoMessage = useMemo(() => {
    const first = selectedRecipients[0] || validRecipients[0];
    if (!first) {
      return buildBufferZoneSms({
        farmName: 'Target Farm',
        diseaseName: 'ASF',
        distanceKm: 0.8,
        zoneType: 'quarantine',
      });
    }
    return buildBufferZoneSms({
      farmName: first.farm.farm_name,
      diseaseName: first.nearestOutbreak?.latest_disease || 'Disease Alert',
      distanceKm: first.minDistance,
      zoneType: first.zoneType,
    });
  }, [selectedRecipients, validRecipients]);

  const activeMetrics = useMemo(
    () => getSmsMetrics(messageMode === 'auto' ? sampleAutoMessage : customMessage),
    [messageMode, sampleAutoMessage, customMessage]
  );

  const estimatedCredits = selectedRecipients.length * activeMetrics.credits;

  function toggleRecipient(farmId) {
    if (dispatching) return;
    setSelectedIds(prev =>
      prev.includes(farmId) ? prev.filter(id => id !== farmId) : [...prev, farmId]
    );
  }

  async function handleDispatch() {
    if (selectedRecipients.length === 0 || dispatching) return;
    setDispatching(true);
    setBroadcastSummary(null);

    let sentCount = 0;
    let simulatedCount = 0;
    let failedCount = 0;

    for (const item of selectedRecipients) {
      const farmId = item.farm.farm_id;
      const msgText =
        messageMode === 'auto'
          ? buildBufferZoneSms({
              farmName: item.farm.farm_name,
              diseaseName: item.nearestOutbreak?.latest_disease || 'Disease Alert',
              distanceKm: item.minDistance,
              zoneType: item.zoneType,
            })
          : customMessage;

      setResults(prev => ({
        ...prev,
        [farmId]: { status: 'sending', detail: 'Dispatching...', simulated: false },
      }));

      const { data, error } = await sendSmsAlert({
        number: item.normalizedPhone,
        message: msgText,
      });

      if (error) {
        failedCount += 1;
        setResults(prev => ({
          ...prev,
          [farmId]: { status: 'failed', detail: error, simulated: false },
        }));
      } else if (data?.simulated) {
        simulatedCount += 1;
        setResults(prev => ({
          ...prev,
          [farmId]: {
            status: 'simulated',
            detail: data.gatewayStatus || 'Queued (Pending Gateway Approval)',
            simulated: true,
          },
        }));
      } else {
        sentCount += 1;
        setResults(prev => ({
          ...prev,
          [farmId]: {
            status: 'sent',
            detail: 'Delivered to Telco Gateway',
            simulated: false,
          },
        }));
      }
    }

    await writeAuditLog({
      userId: profile?.user_id,
      action: `SMS Broadcast triggered for ${selectedRecipients.length} buffer-zone farm(s) — Sent: ${sentCount}, Queued/Pending: ${simulatedCount}, Failed: ${failedCount}`,
      targetTable: 'outbreak_alerts',
      targetId: 'sms_broadcast',
    });

    setBroadcastSummary({
      total: selectedRecipients.length,
      sentCount,
      simulatedCount,
      failedCount,
    });
    setDispatching(false);
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={dispatching ? undefined : onClose}
      title="Emergency SMS Buffer Zone Broadcast"
      size="lg"
      footer={
        <div className={styles.footerBar}>
          <div className={styles.creditEstimate}>
            <span>Estimated Cost:</span>
            <strong>
              {estimatedCredits} {estimatedCredits === 1 ? 'Credit' : 'Credits'}
            </strong>
            <span className={styles.costSub}>
              ({selectedRecipients.length} farms x {activeMetrics.credits} seg)
            </span>
          </div>
          <div className={styles.footerActions}>
            <Button variant="ghost" onClick={onClose} disabled={dispatching}>
              Close
            </Button>
            <Button
              variant="danger"
              onClick={handleDispatch}
              loading={dispatching}
              disabled={selectedRecipients.length === 0 || activeMetrics.length === 0}
            >
              <PaperPlaneTilt size={15} weight="duotone" />
              {dispatching ? 'Broadcasting...' : `Send SMS (${selectedRecipients.length})`}
            </Button>
          </div>
        </div>
      }
    >
      <div className={styles.container}>
        {/* Gateway Status Banner */}
        <div className={styles.gatewayBanner}>
          <div className={styles.gatewayLeft}>
            <Phone size={18} weight="duotone" className={styles.gatewayIcon} />
            <div>
              <p className={styles.gatewayTitle}>
                Semaphore SMS Gateway
                {accountInfo?.account_name ? ` — ${accountInfo.account_name} (#${accountInfo.account_id})` : ''}
              </p>
              <p className={styles.gatewaySub}>
                {checkingAccount
                  ? 'Checking gateway status and balance...'
                  : accountErr
                  ? accountErr
                  : `Status: ${accountInfo?.status ?? 'Unknown'} | Available Balance: ${accountInfo?.credit_balance ?? 0} Credits`}
              </p>
            </div>
          </div>
          {accountInfo?.status === 'Pending' && (
            <span className={styles.pendingPill}>Pending Approval</span>
          )}
        </div>

        {/* Summary banner after dispatch */}
        {broadcastSummary && (
          <div
            className={`${styles.summaryBox} ${
              broadcastSummary.failedCount > 0 && broadcastSummary.sentCount === 0
                ? styles.summaryError
                : broadcastSummary.simulatedCount > 0 && broadcastSummary.sentCount === 0
                ? styles.summaryWarn
                : styles.summarySuccess
            }`}
          >
            {broadcastSummary.sentCount > 0 ? (
              <CheckCircle2 size={18} />
            ) : (
              <Info size={18} />
            )}
            <div>
              <strong>Broadcast Completed</strong>
              <p>
                Sent via Telco: {broadcastSummary.sentCount} | Gateway Pending/Simulated: {broadcastSummary.simulatedCount} | Failed: {broadcastSummary.failedCount}
              </p>
              {broadcastSummary.simulatedCount > 0 && (
                <p className={styles.summaryNote}>
                  Semaphore account #89950 is currently Pending Approval / 0 Credits. Once approved or topped up, dispatches deliver automatically to mobile devices.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Message Template Mode */}
        <div className={styles.section}>
          <div className={styles.sectionHeader}>
            <span className={styles.sectionTitle}>Message Format</span>
            <div className={styles.modeTabs}>
              <button
                type="button"
                className={`${styles.modeTab} ${messageMode === 'auto' ? styles.modeTabActive : ''}`}
                onClick={() => setMessageMode('auto')}
                disabled={dispatching}
              >
                Auto-Personalized (1km / 7km)
              </button>
              <button
                type="button"
                className={`${styles.modeTab} ${messageMode === 'custom' ? styles.modeTabActive : ''}`}
                onClick={() => setMessageMode('custom')}
                disabled={dispatching}
              >
                Custom Advisory
              </button>
            </div>
          </div>

          {messageMode === 'auto' ? (
            <div className={styles.previewBox}>
              <p className={styles.previewLabel}>Sample Personalized SMS (each farmer receives their exact zone & distance):</p>
              <p className={styles.previewText}>{sampleAutoMessage}</p>
            </div>
          ) : (
            <textarea
              className={styles.textarea}
              rows={3}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              disabled={dispatching}
              placeholder="Enter emergency SMS text (keep <= 160 characters for 1 credit)..."
            />
          )}

          <div className={styles.metricsBar}>
            <span>
              Character Budget: <strong>{activeMetrics.length} / 160</strong>
              {!activeMetrics.isSingleCredit && activeMetrics.length > 0 && (
                <span className={styles.multiPartWarn}> (Splits into {activeMetrics.credits} credits per text)</span>
              )}
            </span>
            <span>GSM-7 Standard Text (No Emojis)</span>
          </div>
        </div>

        {/* Recipients Table */}
        <div className={styles.section}>
          <div className={styles.sectionHeader}>
            <span className={styles.sectionTitle}>
              Exposed Buffer-Zone Recipients ({validRecipients.length} reachable)
            </span>
          </div>

          {validRecipients.length === 0 ? (
            <div className={styles.emptyBox}>
              <AlertCircle size={18} />
              <p>No exposed farms in the 1km/7km zones have valid PH mobile numbers (09XXXXXXXXX).</p>
            </div>
          ) : (
            <div className={styles.recipientList}>
              {validRecipients.map(({ farm, minDistance, zoneType, normalizedPhone }) => {
                const isChecked = selectedIds.includes(farm.farm_id);
                const statusInfo = results[farm.farm_id];

                return (
                  <label key={farm.farm_id} className={styles.recipientRow}>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleRecipient(farm.farm_id)}
                      disabled={dispatching}
                    />
                    <div className={styles.recipientMain}>
                      <div className={styles.recipientTop}>
                        <span className={styles.farmName}>{farm.farm_name}</span>
                        <span
                          className={`${styles.zoneTag} ${
                            zoneType === 'quarantine' ? styles.zoneQuarantine : styles.zoneSurveillance
                          }`}
                        >
                          {zoneType === 'quarantine' ? '1km Quarantine' : '7km Surveillance'} ({minDistance.toFixed(2)} km)
                        </span>
                      </div>
                      <div className={styles.recipientMeta}>
                        <span>{farm.barangay_name}</span>
                        <span>|</span>
                        <strong>{normalizedPhone}</strong>
                      </div>
                    </div>

                    {statusInfo && (
                      <span
                        className={`${styles.statusBadge} ${
                          statusInfo.status === 'sent'
                            ? styles.statusSent
                            : statusInfo.status === 'simulated'
                            ? styles.statusSimulated
                            : statusInfo.status === 'failed'
                            ? styles.statusFailed
                            : styles.statusSending
                        }`}
                      >
                        {statusInfo.status === 'sending' && <RefreshCw size={12} className={styles.spin} />}
                        {statusInfo.detail}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          )}

          {unreachableFarms.length > 0 && (
            <div className={styles.unreachableBox}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>{unreachableFarms.length} farm(s) skipped (missing or invalid contact number):</strong>{' '}
                {unreachableFarms.map(u => u.farm.farm_name).join(', ')}. Update their Farm Dossier during next inspection.
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

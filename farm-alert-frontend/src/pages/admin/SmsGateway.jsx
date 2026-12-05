import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Phone,
  PaperPlaneTilt,
  ArrowsClockwise as RefreshCw,
  CheckCircle as CheckCircle2,
  WarningCircle as AlertCircle,
  Warning as AlertTriangle,
  ShieldCheck,
  Info,
  Key,
  Eye,
  EyeSlash,
} from '@phosphor-icons/react';
import Card from '../../components/shared/Card';
import Button from '../../components/shared/Button';
import {
  getSmsAccountStatus,
  sendSmsAlert,
  buildBufferZoneSms,
  getSmsMetrics,
  isValidPhNumber,
  normalizePhNumber,
  sanitizePhPhoneInput,
  getSmsGatewayConfig,
  saveSmsGatewayConfig,
  buildContactDirectory,
  resolveRecipientContact,
  getSmsDispatchHistory,
  logSmsDispatch,
  formatRelativeSmsTime,
} from '../../services/sms';
import { getFarms, getBarangays } from '../../services/farms';
import { useRealtime } from '../../hooks/useRealtime';
import { useAuth } from '../../context/AuthContext';
import styles from './SmsGateway.module.css';

const PRESET_MESSAGES = {
  quarantine: buildBufferZoneSms({
    farmName: 'San Jose Piggery',
    diseaseName: 'African Swine Fever',
    distanceKm: 0.75,
    zoneType: 'quarantine',
  }),
  surveillance: buildBufferZoneSms({
    farmName: 'Dela Cruz Farm',
    diseaseName: 'African Swine Fever',
    distanceKm: 3.4,
    zoneType: 'surveillance',
  }),
  test: '[San Pablo City Veterinary Office] Official test alert via FarmAlert. No reply needed.',
};

export default function SmsGateway() {
  const { profile } = useAuth();
  const [accountInfo, setAccountInfo] = useState(null);
  const [accountErr, setAccountErr] = useState('');
  const [loadingAccount, setLoadingAccount] = useState(true);

  const [phoneInput, setPhoneInput] = useState('');
  const [confirmUnregistered, setConfirmUnregistered] = useState(false);
  const [messageInput, setMessageInput] = useState(PRESET_MESSAGES.test);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [registeredContacts, setRegisteredContacts] = useState([]);
  const [dispatchLog, setDispatchLog] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [logFilter, setLogFilter] = useState('all'); // 'all' | 'registered' | 'unregistered'

  // Admin-only SMS Gateway configuration state (stored in Supabase sms_gateway_config)
  const [cfgProvider, setCfgProvider] = useState('textbee');
  const [cfgBaseUrl, setCfgBaseUrl] = useState('');
  const [cfgApiKey, setCfgApiKey] = useState('');
  const [cfgSenderId, setCfgSenderId] = useState('ServiceSMS');
  const [cfgHasKey, setCfgHasKey] = useState(false);
  const [cfgKeyLast4, setCfgKeyLast4] = useState('');
  const [cfgTableMissing, setCfgTableMissing] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [cfgFeedback, setCfgFeedback] = useState(null);

  const fetchAccount = useCallback(async () => {
    setLoadingAccount(true);
    setAccountErr('');
    const [accRes, cfgRes] = await Promise.all([
      getSmsAccountStatus(),
      getSmsGatewayConfig(),
    ]);
    if (accRes.error) {
      setAccountErr(accRes.error);
    } else {
      setAccountInfo(accRes.data);
    }
    if (cfgRes.tableMissing) {
      setCfgTableMissing(true);
    } else if (cfgRes.data) {
      setCfgTableMissing(false);
      setCfgProvider(cfgRes.data.provider || 'textbee');
      setCfgBaseUrl(cfgRes.data.base_url || '');
      setCfgSenderId(cfgRes.data.sender_id || 'ServiceSMS');
      setCfgHasKey(Boolean(cfgRes.data.has_api_key));
      setCfgKeyLast4(cfgRes.data.key_last4 || '');
    }
    setLoadingAccount(false);
  }, []);

  const loadHistory = useCallback(async () => {
    const { data } = await getSmsDispatchHistory(100);
    setDispatchLog(data ?? []);
    setLoadingHistory(false);
  }, []);

  useRealtime('audit_logs', () => loadHistory());

  useEffect(() => {
    let active = true;
    async function init() {
      const [accRes, cfgRes, farmsRes, brgyRes, histRes] = await Promise.all([
        getSmsAccountStatus(),
        getSmsGatewayConfig(),
        getFarms(),
        getBarangays(),
        getSmsDispatchHistory(100),
      ]);
      if (!active) return;
      if (accRes.error) {
        setAccountErr(accRes.error);
      } else {
        setAccountInfo(accRes.data);
      }
      if (cfgRes.tableMissing) {
        setCfgTableMissing(true);
      } else if (cfgRes.data) {
        setCfgTableMissing(false);
        setCfgProvider(cfgRes.data.provider || 'textbee');
        setCfgBaseUrl(cfgRes.data.base_url || '');
        setCfgSenderId(cfgRes.data.sender_id || 'ServiceSMS');
        setCfgHasKey(Boolean(cfgRes.data.has_api_key));
        setCfgKeyLast4(cfgRes.data.key_last4 || '');
      }

      setRegisteredContacts(buildContactDirectory(farmsRes.data ?? [], brgyRes.data ?? []));
      setDispatchLog(histRes.data ?? []);
      setLoadingHistory(false);
      setLoadingAccount(false);
    }
    init();
    return () => { active = false; };
  }, []);

  const metrics = useMemo(() => getSmsMetrics(messageInput), [messageInput]);
  const phoneValid = useMemo(() => isValidPhNumber(phoneInput), [phoneInput]);
  const normalizedPhone = useMemo(() => normalizePhNumber(phoneInput), [phoneInput]);

  const matchedContact = useMemo(
    () => resolveRecipientContact(normalizedPhone, registeredContacts),
    [normalizedPhone, registeredContacts]
  );

  // Latest successful/queued SMS sent per phone number across all Admins
  const latestSentByPhone = useMemo(() => {
    const map = new Map();
    for (const entry of dispatchLog) {
      if (!entry.number || entry.statusType === 'error') continue;
      if (!map.has(entry.number)) map.set(entry.number, entry);
    }
    return map;
  }, [dispatchLog]);

  const lastSentForPhone = normalizedPhone ? latestSentByPhone.get(normalizedPhone) ?? null : null;

  const filteredLogs = useMemo(() => {
    if (logFilter === 'registered') {
      return dispatchLog.filter((e) => e.classification !== 'Unregistered');
    }
    if (logFilter === 'unregistered') {
      return dispatchLog.filter((e) => e.classification === 'Unregistered');
    }
    return dispatchLog;
  }, [dispatchLog, logFilter]);

  const logCounts = useMemo(() => ({
    all: dispatchLog.length,
    registered: dispatchLog.filter((e) => e.classification !== 'Unregistered').length,
    unregistered: dispatchLog.filter((e) => e.classification === 'Unregistered').length,
  }), [dispatchLog]);

  function handlePhoneChange(nextVal) {
    setPhoneInput(sanitizePhPhoneInput(nextVal));
    setConfirmUnregistered(false);
    setSendError('');
  }

  async function handleSendTest(e) {
    e.preventDefault();
    setSendError('');

    if (!phoneValid) {
      setSendError('Enter a valid Philippine mobile number (e.g. 09171234567).');
      return;
    }
    if (!matchedContact && !confirmUnregistered) {
      setSendError('Please confirm manual CVO outreach before sending SMS to an unregistered number.');
      return;
    }
    if (metrics.length === 0) {
      setSendError('SMS message body cannot be empty.');
      return;
    }

    setSending(true);
    const normalized = normalizedPhone;
    const { data, error } = await sendSmsAlert({
      number: normalized,
      message: metrics.text,
    });

    const classification = matchedContact?.classification || 'Unregistered';
    const contactLabel = matchedContact?.label || '';
    const senderName = profile?.full_name || 'City Veterinarian (Admin)';
    const timestamp = new Date().toLocaleString('en-PH', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    if (error) {
      setSendError(error);
      const entry = {
        id: Date.now(),
        createdAt: new Date().toISOString(),
        timestamp,
        sentBy: senderName,
        number: normalized,
        classification,
        contactLabel,
        text: metrics.text,
        status: 'Failed',
        statusType: 'error',
        detail: error,
      };
      setDispatchLog(prev => [entry, ...prev]);
      await logSmsDispatch({
        userId: profile?.user_id,
        number: normalized,
        classification,
        contactLabel,
        status: 'Failed',
        statusType: 'error',
        detail: error,
        messageText: metrics.text,
        source: 'sms_gateway',
      });
    } else {
      const isLiveDelivered = data?.delivered && !data?.simulated;
      const statusText = isLiveDelivered ? 'Sent via Telco' : data?.gatewayStatus || 'Pending Gateway Approval';
      const statusType = isLiveDelivered ? 'success' : 'warn';
      const detailText = data?.gatewayMessage || 'Message processed through /api/send-sms.';

      const entry = {
        id: Date.now(),
        createdAt: new Date().toISOString(),
        timestamp,
        sentBy: senderName,
        number: normalized,
        classification,
        contactLabel,
        text: metrics.text,
        status: statusText,
        statusType,
        detail: detailText,
      };
      setDispatchLog(prev => [entry, ...prev]);

      await logSmsDispatch({
        userId: profile?.user_id,
        number: normalized,
        classification,
        contactLabel,
        status: statusText,
        statusType,
        detail: detailText,
        messageText: metrics.text,
        source: 'sms_gateway',
      });

      if (isLiveDelivered) {
        fetchAccount();
      }
    }

    setSending(false);
  }

  async function handleSaveConfig(e) {
    e.preventDefault();
    setCfgFeedback(null);
    setSavingCfg(true);

    const { error } = await saveSmsGatewayConfig({
      provider: cfgProvider,
      baseUrl: cfgBaseUrl,
      apiKey: cfgApiKey,
      senderId: cfgSenderId,
      userId: profile?.user_id ?? null,
    });

    setSavingCfg(false);
    if (error) {
      setCfgFeedback({
        type: 'error',
        msg: error.message || 'Failed to save SMS gateway credentials.',
      });
      return;
    }

    setCfgApiKey('');
    setCfgFeedback({
      type: 'success',
      msg: `${cfgProvider === 'textbee' ? 'TextBee' : 'Infobip'} credentials saved securely in Supabase and activated.`,
    });
    await fetchAccount();
  }

  const isPending = accountInfo?.status === 'Pending';
  const isActive = accountInfo?.status === 'Active';

  return (
    <div className={`${styles.page} page-enter`}>
      <header className={styles.pageHeader}>
        <div className={styles.headerLeft}>
          <div className={styles.headerIcon}>
            <Phone size={20} weight="duotone" />
          </div>
          <div>
            <h1 className={styles.pageTitle}>SMS Gateway & Emergency Dispatch</h1>
            <p className={styles.pageSubtitle}>
              Live telecommunications gateway status, quota, and SMS test console for CVO alerts.
            </p>
          </div>
        </div>
        <Button
          id="refresh-sms-status-btn"
          variant="secondary"
          size="sm"
          onClick={fetchAccount}
          loading={loadingAccount}
        >
          <RefreshCw size={14} />
          Refresh Status
        </Button>
      </header>

      {/* Account Error or Setup Notice */}
      {(accountErr || accountInfo?.notice) && (
        <div className={styles.noticeBanner}>
          <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Gateway Status Notice:</strong> {accountErr || accountInfo?.notice}
          </div>
        </div>
      )}

      {/* Top Gateway Overview Cards */}
      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>Gateway Account</span>
          <p className={styles.statValue}>
            {loadingAccount
              ? 'Loading...'
              : accountInfo
              ? `${accountInfo.account_name} (${accountInfo.account_id})`
              : 'SMS Gateway'}
          </p>
          <span className={styles.statHint}>Authenticated via Vercel Serverless Proxy</span>
        </div>

        <div className={styles.statCard}>
          <span className={styles.statLabel}>Account Status</span>
          <div className={styles.statusRow}>
            <span
              className={`${styles.statusPill} ${
                isActive ? styles.pillActive : isPending ? styles.pillPending : styles.pillNeutral
              }`}
            >
              {loadingAccount ? 'Checking...' : accountInfo?.status || 'Unknown'}
            </span>
          </div>
          <span className={styles.statHint}>
            {isPending
              ? 'Complete gateway setup below or ensure your linked device/credits are active.'
              : 'Live SMS delivery enabled for Philippine mobile numbers.'}
          </span>
        </div>

        <div className={styles.statCard}>
          <span className={styles.statLabel}>Available SMS Quota</span>
          <p className={styles.statValue}>
            {loadingAccount
              ? '...'
              : typeof accountInfo?.credit_balance === 'number'
              ? `${accountInfo.credit_balance} Credits`
              : accountInfo?.credit_balance || 'Free Trial'}
          </p>
          <span className={styles.statHint}>1 Credit = 160 GSM-7 characters per recipient</span>
        </div>
      </div>

      {/* Main Content Layout */}
      <div className={styles.contentGrid}>
        {/* Left Column: Diagnostic Test Form + Safeguards */}
        <div className={styles.leftCol}>
          <Card>
            <Card.Header title="Live SMS Diagnostic Test Bench" />
          <Card.Body>
            <form onSubmit={handleSendTest} className={styles.form}>
              {registeredContacts.length > 0 && (
                <div className={styles.fieldGroup}>
                  <label htmlFor="quick-select-registered-contact" className={styles.label}>
                    Quick Select Registered Contact (Optional)
                  </label>
                  <select
                    id="quick-select-registered-contact"
                    className={styles.input}
                    value={matchedContact ? normalizedPhone : ''}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    disabled={sending}
                  >
                    <option value="">-- Enter number manually or pick a registered contact --</option>
                    {registeredContacts.map((c) => {
                      const prev = latestSentByPhone.get(c.phone);
                      const sentTag = prev
                        ? `Sent ${formatRelativeSmsTime(prev.createdAt)}`
                        : 'Not Yet Sent';
                      return (
                        <option key={c.key} value={c.phone}>
                          [{c.classification} | {sentTag}] {c.label} - {c.phone}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className={styles.fieldGroup}>
                <label htmlFor="test-sms-number" className={styles.label}>
                  Recipient Mobile Number (PH Format)
                </label>
                <input
                  id="test-sms-number"
                  type="tel"
                  inputMode="tel"
                  maxLength={13}
                  className={styles.input}
                  placeholder="09171234567"
                  value={phoneInput}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  disabled={sending}
                />
                <span className={styles.fieldHint}>
                  Supports 11-digit Philippine mobile numbers (09XXXXXXXXX or +639XXXXXXXXX).
                </span>

                {phoneValid && matchedContact && (
                  <div className={matchedContact.kind === 'farm' ? styles.matchFarm : styles.matchBarangay}>
                    <ShieldCheck size={15} style={{ flexShrink: 0 }} />
                    <span>
                      {matchedContact.kind === 'farm' ? 'Registered Farm:' : 'Barangay Focal:'} {matchedContact.label}
                    </span>
                  </div>
                )}

                {phoneValid && !matchedContact && (
                  <div className={styles.unregWarnBox}>
                    <div className={styles.unregWarnHeader}>
                      <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>
                        <strong>Not in Farm Registry or Disease Map:</strong> CVO can still reach unregistered backyard raisers, barangay personnel, or test phones manually after confirmation.
                      </span>
                    </div>
                    <label className={styles.confirmCheckLabel}>
                      <input
                        id="confirm-unregistered-sms"
                        type="checkbox"
                        checked={confirmUnregistered}
                        onChange={(e) => {
                          setConfirmUnregistered(e.target.checked);
                          if (e.target.checked) setSendError('');
                        }}
                      />
                      <span>Confirm manual outreach to unregistered number ({normalizedPhone})</span>
                    </label>
                  </div>
                )}

                {phoneValid && !lastSentForPhone && (
                  <div className={styles.sentStatusNone}>
                    <Info size={14} style={{ flexShrink: 0 }} />
                    <span>Dispatch History: Not Yet Sent (no prior SMS recorded for {normalizedPhone})</span>
                  </div>
                )}

                {phoneValid && lastSentForPhone && (
                  <div className={styles.sentStatusPrev}>
                    <div>
                      <strong>Already Sent ({formatRelativeSmsTime(lastSentForPhone.createdAt)}):</strong>{' '}
                      Dispatched by <strong>{lastSentForPhone.sentBy}</strong> ({lastSentForPhone.status}).
                    </div>
                    <span className={styles.sentStatusNote}>
                      No lock applied. You can still send for a new outbreak or follow-up advisory.
                    </span>
                  </div>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <div className={styles.labelRow}>
                  <label htmlFor="test-sms-message" className={styles.label}>
                    Advisory Message Payload
                  </label>
                  <div className={styles.presetBtns}>
                    <button
                      type="button"
                      className={styles.presetBtn}
                      onClick={() => setMessageInput(PRESET_MESSAGES.quarantine)}
                    >
                      1km Alert
                    </button>
                    <button
                      type="button"
                      className={styles.presetBtn}
                      onClick={() => setMessageInput(PRESET_MESSAGES.surveillance)}
                    >
                      7km Advisory
                    </button>
                    <button
                      type="button"
                      className={styles.presetBtn}
                      onClick={() => setMessageInput(PRESET_MESSAGES.test)}
                    >
                      Ping Test
                    </button>
                  </div>
                </div>

                <textarea
                  id="test-sms-message"
                  rows={4}
                  className={styles.textarea}
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  disabled={sending}
                />

                <div className={styles.metricsRow}>
                  <span>
                    Characters: <strong>{metrics.length} / 160</strong> ({metrics.credits}{' '}
                    {metrics.credits === 1 ? 'Credit' : 'Credits'})
                  </span>
                  <span className={metrics.isSingleCredit ? styles.okBudget : styles.warnBudget}>
                    {metrics.isSingleCredit ? 'Single-SMS Budget Optimal' : 'Multi-part SMS'}
                  </span>
                </div>
              </div>

              {sendError && (
                <div className={styles.errorBox}>
                  <AlertCircle size={15} />
                  <span>{sendError}</span>
                </div>
              )}

              <Button
                id="send-test-sms-btn"
                type="submit"
                variant="primary"
                loading={sending}
                disabled={sending}
              >
                <PaperPlaneTilt size={15} weight="duotone" />
                {sending ? 'Dispatching...' : 'Send Test SMS'}
              </Button>
            </form>
          </Card.Body>
        </Card>

          <Card>
            <Card.Header title="Telco Safeguards & Validation Policy" />
            <Card.Body>
              <ul className={styles.safeguardList}>
                <li>
                  <ShieldCheck size={16} color="var(--color-brand)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    <strong>Strict PH Format Filtering:</strong> Farm profiles validate 11-digit Telco prefixes (<code>09XXXXXXXXX</code>) before queueing.
                  </span>
                </li>
                <li>
                  <ShieldCheck size={16} color="var(--color-brand)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    <strong>GSM-7 160-Char Budgeting:</strong> Automatic emoji stripping ensures each farm advisory consumes strictly 1 credit.
                  </span>
                </li>
                <li>
                  <ShieldCheck size={16} color="var(--color-brand)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    <strong>Geospatial Scoping:</strong> Only farms inside the 1km Quarantine or 7km Surveillance zones are included in emergency blasts.
                  </span>
                </li>
              </ul>
            </Card.Body>
          </Card>
        </div>

        {/* Dispatch Log & Gateway Config */}
        <div className={styles.rightCol}>
          <Card>
            <Card.Header title="Shared SMS History & Dispatch Log" />
            <Card.Body>
              <div className={styles.logFilterBar} role="tablist" aria-label="Filter SMS history">
                {[
                  { key: 'all',          label: `All (${logCounts.all})` },
                  { key: 'registered',   label: `Registered (${logCounts.registered})` },
                  { key: 'unregistered', label: `Unregistered (${logCounts.unregistered})` },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={logFilter === tab.key}
                    className={`${styles.logFilterBtn} ${logFilter === tab.key ? styles.logFilterBtnActive : ''}`}
                    onClick={() => setLogFilter(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {loadingHistory ? (
                <p className={styles.emptyLog}>Loading shared SMS dispatch history...</p>
              ) : filteredLogs.length === 0 ? (
                <p className={styles.emptyLog}>
                  No SMS dispatches found in this view. All Admins share real-time sent history here to prevent duplicate alerts.
                </p>
              ) : (
                <ul className={styles.logList}>
                  {filteredLogs.map((entry) => {
                    const clsClass =
                      entry.classification === 'Registered Farm'
                        ? styles.clsPillFarm
                        : entry.classification === 'Barangay Focal'
                        ? styles.clsPillBrgy
                        : styles.clsPillUnreg;
                    return (
                      <li key={entry.id} className={styles.logItem}>
                        <div className={styles.logTop}>
                          <div className={styles.logLeftMeta}>
                            <strong>{entry.number}</strong>
                            <span className={clsClass}>{entry.classification}</span>
                            {entry.contactLabel && (
                              <span className={styles.logContactName}>{entry.contactLabel}</span>
                            )}
                          </div>
                          <span
                            className={`${styles.logBadge} ${
                              entry.statusType === 'success'
                                ? styles.badgeSuccess
                                : entry.statusType === 'warn'
                                ? styles.badgeWarn
                                : styles.badgeError
                            }`}
                          >
                            {entry.statusType === 'success' && <CheckCircle2 size={12} />}
                            {entry.status}
                          </span>
                        </div>
                        <p className={styles.logText}>{entry.text}</p>
                        <div className={styles.logFoot}>
                          <span>Sent by {entry.sentBy}</span>
                          <span>{entry.timestamp}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card.Body>
          </Card>

          <Card>
            <Card.Header title="SMS Gateway Configuration (Admin Only)" />
            <Card.Body>
              {cfgTableMissing ? (
                <p className={styles.emptyLog}>
                  Run migration <code>043_sms_gateway_config.sql</code> in Supabase SQL Editor first to enable secure in-app credential storage.
                </p>
              ) : (
                <form onSubmit={handleSaveConfig} className={styles.form}>
                  <div className={styles.fieldGroup}>
                    <label htmlFor="sms-provider-select" className={styles.label}>
                      SMS Gateway Provider
                    </label>
                    <select
                      id="sms-provider-select"
                      className={styles.input}
                      value={cfgProvider}
                      onChange={(e) => {
                        const next = e.target.value;
                        setCfgProvider(next);
                        setCfgFeedback(null);
                        if (next === 'textbee' && /\.infobip\.com/i.test(cfgBaseUrl)) {
                          setCfgBaseUrl('');
                        }
                      }}
                      disabled={savingCfg}
                    >
                      <option value="textbee">TextBee (Android PH SIM — Bypasses Globe/Smart Blocks)</option>
                      <option value="infobip">Infobip (Cloud API — Requires Registered Sender in PH)</option>
                    </select>
                  </div>

                  {cfgProvider === 'textbee' ? (
                    <div className={styles.fieldGroup}>
                      <label htmlFor="textbee-device-id" className={styles.label}>
                        Android Device ID (Optional)
                      </label>
                      <input
                        id="textbee-device-id"
                        type="text"
                        className={styles.input}
                        placeholder="Leave blank to use default linked Android phone"
                        value={cfgBaseUrl}
                        onChange={(e) => setCfgBaseUrl(e.target.value)}
                        disabled={savingCfg}
                      />
                    </div>
                  ) : (
                    <div className={styles.fieldGroup}>
                      <label htmlFor="infobip-base-url" className={styles.label}>
                        API Base URL
                      </label>
                      <input
                        id="infobip-base-url"
                        type="text"
                        className={styles.input}
                        placeholder="xxxxxx.api.infobip.com"
                        value={cfgBaseUrl}
                        onChange={(e) => setCfgBaseUrl(e.target.value)}
                        disabled={savingCfg}
                      />
                    </div>
                  )}

                  <div className={styles.fieldGroup}>
                    <label htmlFor="gateway-api-key" className={styles.label}>
                      {cfgProvider === 'textbee' ? 'TextBee API Key' : 'Infobip API Key'}{' '}
                      {cfgHasKey ? `(Saved ending in ****${cfgKeyLast4})` : ''}
                    </label>
                    <div className={styles.secretInputRow}>
                      <input
                        id="gateway-api-key"
                        type={showApiKey ? 'text' : 'password'}
                        className={styles.input}
                        placeholder={
                          cfgHasKey
                            ? 'Leave blank to keep existing key, or paste new key'
                            : cfgProvider === 'textbee'
                            ? 'Paste API key from app.textbee.dev'
                            : 'Paste your Infobip API key'
                        }
                        value={cfgApiKey}
                        onChange={(e) => setCfgApiKey(e.target.value)}
                        autoComplete="off"
                        disabled={savingCfg}
                      />
                      <button
                        type="button"
                        className={styles.eyeBtn}
                        onClick={() => setShowApiKey((v) => !v)}
                        aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                      >
                        {showApiKey ? <EyeSlash size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    {cfgProvider === 'textbee' && (
                      <span className={styles.fieldHint}>
                        Install the TextBee app on an Android phone with a local PH SIM, link it at app.textbee.dev, and paste your TextBee API Key here.
                      </span>
                    )}
                  </div>

                  {cfgProvider === 'infobip' && (
                    <div className={styles.fieldGroup}>
                      <label htmlFor="infobip-sender" className={styles.label}>
                        Trial Sender ID
                      </label>
                      <input
                        id="infobip-sender"
                        type="text"
                        className={styles.input}
                        placeholder="ServiceSMS"
                        value={cfgSenderId}
                        onChange={(e) => setCfgSenderId(e.target.value)}
                        disabled={savingCfg}
                      />
                      <span className={styles.fieldHint}>
                        Note: Globe &amp; Smart often block unregistered trial senders like ServiceSMS unless an NTC-registered Sender ID is approved.
                      </span>
                    </div>
                  )}

                  {cfgFeedback && (
                    <div className={cfgFeedback.type === 'error' ? styles.errorBox : styles.successBox}>
                      {cfgFeedback.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                      <span>{cfgFeedback.msg}</span>
                    </div>
                  )}

                  <Button
                    id="save-gateway-cfg-btn"
                    type="submit"
                    variant="secondary"
                    size="sm"
                    loading={savingCfg}
                    disabled={savingCfg}
                  >
                    <Key size={14} />
                    {savingCfg ? 'Saving...' : 'Save Gateway Credentials'}
                  </Button>
                </form>
              )}
            </Card.Body>
          </Card>
        </div>
      </div>
    </div>
  );
}

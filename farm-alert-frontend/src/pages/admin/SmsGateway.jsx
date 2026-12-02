import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Phone,
  PaperPlaneTilt,
  ArrowsClockwise as RefreshCw,
  CheckCircle as CheckCircle2,
  WarningCircle as AlertCircle,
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
  getSmsGatewayConfig,
  saveSmsGatewayConfig,
} from '../../services/sms';
import { writeAuditLog } from '../../services/admin';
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
  test: '[FarmAlert CVO] Diagnostic test alert: SMS gateway integration verified for San Pablo City Veterinary Office.',
};

export default function SmsGateway() {
  const { profile } = useAuth();
  const [accountInfo, setAccountInfo] = useState(null);
  const [accountErr, setAccountErr] = useState('');
  const [loadingAccount, setLoadingAccount] = useState(true);

  const [phoneInput, setPhoneInput] = useState('');
  const [messageInput, setMessageInput] = useState(PRESET_MESSAGES.quarantine);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [dispatchLog, setDispatchLog] = useState(() => {
    try {
      const saved = localStorage.getItem('farmalert_sms_dispatch_log');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('farmalert_sms_dispatch_log', JSON.stringify(dispatchLog.slice(0, 25)));
    } catch {
      // ignore storage quota errors
    }
  }, [dispatchLog]);

  // Admin-only Infobip configuration state (stored in Supabase sms_gateway_config)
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
      setCfgBaseUrl(cfgRes.data.base_url || '');
      setCfgSenderId(cfgRes.data.sender_id || 'ServiceSMS');
      setCfgHasKey(Boolean(cfgRes.data.has_api_key));
      setCfgKeyLast4(cfgRes.data.key_last4 || '');
    }
    setLoadingAccount(false);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      const [accRes, cfgRes] = await Promise.all([
        getSmsAccountStatus(),
        getSmsGatewayConfig(),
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
        setCfgBaseUrl(cfgRes.data.base_url || '');
        setCfgSenderId(cfgRes.data.sender_id || 'ServiceSMS');
        setCfgHasKey(Boolean(cfgRes.data.has_api_key));
        setCfgKeyLast4(cfgRes.data.key_last4 || '');
      }
      setLoadingAccount(false);
    }
    init();
    return () => { active = false; };
  }, []);

  const metrics = useMemo(() => getSmsMetrics(messageInput), [messageInput]);
  const phoneValid = useMemo(() => isValidPhNumber(phoneInput), [phoneInput]);

  async function handleSendTest(e) {
    e.preventDefault();
    setSendError('');

    if (!phoneValid) {
      setSendError('Enter a valid Philippine mobile number (e.g. 09171234567).');
      return;
    }
    if (metrics.length === 0) {
      setSendError('SMS message body cannot be empty.');
      return;
    }

    setSending(true);
    const normalized = normalizePhNumber(phoneInput);
    const { data, error } = await sendSmsAlert({
      number: normalized,
      message: metrics.text,
    });

    const timestamp = new Date().toLocaleTimeString('en-PH', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    if (error) {
      setSendError(error);
      setDispatchLog(prev => [
        {
          id: Date.now(),
          timestamp,
          number: normalized,
          text: metrics.text,
          status: 'Failed',
          detail: error,
          type: 'error',
        },
        ...prev,
      ]);
    } else {
      const isLiveDelivered = data?.delivered && !data?.simulated;
      setDispatchLog(prev => [
        {
          id: Date.now(),
          timestamp,
          number: normalized,
          text: metrics.text,
          status: isLiveDelivered ? 'Sent via Telco' : data?.gatewayStatus || 'Pending Gateway Approval',
          detail: data?.gatewayMessage || 'Message processed through /api/send-sms.',
          type: isLiveDelivered ? 'success' : 'warn',
        },
        ...prev,
      ]);

      await writeAuditLog({
        userId: profile?.user_id,
        action: `Executed SMS Diagnostic Test to ${normalized} (${isLiveDelivered ? 'Delivered' : 'Pending Approval'})`,
        targetTable: 'outbreak_alerts',
        targetId: 'sms_diagnostic',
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
      baseUrl: cfgBaseUrl,
      apiKey: cfgApiKey,
      senderId: cfgSenderId,
      userId: profile?.user_id ?? null,
    });

    setSavingCfg(false);
    if (error) {
      setCfgFeedback({
        type: 'error',
        msg: error.message || 'Failed to save Infobip credentials.',
      });
      return;
    }

    setCfgApiKey('');
    setCfgFeedback({
      type: 'success',
      msg: 'Infobip credentials saved securely in Supabase and activated.',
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
              Infobip cloud telecommunications status, credit balance, and live SMS test console.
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
          <span className={styles.statLabel}>Infobip Account</span>
          <p className={styles.statValue}>
            {loadingAccount
              ? 'Loading...'
              : accountInfo
              ? `${accountInfo.account_name} (${accountInfo.account_id})`
              : 'Infobip SMS Gateway'}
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
              ? 'Verify recipient number in Infobip trial settings or top up account balance.'
              : 'Live SMS delivery enabled via Infobip cloud gateway.'}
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
        {/* Diagnostic Test Form */}
        <Card>
          <Card.Header title="Live SMS Diagnostic Test Bench" />
          <Card.Body>
            <form onSubmit={handleSendTest} className={styles.form}>
              <div className={styles.fieldGroup}>
                <label htmlFor="test-sms-number" className={styles.label}>
                  Recipient Mobile Number (PH Format)
                </label>
                <input
                  id="test-sms-number"
                  type="tel"
                  className={styles.input}
                  placeholder="09171234567"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  disabled={sending}
                />
                <span className={styles.fieldHint}>
                  Supports 11-digit Philippine mobile numbers (09XXXXXXXXX or +639XXXXXXXXX).
                </span>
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

        {/* Dispatch Log & Safeguards */}
        <div className={styles.rightCol}>
          <Card>
            <Card.Header title="Gateway Response & Dispatch Log" />
            <Card.Body>
              {dispatchLog.length === 0 ? (
                <p className={styles.emptyLog}>
                  No test messages dispatched in this session. Use the test bench to verify Infobip SMS connectivity.
                </p>
              ) : (
                <ul className={styles.logList}>
                  {dispatchLog.map((entry) => (
                    <li key={entry.id} className={styles.logItem}>
                      <div className={styles.logTop}>
                        <strong>{entry.number}</strong>
                        <span
                          className={`${styles.logBadge} ${
                            entry.type === 'success'
                              ? styles.badgeSuccess
                              : entry.type === 'warn'
                              ? styles.badgeWarn
                              : styles.badgeError
                          }`}
                        >
                          {entry.type === 'success' && <CheckCircle2 size={12} />}
                          {entry.status}
                        </span>
                      </div>
                      <p className={styles.logText}>{entry.text}</p>
                      <div className={styles.logFoot}>
                        <span>{entry.timestamp}</span>
                        <span>{entry.detail}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card.Body>
          </Card>

          <Card>
            <Card.Header title="Infobip Gateway Configuration (Admin Only)" />
            <Card.Body>
              {cfgTableMissing ? (
                <p className={styles.emptyLog}>
                  Run migration <code>043_sms_gateway_config.sql</code> in Supabase SQL Editor first to enable secure in-app credential storage.
                </p>
              ) : (
                <form onSubmit={handleSaveConfig} className={styles.form}>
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

                  <div className={styles.fieldGroup}>
                    <label htmlFor="infobip-api-key" className={styles.label}>
                      API Key {cfgHasKey ? `(Saved ending in ****${cfgKeyLast4})` : ''}
                    </label>
                    <div className={styles.secretInputRow}>
                      <input
                        id="infobip-api-key"
                        type={showApiKey ? 'text' : 'password'}
                        className={styles.input}
                        placeholder={cfgHasKey ? 'Leave blank to keep existing key, or paste new key' : 'Paste your Infobip API key'}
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
                  </div>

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
                      Default Infobip trial sender is ServiceSMS (or InfoSMS). Credentials are stored in Supabase with Admin-only RLS.
                    </span>
                  </div>

                  {cfgFeedback && (
                    <div className={cfgFeedback.type === 'error' ? styles.errorBox : styles.successBox}>
                      {cfgFeedback.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                      <span>{cfgFeedback.msg}</span>
                    </div>
                  )}

                  <Button
                    id="save-infobip-cfg-btn"
                    type="submit"
                    variant="secondary"
                    size="sm"
                    loading={savingCfg}
                    disabled={savingCfg}
                  >
                    <Key size={14} />
                    {savingCfg ? 'Saving...' : 'Save Infobip Credentials'}
                  </Button>
                </form>
              )}
            </Card.Body>
          </Card>

          <Card>
            <Card.Header title="Telco Safeguards & Validation Policy" />
            <Card.Body>
              <ul className={styles.safeguardList}>
                <li>
                  <ShieldCheck size={16} color="var(--color-brand)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    <strong>Strict PH Format Filtering:</strong> Farm profiles validate 11-digit Telco prefixes (`09XXXXXXXXX`) before queueing.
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
      </div>
    </div>
  );
}

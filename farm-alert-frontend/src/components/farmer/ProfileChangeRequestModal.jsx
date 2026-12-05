import { useState, useMemo } from 'react';
import { Info, WarningCircle as AlertCircle, PaperPlaneTilt } from '@phosphor-icons/react';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import { isValidPhNumber, normalizePhNumber, sanitizePhPhoneInput } from '../../services/sms';
import { submitFarmChangeRequest } from '../../services/farmChangeRequests';
import { useAuth } from '../../context/AuthContext';
import styles from './ProfileChangeRequestModal.module.css';

export default function ProfileChangeRequestModal({
  isOpen,
  onClose,
  farm,
  hasActiveIncident = false,
  onSubmitted,
}) {
  const { profile, session } = useAuth();

  const typeName = farm?.livestock_type_name || '';
  const hasSwine = typeName === 'Swine' || typeName === 'Both';
  const hasPoultry = typeName === 'Poultry' || typeName === 'Both';
  const hasBreakdown = hasSwine || hasPoultry;

  const [farmName, setFarmName] = useState(() => farm?.farm_name ?? '');
  const [ownerName, setOwnerName] = useState(() => farm?.owner_name ?? '');
  const [contactNumber, setContactNumber] = useState(() => farm?.contact_number ?? '');
  const [maleSwine, setMaleSwine] = useState(() =>
    farm?.male_swine_population != null ? String(farm.male_swine_population) : '0'
  );
  const [femaleSwine, setFemaleSwine] = useState(() =>
    farm?.female_swine_population != null ? String(farm.female_swine_population) : '0'
  );
  const [malePoultry, setMalePoultry] = useState(() =>
    farm?.male_population != null ? String(farm.male_population) : '0'
  );
  const [femalePoultry, setFemalePoultry] = useState(() =>
    farm?.female_population != null ? String(farm.female_population) : '0'
  );
  const [directHeadCount, setDirectHeadCount] = useState(() =>
    farm?.head_count != null ? String(farm.head_count) : '0'
  );
  const [status, setStatus] = useState(() =>
    farm?.status === 'Temporarily Closed' ? 'Temporarily Closed' : 'Active/Quarantine'
  );
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const computedHeadCount = useMemo(() => {
    if (!hasBreakdown) {
      const parsed = parseInt(directHeadCount, 10);
      return Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    }
    const ms = hasSwine ? Math.max(0, parseInt(maleSwine, 10) || 0) : 0;
    const fs = hasSwine ? Math.max(0, parseInt(femaleSwine, 10) || 0) : 0;
    const mp = hasPoultry ? Math.max(0, parseInt(malePoultry, 10) || 0) : 0;
    const fp = hasPoultry ? Math.max(0, parseInt(femalePoultry, 10) || 0) : 0;
    return ms + fs + mp + fp;
  }, [hasBreakdown, hasSwine, hasPoultry, directHeadCount, maleSwine, femaleSwine, malePoultry, femalePoultry]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const cleanName = farmName.trim();
    const cleanOwner = ownerName.trim();
    const trimmedPhone = contactNumber.trim();

    if (!cleanName) {
      setError('Farm name cannot be empty.');
      return;
    }
    if (!cleanOwner) {
      setError('Owner / caretaker name cannot be empty.');
      return;
    }
    if (trimmedPhone && !isValidPhNumber(trimmedPhone)) {
      setError('Please enter a valid 11-digit Philippine mobile number (e.g. 09171234567).');
      return;
    }
    if (!reason.trim()) {
      setError('Please enter the reason for requesting this profile change.');
      return;
    }

    const requestedChanges = {
      farm_name: cleanName,
      owner_name: cleanOwner,
      contact_number: trimmedPhone ? normalizePhNumber(trimmedPhone) : null,
      head_count: computedHeadCount,
      status: hasActiveIncident ? (farm?.status || 'Active/Quarantine') : status,
    };

    if (hasSwine) {
      requestedChanges.male_swine_population = Math.max(0, parseInt(maleSwine, 10) || 0);
      requestedChanges.female_swine_population = Math.max(0, parseInt(femaleSwine, 10) || 0);
    }
    if (hasPoultry) {
      requestedChanges.male_population = Math.max(0, parseInt(malePoultry, 10) || 0);
      requestedChanges.female_population = Math.max(0, parseInt(femalePoultry, 10) || 0);
    }

    setSubmitting(true);
    const { data, error: submitErr } = await submitFarmChangeRequest({
      farm,
      requestedChanges,
      reason,
      userId: profile?.user_id ?? null,
      userEmail: session?.user?.email ?? null,
    });
    setSubmitting(false);

    if (submitErr) {
      setError(submitErr.message || 'Failed to submit change request.');
      return;
    }

    onSubmitted?.(data);
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? undefined : onClose}
      title={`Request Profile Update — ${farm?.farm_name || 'My Farm'}`}
      size="lg"
    >
      <form onSubmit={handleSubmit} className={styles.form}>
        <div className={styles.infoBanner}>
          <Info size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>Maker-Checker Governance:</strong> Changes submitted here are sent for{' '}
            <strong>City Veterinarian (Admin)</strong> approval and recorded in Audit Logs. GPS coordinates, barangay classification, quarantine locks, and biosecurity compliance can only be modified by CVO personnel.
          </div>
        </div>

        <div className={styles.gridTwo}>
          <div className={styles.field}>
            <label htmlFor="req-farm-name" className={styles.label}>Farm Name</label>
            <input
              id="req-farm-name"
              type="text"
              className={styles.input}
              value={farmName}
              onChange={(e) => setFarmName(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="req-owner-name" className={styles.label}>Owner / Caretaker Name</label>
            <input
              id="req-owner-name"
              type="text"
              className={styles.input}
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              disabled={submitting}
            />
          </div>
        </div>

        <div className={styles.gridTwo}>
          <div className={styles.field}>
            <label htmlFor="req-contact-number" className={styles.label}>
              Mobile Number (For SMS Alerts)
            </label>
            <input
              id="req-contact-number"
              type="tel"
              inputMode="tel"
              maxLength={13}
              className={styles.input}
              placeholder="09171234567"
              value={contactNumber}
              onChange={(e) => setContactNumber(sanitizePhPhoneInput(e.target.value))}
              disabled={submitting}
            />
            <span className={styles.hint}>11-digit PH mobile format (09XXXXXXXXX).</span>
          </div>

          <div className={styles.field}>
            <label htmlFor="req-farm-status" className={styles.label}>Operational Status</label>
            <select
              id="req-farm-status"
              className={styles.input}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              disabled={submitting || hasActiveIncident}
            >
              <option value="Active/Quarantine">Active / Operational</option>
              <option value="Temporarily Closed">Temporarily Closed / Vacant</option>
            </select>
            {hasActiveIncident && (
              <span className={styles.warnHint}>Status locked while an active incident or quarantine exists.</span>
            )}
          </div>
        </div>

        <div className={styles.populationBox}>
          <div className={styles.popHeader}>
            <span className={styles.label}>Livestock Population Update</span>
            <span className={styles.totalBadge}>Proposed Total: {computedHeadCount.toLocaleString()} heads</span>
          </div>

          {!hasBreakdown ? (
            <div className={styles.field}>
              <label htmlFor="req-head-count" className={styles.label}>Total Head Count</label>
              <input
                id="req-head-count"
                type="number"
                min="0"
                className={styles.input}
                value={directHeadCount}
                onChange={(e) => setDirectHeadCount(e.target.value)}
                disabled={submitting}
              />
            </div>
          ) : (
            <div className={styles.gridTwo}>
              {hasSwine && (
                <>
                  <div className={styles.field}>
                    <label htmlFor="req-male-swine" className={styles.label}>Male Swine Count</label>
                    <input
                      id="req-male-swine"
                      type="number"
                      min="0"
                      className={styles.input}
                      value={maleSwine}
                      onChange={(e) => setMaleSwine(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="req-female-swine" className={styles.label}>Female Swine Count</label>
                    <input
                      id="req-female-swine"
                      type="number"
                      min="0"
                      className={styles.input}
                      value={femaleSwine}
                      onChange={(e) => setFemaleSwine(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </>
              )}
              {hasPoultry && (
                <>
                  <div className={styles.field}>
                    <label htmlFor="req-male-poultry" className={styles.label}>Male Poultry Count</label>
                    <input
                      id="req-male-poultry"
                      type="number"
                      min="0"
                      className={styles.input}
                      value={malePoultry}
                      onChange={(e) => setMalePoultry(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="req-female-poultry" className={styles.label}>Female Poultry Count</label>
                    <input
                      id="req-female-poultry"
                      type="number"
                      min="0"
                      className={styles.input}
                      value={femalePoultry}
                      onChange={(e) => setFemalePoultry(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor="req-reason" className={styles.label}>
            Reason / Supporting Notes *
          </label>
          <textarea
            id="req-reason"
            rows={3}
            className={styles.textarea}
            placeholder="e.g. Changed registered mobile SIM card, or sold 25 finisher hogs on Dec 1."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={submitting}
          />
        </div>

        {error && (
          <div className={styles.errorBox}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <div className={styles.actions}>
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button id="submit-profile-change-btn" type="submit" variant="primary" loading={submitting}>
            <PaperPlaneTilt size={15} weight="duotone" />
            {submitting ? 'Submitting Request...' : 'Submit for Admin Approval'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

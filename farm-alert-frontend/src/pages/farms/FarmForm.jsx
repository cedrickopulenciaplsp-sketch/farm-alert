import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Tractor,
  FloppyDisk as Save,
  Trash as Trash2,
  WarningCircle as AlertCircle,
  CheckCircle as CheckCircle2,
} from '@phosphor-icons/react';
import {
  getFarmById,
  createFarm,
  updateFarm,
  deleteFarm,
  getBarangays,
  getLivestockTypes,
} from '../../services/farms';
import { writeAuditLog } from '../../services/admin';
import { useAuth } from '../../context/AuthContext';
import { getComplianceLogs } from '../../services/compliance';
import Button from '../../components/shared/Button';
import Card from '../../components/shared/Card';
import { Input, Select } from '../../components/shared/FormElements';
import BarangaySelect from '../../components/shared/BarangaySelect';
import Modal from '../../components/shared/Modal';
import LocationPicker from '../../components/shared/LocationPicker';
import styles from './FarmForm.module.css';

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
const PH_PHONE_RE = /^(09|\+639)\d{9}$/;
const EMAIL_RE    = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * DA-BAI nomenclature for unnamed backyard holdings:
 * if no enterprise name is given, the holding is identified by its owner.
 */
function resolveFarmName(farmName, ownerName) {
  const name = (farmName ?? '').trim();
  if (name) return name;
  return `${(ownerName ?? '').trim()} Backyard Holding`;
}

function validate(fields, typeName) {
  const errors = {};
  const isPoultryFarm = typeName === 'Poultry' || typeName === 'Both';
  const isSwineAnimal = typeName === 'Swine'  || typeName === 'Both';

  // Farm name is optional — backyard raisers fall back to "[Owner] Backyard Holding"
  if (!fields.owner_name.trim())
    errors.owner_name = 'Owner name is required.';

  if (fields.farmer_email && !EMAIL_RE.test(fields.farmer_email.trim()))
    errors.farmer_email = 'Enter a valid email address (e.g. juan.delacruz@gmail.com).';

  if (!fields.barangay_id)
    errors.barangay_id = 'Please select a barangay.';

  if (!fields.livestock_type_id)
    errors.livestock_type_id = 'Please select a livestock type.';

  if (fields.contact_number && !PH_PHONE_RE.test(fields.contact_number.trim()))
    errors.contact_number = 'Enter a valid PH number (e.g. 09171234567).';

  if (fields.latitude && (isNaN(Number(fields.latitude)) ||
      Number(fields.latitude) < -90 || Number(fields.latitude) > 90))
    errors.latitude = 'Latitude must be between –90 and 90.';

  if (fields.longitude && (isNaN(Number(fields.longitude)) ||
      Number(fields.longitude) < -180 || Number(fields.longitude) > 180))
    errors.longitude = 'Longitude must be between –180 and 180.';

  // Swine sex-disaggregated validation (Swine or Both)
  if (isSwineAnimal) {
    if (fields.male_swine_population !== '' && (isNaN(Number(fields.male_swine_population)) || Number(fields.male_swine_population) < 0))
      errors.male_swine_population = 'Male swine population must be 0 or more.';
    if (fields.female_swine_population !== '' && (isNaN(Number(fields.female_swine_population)) || Number(fields.female_swine_population) < 0))
      errors.female_swine_population = 'Female swine population must be 0 or more.';
  }

  // Poultry-specific validation (Poultry or Both)
  if (isPoultryFarm) {
    if (!fields.production_type)
      errors.production_type = 'Please select a production type.';
    if (fields.production_type === 'Others' && !fields.production_type_other.trim())
      errors.production_type_other = 'Please specify the production type.';
    if (!fields.facility_status)
      errors.facility_status = 'Please select facility status.';
    if (fields.male_population !== '' && (isNaN(Number(fields.male_population)) || Number(fields.male_population) < 0))
      errors.male_population = 'Male bird population must be 0 or more.';
    if (fields.female_population !== '' && (isNaN(Number(fields.female_population)) || Number(fields.female_population) < 0))
      errors.female_population = 'Female bird population must be 0 or more.';
  }

  return errors;
}

// ---------------------------------------------------------------------------
// Initial form state factory
// ---------------------------------------------------------------------------
function blankForm() {
  return {
    farm_name:                '',
    owner_name:               '',
    facility_address:         '',
    barangay_id:              '',
    livestock_type_id:        '',
    head_count:               '',
    contact_number:           '',
    farmer_email:             '',
    latitude:                 '',
    longitude:                '',
    status:                   'Active/Quarantine',
    // Swine sex-disaggregated (nullable)
    male_swine_population:    '',
    female_swine_population:  '',
    // Poultry-specific (nullable)
    production_type:          '',
    production_type_other:    '',
    facility_status:          '',
    male_population:          '',
    female_population:        '',
  };
}

// ---------------------------------------------------------------------------
// FarmForm — create & edit mode
// ---------------------------------------------------------------------------
export default function FarmForm() {
  const navigate  = useNavigate();
  const { id }    = useParams();   // undefined when creating
  const isEdit    = !!id;
  const { profile } = useAuth();

  // Form state
  const [fields, setFields]         = useState(blankForm());
  const [errors, setErrors]         = useState({});
  const [touched, setTouched]       = useState({});

  // Reference data
  const [barangays, setBarangays]           = useState([]);
  const [livestockTypes, setLivestockTypes] = useState([]);
  const [complianceLogs, setComplianceLogs] = useState([]);

  // Page state
  const [loading, setLoading]         = useState(false);
  const [pageLoading, setPageLoading] = useState(isEdit);
  const [pageError, setPageError]     = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  // Delete modal
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting]               = useState(false);

  // ---------------------------------------------------------------------------
  // Load reference data + (if edit) existing farm data
  // ---------------------------------------------------------------------------
  useEffect(() => {
    async function load() {
      // Always load dropdowns
      const [bRes, ltRes] = await Promise.all([getBarangays(), getLivestockTypes()]);
      if (!bRes.error)  setBarangays(bRes.data ?? []);
      if (!ltRes.error) {
        const sortedTypes = [...(ltRes.data ?? [])].sort((a, b) => {
          if (a.type_name === 'Both') return 1;
          if (b.type_name === 'Both') return -1;
          if (a.type_name === 'Swine' && b.type_name === 'Poultry') return -1;
          if (a.type_name === 'Poultry' && b.type_name === 'Swine') return 1;
          return a.type_name.localeCompare(b.type_name);
        });
        setLivestockTypes(sortedTypes);
      }

      // If editing, also fetch farm data
      if (isEdit) {
        const { data, error } = await getFarmById(id);
        if (error) {
          setPageError(error.message);
        } else if (data) {
          setFields({
            farm_name:               data.farm_name               ?? '',
            owner_name:              data.owner_name              ?? '',
            facility_address:        data.facility_address        ?? '',
            barangay_id:             String(data.barangay_id      ?? ''),
            livestock_type_id:       String(data.livestock_type_id ?? ''),
            head_count:              data.head_count    != null  ? String(data.head_count)    : '',
            contact_number:          data.contact_number          ?? '',
            farmer_email:            data.farmer_email            ?? '',
            latitude:                data.latitude      != null  ? String(data.latitude)      : '',
            longitude:               data.longitude     != null  ? String(data.longitude)     : '',
            status:                  data.status                  ?? 'Active',
            // Swine sex-disaggregated
            male_swine_population:   data.male_swine_population   != null ? String(data.male_swine_population)   : '',
            female_swine_population: data.female_swine_population != null ? String(data.female_swine_population) : '',
            // Poultry-specific
            production_type:         data.production_type         ?? '',
            production_type_other:   data.production_type_other   ?? '',
            facility_status:         data.facility_status         ?? '',
            male_population:         data.male_population     != null ? String(data.male_population)   : '',
            female_population:       data.female_population   != null ? String(data.female_population) : '',
          });
        }
        
        const { data: logsData } = await getComplianceLogs({ farmId: id });
        if (logsData) setComplianceLogs(logsData);
        
        setPageLoading(false);
      }
    }
    load();
  }, [id, isEdit]);

  // ---------------------------------------------------------------------------
  // Field change handler — clears the touched+error for that field on change
  // ---------------------------------------------------------------------------
  function handleChange(e) {
    const { name, value } = e.target;
    const updatedFields = { ...fields, [name]: value };
    if (name === 'production_type' && value !== 'Others') {
      updatedFields.production_type_other = '';
    }

    // Task 1.4: Auto-fill coordinates when Barangay is selected
    if (name === 'barangay_id' && value) {
      const selectedBrgy = barangays.find(b => String(b.barangay_id) === String(value));
      if (selectedBrgy && selectedBrgy.latitude != null && selectedBrgy.longitude != null) {
        updatedFields.latitude  = String(Number(selectedBrgy.latitude).toFixed(6));
        updatedFields.longitude = String(Number(selectedBrgy.longitude).toFixed(6));
      }
    }

    setFields(updatedFields);
    // Re-validate just this field on change if already touched
    if (touched[name]) {
      const tn = livestockTypes.find(lt => String(lt.livestock_type_id) === String(updatedFields.livestock_type_id))?.type_name ?? '';
      const newErrors = validate(updatedFields, tn);
      setErrors(prev => ({ ...prev, [name]: newErrors[name] }));
    }
  }

  function handleBlur(e) {
    const { name } = e.target;
    setTouched(prev => ({ ...prev, [name]: true }));
    const updatedFields = { ...fields, [name]: e.target.value };
    const tn = livestockTypes.find(lt => String(lt.livestock_type_id) === String(updatedFields.livestock_type_id))?.type_name ?? '';
    const newErrors = validate(updatedFields, tn);
    setErrors(prev => ({ ...prev, [name]: newErrors[name] }));
  }

  // ---------------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------------
  async function handleSubmit(e) {
    e.preventDefault();
    // Mark all fields as touched and validate all
    const allTouched = Object.fromEntries(Object.keys(fields).map(k => [k, true]));
    setTouched(allTouched);
    const allErrors = validate(fields, selectedType?.type_name);
    setErrors(allErrors);

    if (Object.keys(allErrors).length > 0) return;

    setLoading(true);
    setSubmitError(null);

    // Auto-calculate head_count
    const maleSwine   = isSwineAnimal ? (Number(fields.male_swine_population)   || 0) : 0;
    const femaleSwine = isSwineAnimal ? (Number(fields.female_swine_population) || 0) : 0;
    const maleBirds   = isPoultryFarm ? (Number(fields.male_population)         || 0) : 0;
    const femaleBirds = isPoultryFarm ? (Number(fields.female_population)       || 0) : 0;
    const totalHead   = maleSwine + femaleSwine + maleBirds + femaleBirds;

    // Build payload
    const payload = {
      farm_name:         resolveFarmName(fields.farm_name, fields.owner_name),
      owner_name:        fields.owner_name.trim(),
      farmer_email:      fields.farmer_email.trim().toLowerCase() || null,
      facility_address:  fields.facility_address.trim() || null,
      barangay_id:       Number(fields.barangay_id),
      livestock_type_id: Number(fields.livestock_type_id),
      head_count:        totalHead,
      status:            fields.status,
      contact_number:    fields.contact_number.trim() || null,
      latitude:          fields.latitude  !== '' ? Number(fields.latitude)  : null,
      longitude:         fields.longitude !== '' ? Number(fields.longitude) : null,
      // Swine sex-disaggregated
      male_swine_population:   isSwineAnimal && fields.male_swine_population   !== '' ? maleSwine   : null,
      female_swine_population: isSwineAnimal && fields.female_swine_population !== '' ? femaleSwine : null,
      swine_population:        isSwineAnimal ? (maleSwine + femaleSwine) : null,
      // Poultry-specific
      production_type:       isPoultryFarm ? (fields.production_type || null)       : null,
      production_type_other: isPoultryFarm && fields.production_type === 'Others'
                               ? fields.production_type_other.trim() || null
                               : null,
      facility_status:       isPoultryFarm ? (fields.facility_status || null)       : null,
      male_population:       isPoultryFarm && fields.male_population   !== '' ? maleBirds   : null,
      female_population:     isPoultryFarm && fields.female_population !== '' ? femaleBirds : null,
    };

    const { data: savedFarm, error } = isEdit
      ? await updateFarm(id, payload)
      : await createFarm(payload);

    if (!error) {
      // Audit log — human-readable description
      const farmName = payload.farm_name;
      if (isEdit) {
        await writeAuditLog({
          userId:      profile?.user_id,
          action:      `Updated farm '${farmName}' (status: ${payload.status}, livestock: ${selectedType?.type_name ?? 'Unknown'})`,
          targetTable: 'farms',
          targetId:    id,
        });
      } else {
        await writeAuditLog({
          userId:      profile?.user_id,
          action:      `Registered new farm '${farmName}' in ${barangays.find(b => String(b.barangay_id) === String(payload.barangay_id))?.barangay_name ?? 'Unknown Barangay'} (${selectedType?.type_name ?? 'Unknown'})`,
          targetTable: 'farms',
          targetId:    savedFarm?.farm_id ?? null,
        });
      }
    }

    setLoading(false);

    if (error) {
      setSubmitError(error.message);
    } else {
      setSubmitSuccess(true);
      setTimeout(() => navigate('/farms'), 1200);
    }
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------
  async function handleDelete() {
    setDeleting(true);
    const { error } = await deleteFarm(id);
    if (!error) {
      await writeAuditLog({
        userId:      profile?.user_id,
        action:      `Deleted farm '${fields.farm_name}'`,
        targetTable: 'farms',
        targetId:    id,
      });
    }
    setDeleting(false);
    if (error) {
      setSubmitError(error.message);
      setShowDeleteModal(false);
    } else {
      navigate('/farms');
    }
  }

  // ---------------------------------------------------------------------------
  // Error message helper (only show when field is touched)
  // ---------------------------------------------------------------------------
  const fieldError = (name) => (touched[name] ? errors[name] : undefined);

  // Derived livestock type flags
  const selectedType  = livestockTypes.find(
    lt => String(lt.livestock_type_id) === String(fields.livestock_type_id)
  );
  const typeName      = selectedType?.type_name ?? '';
  const isPoultryFarm = typeName === 'Poultry' || typeName === 'Both';
  const isSwineAnimal = typeName === 'Swine'   || typeName === 'Both';
  const isBoth        = typeName === 'Both';
  const hasType       = !!typeName; // any livestock type selected

  // Auto-calculated totals for display
  const swineTotal   = (Number(fields.male_swine_population) || 0) + (Number(fields.female_swine_population) || 0);
  const poultryTotal = (Number(fields.male_population)       || 0) + (Number(fields.female_population)       || 0);
  const computedHeadCount = hasType
    ? (isSwineAnimal ? swineTotal : 0) + (isPoultryFarm ? poultryTotal : 0)
    : null;

  // ---------------------------------------------------------------------------
  // Page-level loading / error
  // ---------------------------------------------------------------------------
  if (pageLoading) {
    return (
      <div className={styles.centeredPage}>
        <div className={styles.loadingPulse} aria-label="Loading farm data…" />
        <p className={styles.loadingText}>Loading farm data…</p>
      </div>
    );
  }

  if (pageError) {
    return (
      <div className={styles.centeredPage}>
        <AlertCircle size={28} className={styles.pageErrorIcon} />
        <p className={styles.pageErrorText}>{pageError}</p>
        <Button variant="ghost" id="back-from-error-btn" onClick={() => navigate('/farms')}>
          <ArrowLeft size={14} /> Back to Farms
        </Button>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className={styles.page}>
      {/* ── Page Header ────────────────────────────────────────────────── */}
      <header className={styles.pageHeader}>
        <button
          id="back-btn"
          className={styles.backBtn}
          onClick={() => navigate('/farms')}
          aria-label="Back to Farm Registry"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Farm Registry
        </button>
        <div className={styles.headerMeta}>
          <div className={styles.headerIcon}>
            <Tractor size={18} aria-hidden="true" />
          </div>
          <div>
            <h1 className={styles.pageTitle}>
              {isEdit ? 'Edit Farm' : 'Register New Farm'}
            </h1>
            <p className={styles.pageSubtitle}>
              {isEdit
                ? 'Update the details of this registered farm.'
                : 'Add a new farm to the registry.'}
            </p>
          </div>
        </div>
      </header>

      {/* ── Form ───────────────────────────────────────────────────────── */}
      <form
        id="farm-form"
        onSubmit={handleSubmit}
        noValidate
        aria-label={isEdit ? 'Edit farm form' : 'Register farm form'}
      >
        {/* Global success / error banners */}
        {submitSuccess && (
          <div className={styles.successBanner} role="alert">
            <CheckCircle2 size={16} aria-hidden="true" />
            {isEdit ? 'Farm updated successfully!' : 'Farm registered successfully!'} Redirecting…
          </div>
        )}
        {submitError && (
          <div className={styles.errorBanner} role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            {submitError}
          </div>
        )}

        <div className={styles.formGrid}>
          {/* ── Column 1: Core Details ─────────────────────────────────── */}
          <Card className={styles.formCard}>
            <Card.Header title="Core Details" />
            <Card.Body className={styles.cardBody}>
              <Input
                id="farm_name"
                name="farm_name"
                label="Farm Name"
                placeholder={
                  fields.owner_name.trim()
                    ? `${fields.owner_name.trim()} Backyard Holding`
                    : 'e.g. San Pedro Swine Farm'
                }
                value={fields.farm_name}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('farm_name')}
                hint={'Optional for backyard raisers — if left blank, saved as "[Owner Name] Backyard Holding"'}
                maxLength={150}
              />
              <Input
                id="owner_name"
                name="owner_name"
                label="Owner Name"
                required
                placeholder="e.g. Juan dela Cruz"
                value={fields.owner_name}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('owner_name')}
                maxLength={150}
              />
              <Input
                id="contact_number"
                name="contact_number"
                label="Contact Number"
                placeholder="09171234567"
                value={fields.contact_number}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('contact_number')}
                hint="Optional — Philippine mobile format (09xxxxxxxxx)"
                maxLength={11}
                type="tel"
                inputMode="numeric"
              />
              <Input
                id="farmer_email"
                name="farmer_email"
                label="Farmer Google Email"
                placeholder="e.g. juan.delacruz@gmail.com"
                value={fields.farmer_email}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('farmer_email')}
                hint="Optional — only needed if the raiser (or a family member) will use the Farmer Portal. Without it, CVO staff logs reports on their behalf."
                maxLength={150}
                type="email"
                autoComplete="off"
              />
              <Select
                id="status"
                name="status"
                label="Farm Status"
                required
                value={fields.status}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('status')}
              >
                <option value="Active/Quarantine">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Temporarily Closed">Temporarily Closed</option>
              </Select>
            </Card.Body>
          </Card>

          {/* ── Column 2: Location & Livestock ────────────────────────── */}
          <Card className={styles.formCard}>
            <Card.Header title="Location & Livestock" />
            <Card.Body className={styles.cardBody}>
              <Input
                id="facility_address"
                name="facility_address"
                label="Facility Address (Street / Purok)"
                placeholder="e.g. Purok 4, Sitio Looban"
                value={fields.facility_address}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('facility_address')}
                hint="Optional — specific street or purok location"
                maxLength={255}
              />
              <BarangaySelect
                id="barangay_id"
                name="barangay_id"
                label="Barangay"
                required
                value={fields.barangay_id}
                barangays={barangays}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('barangay_id')}
                placeholder="Select barangay"
              />
              <Select
                id="livestock_type_id"
                name="livestock_type_id"
                label="Livestock Type"
                required
                value={fields.livestock_type_id}
                onChange={handleChange}
                onBlur={handleBlur}
                error={fieldError('livestock_type_id')}
              >
                  <option value="">Select type</option>
                {livestockTypes.map(lt => (
                  <option key={lt.livestock_type_id} value={lt.livestock_type_id}>
                    {lt.type_name}
                  </option>
                ))}
              </Select>
              {/* Auto-calculated Head Count — shown whenever a type is selected */}
              {hasType && (
                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '0.375rem' }}>
                    Total Head Count <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>(auto-calculated)</span>
                  </label>
                  <div style={{
                    padding: '0.6rem 0.875rem',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-surface-2)',
                    fontSize: 'var(--text-base)',
                    fontWeight: 700,
                    color: 'var(--color-text-primary)',
                    letterSpacing: '0.02em',
                  }}>
                    {computedHeadCount ?? 0}
                  </div>
                  <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: '0.3rem' }}>
                    {isBoth ? 'Male Swine + Female Swine + Male Birds + Female Birds'
                      : isSwineAnimal ? 'Male Swine + Female Swine'
                      : 'Male Birds + Female Birds'}
                  </p>
                </div>
              )}
            </Card.Body>
          </Card>

          {/* ── Swine Details (Swine or Both) ─────────────────────────── */}
          {isSwineAnimal && (
            <Card className={`${styles.formCard} ${styles.swineCard}`}>
              <Card.Header title="Swine Details" />
              <Card.Body className={styles.cardBody}>
                <Input
                  id="male_swine_population"
                  name="male_swine_population"
                  label="Male Swine Population"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={fields.male_swine_population}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={fieldError('male_swine_population')}
                  hint="Number of male swine (boars/barrows)"
                />
                <Input
                  id="female_swine_population"
                  name="female_swine_population"
                  label="Female Swine Population"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={fields.female_swine_population}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={fieldError('female_swine_population')}
                  hint="Number of female swine (sows/gilts)"
                />
              </Card.Body>
            </Card>
          )}

          {/* ── Poultry Details (Poultry or Both) ───────────────────────── */}
          {isPoultryFarm && (
            <Card className={`${styles.formCard} ${styles.poultryCard}`}>
              <Card.Header title="Poultry Details" />
              <Card.Body className={styles.cardBody}>
                <Select
                  id="production_type"
                  name="production_type"
                  label="Type of Production"
                  required
                  value={fields.production_type}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={fieldError('production_type')}
                >
                    <option value="">Select type</option>
                  <option value="Broiler">Broiler</option>
                  <option value="Layer">Layer</option>
                  <option value="Quail">Quail</option>
                  <option value="Duck">Duck</option>
                  <option value="Broiler Breeder">Broiler Breeder</option>
                  <option value="Layer Breeder">Layer Breeder</option>
                  <option value="Others">Others (please specify)</option>
                </Select>

                {fields.production_type === 'Others' && (
                  <Input
                    id="production_type_other"
                    name="production_type_other"
                    label="Please Specify Production Type"
                    required
                    autoFocus
                    placeholder="e.g. Free-range native chicken"
                    value={fields.production_type_other}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    error={fieldError('production_type_other')}
                    maxLength={150}
                  />
                )}

                <Select
                  id="facility_status"
                  name="facility_status"
                  label="Status of Facility"
                  required
                  value={fields.facility_status}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={fieldError('facility_status')}
                >
                  <option value="">Select status</option>
                  <option value="Owned">Owned</option>
                  <option value="Rented/Leased">Rented / Leased</option>
                </Select>

                <Input
                  id="male_population"
                  name="male_population"
                  label="Male Bird Population"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={fields.male_population}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={fieldError('male_population')}
                  hint="Number of male birds on this farm"
                />

                <Input
                  id="female_population"
                  name="female_population"
                  label="Female Bird Population"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={fields.female_population}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={fieldError('female_population')}
                  hint="Number of female birds on this farm"
                />
              </Card.Body>
            </Card>
          )}

          {/* ── Compliance History (Edit Mode Only) ────────────────── */}
          {isEdit && (
            <Card className={styles.formCard}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--color-border)' }}>
                <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 700, margin: 0 }}>Compliance & Evaluation History</h3>
                <Button variant="ghost" size="sm" onClick={() => navigate('/compliance')}>
                  Manage
                </Button>
              </div>
              <Card.Body className={styles.cardBody} style={{ padding: 0 }}>
                {complianceLogs.length === 0 ? (
                  <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                    <p style={{ fontSize: 'var(--text-sm)' }}>No compliance inspections on record.</p>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {complianceLogs.slice(0, 4).map((log, idx) => {
                      const isCompliant = log.compliance_status === 'Compliant';
                      const dotColor = isCompliant ? 'var(--color-success)' : 'var(--color-danger)';
                      const bgColor = isCompliant ? 'var(--color-success-light)' : 'var(--color-danger-light)';

                      return (
                        <div key={log.log_id} style={{
                          display: 'flex', alignItems: 'flex-start', gap: '1rem',
                          padding: '1rem 1.25rem', borderBottom: idx !== Math.min(complianceLogs.length, 4) - 1 ? '1px solid var(--color-border)' : 'none'
                        }}>
                          <div style={{
                            width: '32px', height: '32px', borderRadius: 'var(--radius-sm)',
                            background: bgColor, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                          }}>
                            {isCompliant ? <CheckCircle2 size={16} color={dotColor} /> : <AlertCircle size={16} color={dotColor} />}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                                {log.compliance_status}
                              </span>
                              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                                {new Date(log.evaluation_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                              </span>
                            </div>
                            {log.notes && (
                              <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', lineHeight: 1.4, marginBottom: '6px' }}>
                                {log.notes}
                              </p>
                            )}
                            <p style={{ fontSize: '10px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                              Assessed by {log.users?.full_name || 'Officer'}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card.Body>
            </Card>
          )}

          {/* ── Column 3: Map Coordinates (optional) ──────────────────── */}
          <Card className={`${styles.formCard} ${styles.fullWidth}`}>
            <Card.Header title="Map Coordinates" />
            <Card.Body className={`${styles.cardBody} ${styles.coordsBody}`}>
              <p className={styles.coordsHint}>
                Coordinates auto-filled from Barangay Hall upon selecting a Barangay. Drag or click the pin on the map to pinpoint the exact pen (manual coordinate typing is optional).
              </p>
              <LocationPicker
                latitude={fields.latitude !== '' ? Number(fields.latitude) : null}
                longitude={fields.longitude !== '' ? Number(fields.longitude) : null}
                isApproximatePin={(() => {
                  const selectedBrgy = barangays.find(
                    (b) => String(b.barangay_id) === String(fields.barangay_id)
                  );
                  if (
                    !selectedBrgy ||
                    selectedBrgy.latitude == null ||
                    selectedBrgy.longitude == null ||
                    fields.latitude === '' ||
                    fields.longitude === ''
                  ) {
                    return false;
                  }
                  return (
                    Math.abs(Number(fields.latitude) - Number(selectedBrgy.latitude)) < 0.00015 &&
                    Math.abs(Number(fields.longitude) - Number(selectedBrgy.longitude)) < 0.00015
                  );
                })()}
                onChange={(lat, lng) => {
                  const latStr = lat != null ? String(lat) : '';
                  const lngStr = lng != null ? String(lng) : '';
                  setFields(prev => ({
                    ...prev,
                    latitude: latStr,
                    longitude: lngStr,
                  }));
                  // Revalidate
                  const newErrors = validate({ ...fields, latitude: latStr, longitude: lngStr }, typeName);
                  setErrors(prev => ({ ...prev, latitude: newErrors.latitude, longitude: newErrors.longitude }));
                }}
              />
              {(fieldError('latitude') || fieldError('longitude')) && (
                <div style={{ color: 'var(--color-danger)', fontSize: 'var(--text-sm)', marginTop: '0.5rem' }}>
                  {fieldError('latitude') || fieldError('longitude')}
                </div>
              )}
            </Card.Body>
          </Card>
        </div>

        {/* ── Footer Actions ─────────────────────────────────────────── */}
        <div className={styles.formFooter}>
          {isEdit && (
            <Button
              id="delete-farm-btn"
              type="button"
              variant="danger"
              size="md"
              onClick={() => setShowDeleteModal(true)}
            >
              <Trash2 size={15} aria-hidden="true" />
              Delete Farm
            </Button>
          )}
          <div className={styles.footerRight}>
            <Button
              id="cancel-btn"
              type="button"
              variant="ghost"
              size="md"
              onClick={() => navigate('/farms')}
            >
              Cancel
            </Button>
            <Button
              id="submit-farm-btn"
              type="submit"
              variant="primary"
              size="md"
              loading={loading}
              disabled={submitSuccess}
            >
              <Save size={15} aria-hidden="true" />
              {isEdit ? 'Save Changes' : 'Register Farm'}
            </Button>
          </div>
        </div>
      </form>

      {/* ── Delete confirmation modal ──────────────────────────────────── */}
      <Modal
        id="delete-confirm-modal"
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title="Delete Farm"
      >
        <p className={styles.modalBody}>
          Are you sure you want to delete <strong>{fields.farm_name}</strong>?
          This action cannot be undone and may affect linked disease reports.
        </p>
        <div className={styles.modalFooter}>
          <Button
            id="cancel-delete-btn"
            variant="ghost"
            onClick={() => setShowDeleteModal(false)}
          >
            Cancel
          </Button>
          <Button
            id="confirm-delete-btn"
            variant="danger"
            loading={deleting}
            onClick={handleDelete}
          >
            <Trash2 size={14} /> Yes, Delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}

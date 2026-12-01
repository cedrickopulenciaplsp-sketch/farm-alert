import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  MagnifyingGlass as Search,
  Funnel as Filter,
  Tractor,
  MapPin,
  Phone,
  PencilSimple as Edit2,
  CaretRight as ChevronRight,
  WarningCircle as AlertCircle,
  ArrowsClockwise as RefreshCw,
  DownloadSimple as Download,
  BookOpenText as BookOpen,
  Clock,
  CheckCircle as CheckCircle2,
  X,
} from '@phosphor-icons/react';
import { getFarms, getBarangays, getLivestockTypes } from '../../services/farms';
import {
  getFarmChangeRequests,
  approveFarmChangeRequest,
  rejectFarmChangeRequest,
  getChangeDiffItems,
} from '../../services/farmChangeRequests';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../hooks/useRealtime';
import { supabase } from '../../lib/supabase';
import Button from '../../components/shared/Button';
import Card from '../../components/shared/Card';
import SkeletonLoader from '../../components/shared/SkeletonLoader';
import { Select } from '../../components/shared/FormElements';
import FarmDossierModal from '../../components/farms/FarmDossierModal';
import styles from './FarmList.module.css';

// ---------------------------------------------------------------------------
// Status badge helper
// ---------------------------------------------------------------------------
function StatusBadge({ status }) {
  const displayStatus = status === 'Active/Quarantine' ? 'Active' : status;
  const cls =
    displayStatus === 'Active' ? styles.badgeActive :
      displayStatus === 'Quarantine' ? styles.badgeQuarantine :
        styles.badgeInactive;
  return (
    <span className={`${styles.badge} ${cls}`}>{displayStatus}</span>
  );
}

// ---------------------------------------------------------------------------
// FarmRow — single table row
// ---------------------------------------------------------------------------
function FarmRow({ farm, onEdit, onViewDossier }) {
  const navigate = useNavigate();

  const handleRowClick = () => navigate(`/farms/${farm.farm_id}/edit`);

  return (
    <tr className={styles.row} onClick={handleRowClick} role="button" tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && handleRowClick()}
      aria-label={`View details for ${farm.farm_name}`}
    >
      <td className={styles.cellMain}>
        <div className={styles.farmName}>
          <div className={styles.farmIcon}>
            <Tractor size={14} aria-hidden="true" />
          </div>
          <div>
            <p className={styles.nameText}>{farm.farm_name}</p>
            <p className={styles.ownerText}>{farm.owner_name}</p>
          </div>
        </div>
      </td>
      <td className={styles.cell}>
        <div className={styles.cellWithIcon}>
          <MapPin size={13} className={styles.cellIcon} aria-hidden="true" />
          <span>{farm.barangay_name}</span>
        </div>
      </td>
      <td className={styles.cell}>
        <span className={styles.typeTag}>{farm.livestock_type_name}</span>
      </td>
      <td className={styles.cell}>
        {farm.contact_number ? (
          <div className={styles.cellWithIcon}>
            <Phone size={13} className={styles.cellIcon} aria-hidden="true" />
            <span>{farm.contact_number}</span>
          </div>
        ) : (
          <span className={styles.noData}>—</span>
        )}
      </td>
      <td className={styles.cell}>
        {farm.head_count != null
          ? <span className={styles.animalCount}>{farm.head_count.toLocaleString()}</span>
          : <span className={styles.noData}>—</span>
        }
      </td>
      <td className={styles.cell}>
        <StatusBadge status={farm.status} />
      </td>
      <td className={styles.cellAction} onClick={(e) => e.stopPropagation()}>
        <button
          id={`dossier-farm-${farm.farm_id}`}
          className={styles.dossierBtn}
          onClick={() => onViewDossier(farm.farm_id)}
          aria-label={`View profile for ${farm.farm_name}`}
          title="View Farm Profile & History"
        >
          <BookOpen size={14} />
          <span>Profile</span>
        </button>
        <button
          id={`edit-farm-${farm.farm_id}`}
          className={styles.editBtn}
          onClick={() => onEdit(farm.farm_id)}
          aria-label={`Edit ${farm.farm_name}`}
          title="Edit farm"
        >
          <Edit2 size={14} />
          <span>Edit</span>
        </button>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------
function EmptyState({ hasFilters, onClear }) {
  return (
    <div className={styles.emptyState}>
      <div className={styles.emptyIcon}>
        <Tractor size={32} aria-hidden="true" />
      </div>
      <h3 className={styles.emptyTitle}>
        {hasFilters ? 'No farms match your filters' : 'No farms registered yet'}
      </h3>
      <p className={styles.emptyDesc}>
        {hasFilters
          ? 'Try adjusting your search or clearing filters.'
          : 'Get started by registering the first farm in the system.'}
      </p>
      {hasFilters && (
        <Button variant="ghost" size="sm" id="clear-filters-btn" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// FarmList — main page
// ---------------------------------------------------------------------------
export default function FarmList() {
  const navigate = useNavigate();
  const { userRole, profile } = useAuth();
  const isAdmin = userRole === 'admin';

  // Data state
  const [farms, setFarms] = useState([]);
  const [barangays, setBarangays] = useState([]);
  const [livestockTypes, setLivestockTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isExporting, setIsExporting] = useState(false);

  // Admin-only Farmer Profile Change Requests state
  const [pendingRequests, setPendingRequests] = useState([]);
  const [reviewNotes, setReviewNotes] = useState({});
  const [processingReqId, setProcessingReqId] = useState(null);
  const [reqFeedback, setReqFeedback] = useState(null);

  // Dossier modal state
  const [dossierFarmId, setDossierFarmId] = useState(null);

  // Filter state
  const [search, setSearch] = useState('');
  const [barangayId, setBarangayId] = useState('');
  const [livestockTypeId, setLivestockTypeId] = useState('');
  const [status, setStatus] = useState('');
  const [sortBy, setSortBy] = useState('name_asc');

  // ---------------------------------------------------------------------------
  // Load reference data (barangays, livestock types) once on mount
  // ---------------------------------------------------------------------------
  useEffect(() => {
    async function loadRefs() {
      const [bRes, ltRes] = await Promise.all([getBarangays(), getLivestockTypes()]);
      if (!bRes.error) setBarangays(bRes.data ?? []);
      if (!ltRes.error) setLivestockTypes(ltRes.data ?? []);
    }
    loadRefs();
  }, []);

  // ---------------------------------------------------------------------------
  // Load farms whenever filters change (debounced for search)
  // ---------------------------------------------------------------------------
  const loadFarms = useCallback(async () => {
    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await getFarms({
      search,
      barangayId: barangayId || null,
      status: status || null,
      sortBy,
    });

    if (fetchError) {
      setError(fetchError.message);
    } else {
      // Client-side livestock type filter (PostgREST can't filter on the view's
      // joined column by FK id directly without extra setup)
      let result = data ?? [];
      if (livestockTypeId) {
        result = result.filter(f => String(f.livestock_type_id) === String(livestockTypeId));
      }
      setFarms(result);
    }
    setLoading(false);
  }, [search, barangayId, livestockTypeId, status, sortBy]);

  // Debounce the search input so we don't fire on every keystroke
  useEffect(() => {
    const timer = setTimeout(loadFarms, 300);
    return () => clearTimeout(timer);
  }, [loadFarms]);

  const loadPendingRequests = useCallback(async () => {
    if (!isAdmin) return;
    const { data } = await getFarmChangeRequests({ status: 'Pending' });
    setPendingRequests(data ?? []);
  }, [isAdmin]);

  useEffect(() => {
    let active = true;
    if (!isAdmin) return () => { active = false; };
    getFarmChangeRequests({ status: 'Pending' }).then(({ data }) => {
      if (active) setPendingRequests(data ?? []);
    });
    return () => { active = false; };
  }, [isAdmin]);

  useRealtime('farm_profile_change_requests', () => {
    if (isAdmin) loadPendingRequests();
  });

  async function handleApproveRequest(req) {
    setProcessingReqId(req.request_id);
    setReqFeedback(null);
    const { error: appErr } = await approveFarmChangeRequest({
      request: req,
      adminUserId: profile?.user_id,
      adminNotes: reviewNotes[req.request_id] || '',
    });
    setProcessingReqId(null);

    if (appErr) {
      setReqFeedback({ type: 'error', msg: appErr.message || 'Failed to approve request.' });
      return;
    }

    setReqFeedback({
      type: 'success',
      msg: `Approved profile changes for ${req.farms?.farm_name || 'farm'} and updated Audit Logs.`,
    });
    loadPendingRequests();
    loadFarms();
  }

  async function handleRejectRequest(req) {
    setProcessingReqId(req.request_id);
    setReqFeedback(null);
    const { error: rejErr } = await rejectFarmChangeRequest({
      request: req,
      adminUserId: profile?.user_id,
      adminNotes: reviewNotes[req.request_id] || '',
    });
    setProcessingReqId(null);

    if (rejErr) {
      setReqFeedback({ type: 'error', msg: rejErr.message || 'Failed to reject request.' });
      return;
    }

    setReqFeedback({
      type: 'success',
      msg: `Rejected profile change request for ${req.farms?.farm_name || 'farm'} and recorded in Audit Logs.`,
    });
    loadPendingRequests();
  }

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  const handleClearFilters = () => {
    setSearch('');
    setBarangayId('');
    setLivestockTypeId('');
    setStatus('');
    setSortBy('name_asc');
  };

  const hasFilters = !!(search || barangayId || livestockTypeId || status || sortBy !== 'name_asc');

  // ---------------------------------------------------------------------------
  // CSV Export — invokes the server-side Edge Function
  // ---------------------------------------------------------------------------
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke(
        'export-farms-csv',
        { body: { search, barangayId: barangayId || null, status: status || null } }
      );
      if (fnError) throw fnError;

      const date = new Date().toISOString().slice(0, 10);
      const blob = data instanceof Blob ? data : new Blob([data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `farms_export_${date}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className={`${styles.page} page-enter`}>
      {/* ── Page Header ─────────────────────────────────────────────────── */}
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>Farm Registry</h1>
          <p className={styles.pageSubtitle}>
            {loading ? 'Loading…' : `${farms.length} farm${farms.length !== 1 ? 's' : ''} registered`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {!loading && farms.length > 0 && (
            <Button
              id="export-farms-btn"
              variant="ghost"
              size="md"
              onClick={handleExport}
              disabled={isExporting}
              title="Export current list to CSV"
            >
              {isExporting ? (
                <>
                  <span style={{
                    width: '14px', height: '14px',
                    border: '2px solid var(--color-border-strong)',
                    borderTopColor: 'var(--color-brand)',
                    borderRadius: '50%',
                    animation: 'spin 0.7s linear infinite',
                    display: 'inline-block',
                  }} />
                  Exporting…
                </>
              ) : (
                <>
                  <Download size={15} aria-hidden="true" />
                  Export CSV
                </>
              )}
            </Button>
          )}
          <Button
            id="add-farm-btn"
            variant="primary"
            size="md"
            onClick={() => navigate('/farms/new')}
          >
            <Plus size={16} aria-hidden="true" />
            Register Farm
          </Button>
        </div>
      </header>

      {/* ── Admin-Only Pending Farmer Profile Change Requests ─────────────── */}
      {isAdmin && (pendingRequests.length > 0 || reqFeedback) && (
        <Card className={styles.requestsCard}>
          <Card.Header title={`Pending Farmer Profile Change Requests (${pendingRequests.length})`}>
            <span className={styles.adminOnlyTag}>Admin Approval Required</span>
          </Card.Header>
          <Card.Body className={styles.requestsBody}>
            {reqFeedback && (
              <div
                className={
                  reqFeedback.type === 'error' ? styles.reqBannerError : styles.reqBannerSuccess
                }
              >
                {reqFeedback.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                <span>{reqFeedback.msg}</span>
              </div>
            )}

            <div className={styles.reqList}>
              {pendingRequests.map((req) => {
                const diffs = getChangeDiffItems(req.requested_changes, req.previous_values);
                const isBusy = processingReqId === req.request_id;
                return (
                  <div key={req.request_id} className={styles.reqItem}>
                    <div className={styles.reqTop}>
                      <div>
                        <strong className={styles.reqFarmName}>
                          {req.farms?.farm_name || 'Farm Holding'}
                        </strong>
                        <span className={styles.reqMeta}>
                          {' '}· Brgy. {req.farms?.barangays?.barangay_name || 'Unknown'} · Requested by{' '}
                          {req.requested_by_email || 'Farmer'} on{' '}
                          {new Date(req.created_at).toLocaleDateString('en-PH', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </span>
                      </div>
                      <span className={styles.reqStatusPill}>
                        <Clock size={12} /> Pending
                      </span>
                    </div>

                    <div className={styles.reqDiffGrid}>
                      {diffs.map((d) => (
                        <div key={d.key} className={styles.reqDiffPill}>
                          <span className={styles.reqDiffLabel}>{d.label}:</span>{' '}
                          <span className={styles.reqDiffOld}>{d.from}</span>{' '}
                          <span>-&gt;</span>{' '}
                          <strong className={styles.reqDiffNew}>{d.to}</strong>
                        </div>
                      ))}
                    </div>

                    <p className={styles.reqReason}>
                      <strong>Farmer Reason:</strong> {req.reason}
                    </p>

                    <div className={styles.reqActionsRow}>
                      <input
                        type="text"
                        className={styles.reqNoteInput}
                        placeholder="Optional CVO verification note or rejection reason..."
                        value={reviewNotes[req.request_id] || ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [req.request_id]: e.target.value }))
                        }
                        disabled={isBusy}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleRejectRequest(req)}
                      >
                        <X size={14} /> Reject
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={isBusy}
                        disabled={isBusy}
                        onClick={() => handleApproveRequest(req)}
                      >
                        <CheckCircle2 size={14} /> Approve &amp; Apply
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card.Body>
        </Card>
      )}

      {/* ── Filters Bar ─────────────────────────────────────────────────── */}
      <Card className={styles.filtersCard}>
        <Card.Body className={styles.filtersBody}>
          {/* Search */}
          <div className={styles.searchWrapper}>
            <Search size={16} className={styles.searchIcon} aria-hidden="true" />
            <input
              id="farm-search"
              type="search"
              className={styles.searchInput}
              placeholder="Search by farm name or owner…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search farms"
            />
          </div>

          {/* Barangay filter */}
          <Select
            id="filter-barangay"
            label=""
            value={barangayId}
            onChange={(e) => setBarangayId(e.target.value)}
            aria-label="Filter by barangay"
            className={styles.filterSelect}
          >
            <option value="">All Barangays</option>
            {barangays.map(b => (
              <option key={b.barangay_id} value={b.barangay_id}>
                {b.barangay_name}
              </option>
            ))}
          </Select>

          {/* Livestock type filter */}
          <Select
            id="filter-livestock-type"
            label=""
            value={livestockTypeId}
            onChange={(e) => setLivestockTypeId(e.target.value)}
            aria-label="Filter by livestock type"
            className={styles.filterSelect}
          >
            <option value="">All Types</option>
            {livestockTypes.map(lt => (
              <option key={lt.livestock_type_id} value={lt.livestock_type_id}>
                {lt.type_name}
              </option>
            ))}
          </Select>

          {/* Status filter */}
          <Select
            id="filter-status"
            label=""
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by status"
            className={styles.filterSelect}
          >
            <option value="">All Status</option>
            <option value="Active/Quarantine">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Temporarily Closed">Temporarily Closed</option>
          </Select>

          {/* Sort By */}
          <Select
            id="filter-sort"
            label=""
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort farms"
            className={styles.sortSelect}
          >
            <option value="name_asc">Name (A – Z)</option>
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </Select>

          {/* Filter icon + clear */}
          <div className={styles.filterActions}>
            <Filter size={15} className={styles.filterIcon} aria-hidden="true" />
            {hasFilters && (
              <button
                id="clear-filters-inline-btn"
                className={styles.clearBtn}
                onClick={handleClearFilters}
                aria-label="Clear all filters"
              >
                Clear
              </button>
            )}
          </div>
        </Card.Body>
      </Card>

      {/* ── Table / States ──────────────────────────────────────────────── */}
      {error ? (
        <Card className={styles.errorCard}>
          <Card.Body className={styles.errorBody}>
            <AlertCircle size={20} className={styles.errorIcon} />
            <p className={styles.errorText}>{error}</p>
            <Button
              id="retry-farms-btn"
              variant="ghost"
              size="sm"
              onClick={loadFarms}
            >
              <RefreshCw size={14} /> Retry
            </Button>
          </Card.Body>
        </Card>
      ) : loading ? (
        <Card className={styles.tableCard}>
          <SkeletonLoader rows={6} columns={7} type="table" />
        </Card>
      ) : farms.length === 0 ? (
        <EmptyState hasFilters={hasFilters} onClear={handleClearFilters} />
      ) : (
        <Card className={styles.tableCard}>
          <div className={styles.tableWrapper}>
            <table className={styles.table} aria-label="Farm registry table">
              <thead>
                <tr>
                  <th className={styles.th}>Farm / Owner</th>
                  <th className={styles.th}>Barangay</th>
                  <th className={styles.th}>Livestock</th>
                  <th className={styles.th}>Contact</th>
                  <th className={styles.th}>Animals</th>
                  <th className={styles.th}>Status</th>
                  <th className={`${styles.th} ${styles.thAction}`}></th>
                </tr>
              </thead>
              <tbody>
                {farms.map(farm => (
                  <FarmRow
                    key={farm.farm_id}
                    farm={farm}
                    onEdit={(id) => navigate(`/farms/${id}/edit`)}
                    onViewDossier={(id) => setDossierFarmId(id)}
                  />
                ))}
              </tbody>
            </table>
          </div>

          {/* Table footer — record count */}
          <div className={styles.tableFooter}>
            <span className={styles.recordCount}>
              Showing {farms.length} record{farms.length !== 1 ? 's' : ''}
              {hasFilters ? ' (filtered)' : ''}
            </span>
          </div>
        </Card>
      )}

      {/* ── Farm 360° Dossier Modal ──────────────────────────────────────── */}
      {dossierFarmId && (
        <FarmDossierModal
          farmId={dossierFarmId}
          onClose={() => setDossierFarmId(null)}
        />
      )}
    </div>
  );
}

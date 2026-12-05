import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  MagnifyingGlass as Search,
  Funnel as Filter,
  ClipboardText as ClipboardList,
  MapPin,
  Bug,
  WarningCircle as AlertCircle,
  ArrowsClockwise as RefreshCw,
  CaretRight as ChevronRight,
  DownloadSimple as Download,
} from '@phosphor-icons/react';
import { getReports } from '../../services/reports';
import { getDiseases } from '../../services/diseases';
import { supabase } from '../../lib/supabase';
import Button from '../../components/shared/Button';
import Card from '../../components/shared/Card';
import SkeletonLoader from '../../components/shared/SkeletonLoader';
import { Select } from '../../components/shared/FormElements';
import Modal from '../../components/shared/Modal';
import ReportForm from '../../components/reports/ReportForm';
import styles from './DiseaseReports.module.css';

// ---------------------------------------------------------------------------
// Species & disease display helpers
// ---------------------------------------------------------------------------
const SPECIES_TABS = [
  { key: 'all',     label: 'All Species' },
  { key: 'Swine',   label: 'Swine' },
  { key: 'Poultry', label: 'Poultry' },
];

const EXTRA_CARD_COLORS = ['#0d9488', '#7c3aed', '#db2777', '#0284c7', '#4f46e5'];
const MAX_COMPACT_DISEASE_CARDS = 5;

function getSpeciesBucket(diseaseName, livestockTypeName) {
  const name = (diseaseName || '').toLowerCase();
  const isSwineOnlyName =
    name.includes('african swine') ||
    /\basf\b/.test(name) ||
    name.includes('foot-and-mouth') ||
    name.includes('foot and mouth') ||
    /\bfmd\b/.test(name) ||
    name.includes('swine cholera') ||
    name.includes('classical swine fever') ||
    name.includes('hog cholera');

  if (isSwineOnlyName) return 'Swine';

  const isPoultryOnlyName =
    name.includes('avian') ||
    name.includes('bird flu') ||
    name.includes('newcastle') ||
    name.includes('fowl') ||
    name.includes('coryza');

  if (isPoultryOnlyName) return 'Poultry';

  const normalizedType = (livestockTypeName || '').trim();
  if (normalizedType === 'Swine' || normalizedType === 'Poultry' || normalizedType === 'Both') {
    return normalizedType;
  }
  return 'Both';
}

function matchesSpeciesTab(diseaseName, livestockTypeName, speciesTab) {
  if (speciesTab === 'all') return true;
  const bucket = getSpeciesBucket(diseaseName, livestockTypeName);
  return bucket === 'Both' || bucket === speciesTab;
}

function formatDiseaseCardLabel(diseaseName) {
  const name = (diseaseName || '').trim();
  const lower = name.toLowerCase();
  if (lower.includes('african swine fever')) return 'ASF';
  if (lower.includes('foot-and-mouth') || lower.includes('foot and mouth')) return 'FMD';
  if (lower.includes('swine cholera') || lower.includes('classical swine fever')) return 'Swine Cholera (CSF)';
  if (lower.includes('avian influenza') || lower.includes('bird flu')) return 'Avian Influenza';
  return name || 'Unspecified Disease';
}

function getDiseaseAccentColor(diseaseName, fallbackIndex = 0) {
  const lower = (diseaseName || '').toLowerCase();
  if (lower.includes('african swine') || /\basf\b/.test(lower)) return '#dc2626';
  if (lower.includes('foot-and-mouth') || lower.includes('foot and mouth') || /\bfmd\b/.test(lower)) return '#ea580c';
  if (lower.includes('swine cholera') || lower.includes('classical swine fever')) return '#d97706';
  if (lower.includes('avian') || lower.includes('bird flu')) return '#ca8a04';
  if (lower.includes('newcastle')) return '#2563eb';
  return EXTRA_CARD_COLORS[fallbackIndex % EXTRA_CARD_COLORS.length];
}

function SpeciesPill({ diseaseName, livestockTypeName }) {
  const label = getSpeciesBucket(diseaseName, livestockTypeName);
  if (!label) return null;
  const cls =
    label === 'Swine'   ? styles.pillSwine :
    label === 'Poultry' ? styles.pillPoultry :
                          styles.pillBoth;
  return <span className={`${styles.speciesPill} ${cls}`}>{label}</span>;
}

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------
function StatusBadge({ status }) {
  const cls =
    status === 'Active'   ? styles.statusActive   :
    status === 'Resolved' ? styles.statusResolved  :
                            styles.statusOther;
  return <span className={`${styles.statusBadge} ${cls}`}>{status}</span>;
}

// ---------------------------------------------------------------------------
// ReportRow — single table row
// ---------------------------------------------------------------------------
function ReportRow({ report }) {
  const navigate = useNavigate();
  const handleClick = () => navigate(`/reports/${report.report_id}`);

  const date = report.date_reported
    ? new Date(report.date_reported).toLocaleDateString('en-PH', {
        year:  'numeric',
        month: 'short',
        day:   'numeric',
      })
    : '—';

  return (
    <tr
      className={styles.row}
      onClick={handleClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && handleClick()}
      aria-label={`View report for ${report.farm_name}`}
    >
      {/* Farm / disease */}
      <td className={styles.cellMain}>
        <div className={styles.reportInfo}>
          <div className={styles.reportIcon}>
            <Bug size={14} aria-hidden="true" />
          </div>
          <div>
            <div className={styles.diseaseNameRow}>
              <p className={styles.primaryText}>{report.disease_name}</p>
              <SpeciesPill
                diseaseName={report.disease_name}
                livestockTypeName={report.livestock_type_name}
              />
            </div>
            <p className={styles.secondaryText}>{report.farm_name}</p>
          </div>
        </div>
      </td>

      {/* Barangay */}
      <td className={styles.cell}>
        <div className={styles.cellWithIcon}>
          <MapPin size={13} className={styles.cellIcon} aria-hidden="true" />
          <span>{report.barangay_name}</span>
        </div>
      </td>

      {/* Affected / Deaths (Task 1.2) */}
      <td className={styles.cell}>
        <span className={styles.statPrimary}>
          {report.animals_affected ?? report.cases ?? 0} sick
        </span>
        {Number(report.mortalities) > 0 && (
          <span className={styles.statDanger}> • {report.mortalities} dead</span>
        )}
      </td>

      {/* Status */}
      <td className={styles.cell}>
        <StatusBadge status={report.status} />
      </td>

      {/* Date reported */}
      <td className={styles.cell}>
        <span className={styles.dateText}>{date}</span>
      </td>

      {/* Encoded by */}
      <td className={styles.cell}>
        <span className={styles.encodedBy}>{report.encoded_by_name ?? '—'}</span>
      </td>

      {/* Chevron */}
      <td className={styles.cellAction}>
        <ChevronRight size={15} className={styles.chevron} aria-hidden="true" />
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
        <ClipboardList size={32} aria-hidden="true" />
      </div>
      <h3 className={styles.emptyTitle}>
        {hasFilters ? 'No reports match your filters' : 'No disease reports yet'}
      </h3>
      <p className={styles.emptyDesc}>
        {hasFilters
          ? 'Try adjusting or clearing your active filters.'
          : 'Submit the first disease report using the button above.'}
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
// DiseaseReports — main page
// ---------------------------------------------------------------------------
export default function DiseaseReports() {
  const [reports,      setReports]      = useState([]);
  const [diseases,     setDiseases]     = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [error,        setError]        = useState(null);
  const [isExporting,  setIsExporting]  = useState(false);

  // Filter state
  const [search,              setSearch]              = useState('');
  const [status,              setStatus]              = useState('');
  const [speciesTab,          setSpeciesTab]          = useState('all');
  const [counterScope,        setCounterScope]        = useState('all'); // 'all' | 'active'
  const [showAllDiseaseCards, setShowAllDiseaseCards] = useState(false);

  // New-report modal
  const [showModal, setShowModal] = useState(false);

  // Load monitored disease library once so summary cards cover every disease (incl. Swine Cholera & newly added ones)
  useEffect(() => {
    let ignore = false;
    getDiseases().then(({ data }) => {
      if (!ignore && Array.isArray(data)) {
        setDiseases(data);
      }
    });
    return () => {
      ignore = true;
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Load reports whenever filters change (client-side search on top of API filters)
  // ---------------------------------------------------------------------------
  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await getReports({
      status:   status   || null,
    });

    if (fetchError) {
      setError(fetchError.message);
      setLoading(false);
      return;
    }

    // Client-side search across farm_name, disease_name, barangay_name
    let result = data ?? [];
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (r) =>
          r.farm_name?.toLowerCase().includes(q)    ||
          r.disease_name?.toLowerCase().includes(q) ||
          r.barangay_name?.toLowerCase().includes(q)
      );
    }

    setReports(result);
    setLoading(false);
  }, [search, status]);

  // Debounce search field
  useEffect(() => {
    const timer = setTimeout(loadReports, 300);
    return () => clearTimeout(timer);
  }, [loadReports]);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  const handleClearFilters = () => {
    setSearch('');
    setStatus('');
    setSpeciesTab('all');
  };

  const handleReportSuccess = () => {
    setShowModal(false);
    loadReports();
  };

  const hasFilters = !!(search || status || speciesTab !== 'all');

  const speciesCounts = useMemo(() => ({
    all:     reports.length,
    Swine:   reports.filter((r) => matchesSpeciesTab(r.disease_name, r.livestock_type_name, 'Swine')).length,
    Poultry: reports.filter((r) => matchesSpeciesTab(r.disease_name, r.livestock_type_name, 'Poultry')).length,
  }), [reports]);

  const visibleReports = useMemo(
    () => reports.filter((r) => matchesSpeciesTab(r.disease_name, r.livestock_type_name, speciesTab)),
    [reports, speciesTab]
  );

  const activeSpeciesReports = useMemo(
    () => visibleReports.filter((r) => r.status === 'Active'),
    [visibleReports]
  );

  // If the table Status filter is explicitly set to Resolved / Under Monitoring, match the table instead of returning 0
  const effectiveScope =
    status === 'Active' ? 'active' :
    status              ? 'all'    :
                          counterScope;

  const counterPool = effectiveScope === 'active' ? activeSpeciesReports : visibleReports;

  // Build dynamic disease counter cards from the Disease Library + any report disease names
  const { diseaseCards, totalStats } = useMemo(() => {
    const byName = new Map();

    diseases.forEach((d) => {
      const ltName = d.livestock_types?.type_name || '';
      if (!matchesSpeciesTab(d.disease_name, ltName, speciesTab)) return;
      const key = (d.disease_name || '').trim();
      if (!key || byName.has(key)) return;
      byName.set(key, {
        diseaseName: key,
        label:       formatDiseaseCardLabel(key),
        livestockType: getSpeciesBucket(key, ltName),
        affected:    0,
        deaths:      0,
        reports:     0,
        activeCount: 0,
      });
    });

    counterPool.forEach((r) => {
      const key = (r.disease_name || '').trim() || 'Unspecified Disease';
      if (!byName.has(key)) {
        byName.set(key, {
          diseaseName: key,
          label:       formatDiseaseCardLabel(key),
          livestockType: getSpeciesBucket(key, r.livestock_type_name),
          affected:    0,
          deaths:      0,
          reports:     0,
          activeCount: 0,
        });
      }
      const entry = byName.get(key);
      entry.affected += Number(r.animals_affected ?? r.cases) || 0;
      entry.deaths   += Number(r.mortalities) || 0;
      entry.reports  += 1;
      if (r.status === 'Active') entry.activeCount += 1;
    });

    const cards = Array.from(byName.values())
      .map((item, idx) => ({
        ...item,
        color: getDiseaseAccentColor(item.diseaseName, idx),
      }))
      .sort((a, b) => (b.affected - a.affected) || (b.reports - a.reports) || a.label.localeCompare(b.label));

    const totals = {
      affected: counterPool.reduce((acc, r) => acc + (Number(r.animals_affected ?? r.cases) || 0), 0),
      deaths:   counterPool.reduce((acc, r) => acc + (Number(r.mortalities) || 0), 0),
      reports:  counterPool.length,
      activeCount: counterPool.filter((r) => r.status === 'Active').length,
    };

    return { diseaseCards: cards, totalStats: totals };
  }, [diseases, counterPool, speciesTab]);

  const reportedDiseaseCards = useMemo(
    () => diseaseCards.filter((card) => card.reports > 0),
    [diseaseCards]
  );

  const visibleDiseaseCards = showAllDiseaseCards
    ? diseaseCards
    : reportedDiseaseCards.slice(0, MAX_COMPACT_DISEASE_CARDS);

  const hiddenDiseaseCount = Math.max(0, diseaseCards.length - visibleDiseaseCards.length);

  // ---------------------------------------------------------------------------
  // CSV Export — invokes the server-side Edge Function
  // ---------------------------------------------------------------------------
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke(
        'export-reports-csv',
        { body: { search, status: status || null } }
      );
      if (fnError) throw fnError;

      const date = new Date().toISOString().slice(0, 10);
      const blob = data instanceof Blob ? data : new Blob([data], { type: 'text/csv;charset=utf-8;' });
      const url  = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `disease_reports_${date}.csv`);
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

      {/* ── Page Header ──────────────────────────────────────────────────── */}
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>Disease Reports</h1>
          <p className={styles.pageSubtitle}>
            {loading
              ? 'Loading…'
              : `${visibleReports.length} report${visibleReports.length !== 1 ? 's' : ''}${hasFilters ? ' (filtered)' : ''}`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {!loading && visibleReports.length > 0 && (
            <Button
              id="export-reports-btn"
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
            id="new-report-btn"
            variant="primary"
            size="md"
            onClick={() => setShowModal(true)}
          >
            <Plus size={16} aria-hidden="true" />
            New Report
          </Button>
        </div>
      </header>

      {/* ── Species Segregation & Counter Scope Toolbar ──────────────────── */}
      <div className={styles.controlsBar}>
        <div className={styles.segmentedTabs} role="tablist" aria-label="Filter reports by species">
          {SPECIES_TABS.map((tab) => {
            const active = speciesTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.segmentedTab} ${active ? styles.segmentedTabActive : ''}`}
                onClick={() => setSpeciesTab(tab.key)}
              >
                <span>{tab.label}</span>
                <span className={styles.segmentedCount}>{speciesCounts[tab.key]}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.scopeGroup}>
          <span className={styles.scopeLabel}>Summary Scope:</span>
          <div className={styles.segmentedTabs} role="tablist" aria-label="Counter summary scope">
            <button
              type="button"
              role="tab"
              aria-selected={effectiveScope === 'all'}
              className={`${styles.segmentedTab} ${effectiveScope === 'all' ? styles.segmentedTabActive : ''}`}
              onClick={() => {
                if (status === 'Active') setStatus('');
                setCounterScope('all');
              }}
            >
              <span>{status && status !== 'Active' ? `${status} Only` : 'All Reports'}</span>
              <span className={styles.segmentedCount}>{visibleReports.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveScope === 'active'}
              className={`${styles.segmentedTab} ${effectiveScope === 'active' ? styles.segmentedTabActive : ''}`}
              onClick={() => {
                if (status && status !== 'Active') setStatus('');
                setCounterScope('active');
              }}
            >
              <span>Active Only</span>
              <span className={styles.segmentedCount}>{activeSpeciesReports.length}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── Dynamic Disease Counter Cards ────────────────────────────────── */}
      <div className={styles.diseasePillsBar} aria-label="Disease summary counters">
        {visibleDiseaseCards.map((card) => (
          <div
            key={card.diseaseName}
            className={styles.diseasePill}
            title={card.diseaseName}
          >
            <div className={styles.pillLeft}>
              <span className={styles.pillDot} style={{ background: card.color }} aria-hidden="true" />
              <div className={styles.pillTextGroup}>
                <span className={styles.pillLabel}>{card.label}</span>
                <span className={styles.pillSubMeta}>
                  {card.reports} report{card.reports !== 1 ? 's' : ''}
                  {card.activeCount > 0 ? ` · ${card.activeCount} active` : ''}
                </span>
              </div>
            </div>
            <div className={styles.pillRight}>
              <span className={styles.pillCount}>{card.affected} heads affected</span>
              {card.deaths > 0 && <span className={styles.pillDeaths}>{card.deaths} dead</span>}
            </div>
          </div>
        ))}

        <div className={`${styles.diseasePill} ${styles.diseasePillTotal}`}>
          <div className={styles.pillLeft}>
            <span className={styles.pillDot} style={{ background: 'var(--color-brand)' }} aria-hidden="true" />
            <div className={styles.pillTextGroup}>
              <span className={styles.pillLabel}>
                {effectiveScope === 'active' ? 'All Active' : 'All Reported'}
              </span>
              <span className={styles.pillSubMeta}>
                {totalStats.reports} report{totalStats.reports !== 1 ? 's' : ''}
                {effectiveScope === 'all' && totalStats.activeCount > 0
                  ? ` · ${totalStats.activeCount} active`
                  : ''}
              </span>
            </div>
          </div>
          <div className={styles.pillRight}>
            <span className={styles.pillCount}>{totalStats.affected} heads affected</span>
            {totalStats.deaths > 0 && <span className={styles.pillDeaths}>{totalStats.deaths} total dead</span>}
          </div>
        </div>
      </div>

      {(hiddenDiseaseCount > 0 || showAllDiseaseCards) && (
        <div className={styles.cardsFooter}>
          <button
            type="button"
            className={styles.cardsToggleBtn}
            onClick={() => setShowAllDiseaseCards((prev) => !prev)}
            aria-expanded={showAllDiseaseCards}
          >
            {showAllDiseaseCards
              ? 'Show compact summary'
              : `Show all ${diseaseCards.length} diseases (+${hiddenDiseaseCount} hidden)`}
          </button>
        </div>
      )}

      {/* ── Filters Bar ──────────────────────────────────────────────────── */}
      <Card className={styles.filtersCard}>
        <Card.Body className={styles.filtersBody}>

          {/* Search */}
          <div className={styles.searchWrapper}>
            <Search size={16} className={styles.searchIcon} aria-hidden="true" />
            <input
              id="report-search"
              type="search"
              className={styles.searchInput}
              placeholder="Search farm, disease, or barangay…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search disease reports"
            />
          </div>

          {/* Status filter */}
          <Select
            id="filter-report-status"
            label=""
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by report status"
            className={styles.filterSelect}
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Resolved">Resolved</option>
            <option value="Under Monitoring">Under Monitoring</option>
          </Select>

          {/* Filter icon + clear */}
          <div className={styles.filterActions}>
            <Filter size={15} className={styles.filterIcon} aria-hidden="true" />
            {hasFilters && (
              <button
                id="clear-report-filters-btn"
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

      {/* ── Table / States ───────────────────────────────────────────────── */}
      {error ? (
        <Card className={styles.errorCard}>
          <Card.Body className={styles.errorBody}>
            <AlertCircle size={20} className={styles.errorIcon} />
            <p className={styles.errorText}>{error}</p>
            <Button id="retry-reports-btn" variant="ghost" size="sm" onClick={loadReports}>
              <RefreshCw size={14} /> Retry
            </Button>
          </Card.Body>
        </Card>
      ) : loading ? (
        <Card className={styles.tableCard}>
          <SkeletonLoader rows={6} columns={9} type="table" />
        </Card>
      ) : visibleReports.length === 0 ? (
        <EmptyState hasFilters={hasFilters} onClear={handleClearFilters} />
      ) : (
        <Card className={styles.tableCard}>
          <div className={styles.tableWrapper}>
            <table className={styles.table} aria-label="Disease reports table">
              <thead>
                <tr>
                  <th className={styles.th}>Disease / Farm</th>
                  <th className={styles.th}>Barangay</th>
                  <th className={styles.th}>Affected / Deaths</th>
                  <th className={styles.th}>Status</th>
                  <th className={styles.th}>Date Reported</th>
                  <th className={styles.th}>Encoded By</th>
                  <th className={`${styles.th} ${styles.thAction}`} />
                </tr>
              </thead>
              <tbody>
                {visibleReports.map((r) => (
                  <ReportRow key={r.report_id} report={r} />
                ))}
              </tbody>
            </table>
          </div>

          {/* Footer */}
          <div className={styles.tableFooter}>
            <span className={styles.recordCount}>
              Showing {visibleReports.length} record{visibleReports.length !== 1 ? 's' : ''}
              {hasFilters ? ' (filtered)' : ''}
            </span>
          </div>
        </Card>
      )}

      {/* ── New Report Modal ─────────────────────────────────────────────── */}
      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title="Log New Disease Report"
        size="lg"
      >
        <ReportForm
          onSuccess={handleReportSuccess}
          onCancel={() => setShowModal(false)}
        />
      </Modal>
    </div>
  );
}

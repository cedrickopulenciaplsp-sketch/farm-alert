import { useState, useEffect, useCallback } from 'react';
import {
  ClipboardText as ClipboardList, ArrowsClockwise as RefreshCw, WarningCircle as AlertCircle,
  CaretLeft as ChevronLeft, CaretRight as ChevronRight, Heartbeat as Activity,
} from '@phosphor-icons/react';
import { getAuditLogs } from '../../services/admin';
import { useRealtime } from '../../hooks/useRealtime';
import Card from '../../components/shared/Card';
import Button from '../../components/shared/Button';
import SkeletonLoader from '../../components/shared/SkeletonLoader';
import styles from './AuditLogs.module.css';

const PAGE_SIZE = 30;

// ── Target table badge ────────────────────────────────────────────────────────
const TABLE_COLORS = {
  users:                { bg: 'hsla(217,91%,60%,0.1)',  color: 'hsl(217,65%,48%)' },
  farms:                { bg: 'hsla(145,58%,28%,0.1)',  color: 'hsl(145,58%,28%)' },
  disease_reports:      { bg: 'hsla(4,74%,49%,0.1)',    color: 'hsl(4,74%,45%)'   },
  outbreak_alerts:      { bg: 'hsla(18,88%,52%,0.12)',  color: 'hsl(16,82%,42%)'  },
  pest_compliance_logs: { bg: 'hsla(280,60%,55%,0.1)',  color: 'hsl(280,50%,45%)' },
  pest_control_logs:    { bg: 'hsla(280,60%,55%,0.1)',  color: 'hsl(280,50%,45%)' },
  barangays:            { bg: 'hsla(185,65%,42%,0.12)', color: 'hsl(185,70%,32%)' },
  diseases:             { bg: 'hsla(330,70%,50%,0.1)',  color: 'hsl(330,65%,42%)' },
  system_settings:      { bg: 'hsla(45,90%,50%,0.1)',   color: 'hsl(38,80%,35%)'  },
  farm_profile_change_requests: { bg: 'hsla(38,92%,50%,0.12)', color: 'hsl(32,85%,34%)' },
  system:               { bg: 'hsla(210,20%,50%,0.12)', color: 'hsl(210,18%,42%)' },
};

function TableBadge({ table }) {
  if (!table) return <span className={styles.noTable}>—</span>;
  const palette = TABLE_COLORS[table] ?? { bg: 'var(--color-overlay)', color: 'var(--color-text-muted)' };
  return (
    <span className={styles.tableBadge} style={{ background: palette.bg, color: palette.color }}>
      {table}
    </span>
  );
}

// ── Log row ───────────────────────────────────────────────────────────────────
function LogRow({ log }) {
  const ts = new Date(log.created_at).toLocaleString('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
  return (
    <tr className={styles.row}>
      <td className={styles.cell}>{log.log_id}</td>
      <td className={styles.cellAction}>
        <div className={styles.actionIcon}><Activity size={12} /></div>
        <span>{log.action}</span>
      </td>
      <td className={styles.cell}><TableBadge table={log.target_table} /></td>
      <td className={styles.cell}>
        {log.target_id
          ? <code className={styles.targetId}>{log.target_id.slice(0, 8)}…</code>
          : '—'
        }
      </td>
      <td className={styles.cell}>{log.users?.full_name ?? <span className={styles.system}>System</span>}</td>
      <td className={styles.cell}>{ts}</td>
    </tr>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function AuditLogs() {
  const [logs,    setLogs]    = useState([]);
  const [count,   setCount]   = useState(0);
  const [page,    setPage]    = useState(0);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    const { data, count: total, error: e } = await getAuditLogs({ page, pageSize: PAGE_SIZE });
    if (e) {
      if (!silent) setError(e.message);
      setLoading(false);
      return;
    }
    setLogs(data ?? []);
    setCount(total ?? 0);
    setLoading(false);
  }, [page]);

  useEffect(() => { load(false); }, [load]);

  // Live Realtime WebSocket subscription
  useRealtime('audit_logs', () => load(true));

  // Window focus, tab visibility, and 10s background poll fallback
  useEffect(() => {
    const handleFocus = () => load(true);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') load(true);
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = setInterval(() => load(true), 10000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, [load]);

  return (
    <div className={`${styles.page} page-enter`}>

      {/* ── Page Header (standalone — no longer inside AdminLayout) ─────── */}
      <header className={styles.pageHeader}>
        <div className={styles.headerLeft}>
          <div className={styles.headerIcon}>
            <ClipboardList size={20} />
          </div>
          <div>
            <h1 className={styles.pageTitle}>Audit Logs</h1>
            <p className={styles.pageSubtitle}>Immutable record of all significant system actions.</p>
          </div>
        </div>
      </header>

      {/* Toolbar */}
      <div className={styles.toolbar}>
        <p className={styles.hint}>
          Immutable activity log of all significant system actions. Read-only.
        </p>
        <Button id="refresh-logs-btn" variant="ghost" size="sm" onClick={() => load(false)}>
          <RefreshCw size={14} /> Refresh
        </Button>
      </div>

      {error ? (
        <Card>
          <Card.Body className={styles.errorBody}>
            <AlertCircle size={20} />
            <p>{error}</p>
            <Button id="retry-logs-btn" variant="ghost" size="sm" onClick={() => load(false)}>
              <RefreshCw size={14} /> Retry
            </Button>
          </Card.Body>
        </Card>
      ) : loading ? (
        <Card className={styles.tableCard}>
          <SkeletonLoader rows={8} columns={6} type="table" />
        </Card>
      ) : logs.length === 0 ? (
        <Card>
          <Card.Body className={styles.emptyBody}>
            <ClipboardList size={28} />
            <p>No audit log entries yet.</p>
            <p className={styles.emptyHint}>Actions performed in the system will appear here.</p>
          </Card.Body>
        </Card>
      ) : (
        <Card className={styles.tableCard}>
          <div className={styles.tableWrapper}>
            <table className={styles.table} aria-label="Audit logs table">
              <thead>
                <tr>
                  <th className={styles.th}>#</th>
                  <th className={styles.th}>Action</th>
                  <th className={styles.th}>Table</th>
                  <th className={styles.th}>Record ID</th>
                  <th className={styles.th}>User</th>
                  <th className={styles.th}>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {logs.map(log => <LogRow key={log.log_id} log={log} />)}
              </tbody>
            </table>
          </div>

          {/* Pagination footer */}
          <div className={styles.tableFooter}>
            <span className={styles.count}>
              {count} total entr{count !== 1 ? 'ies' : 'y'}
              {' '}· Page {page + 1} of {totalPages}
            </span>
            <div className={styles.pagination}>
              <button
                id="logs-prev-btn"
                className={styles.pageBtn}
                onClick={() => setPage(p => Math.max(0, p - 1))}
                disabled={page === 0}
                aria-label="Previous page"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                id="logs-next-btn"
                className={styles.pageBtn}
                onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                disabled={page >= totalPages - 1}
                aria-label="Next page"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

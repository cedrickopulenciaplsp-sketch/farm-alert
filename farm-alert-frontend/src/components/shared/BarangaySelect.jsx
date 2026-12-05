import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  MagnifyingGlass,
  CaretDown,
  TreeEvergreen,
  Buildings,
  CheckCircle,
  X,
} from '@phosphor-icons/react';
import { Label } from './FormElements';
import styles from './BarangaySelect.module.css';

function getBarangayClassification(b) {
  if (!b) return 'Urban';
  const raw = b.classification;
  if (raw === 0 || raw === '0' || String(raw).trim().toLowerCase() === 'rural') {
    return 'Rural';
  }
  return 'Urban';
}

export default function BarangaySelect({
  id = 'barangay_id',
  name = 'barangay_id',
  label = 'Barangay',
  required = false,
  value = '',
  barangays = [],
  onChange,
  onBlur,
  error,
  placeholder = 'Select barangay',
  allowEmpty = false,
  emptyLabel = 'All Barangays',
  compact = false,
  className = '',
  disabled = false,
}) {
  const [open, setOpen]       = useState(false);
  const [query, setQuery]     = useState('');
  const [zoneTab, setZoneTab] = useState('all'); // 'all' | 'Rural' | 'Urban'
  const [menuRect, setMenuRect] = useState(null);

  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);
  const searchInputRef = useRef(null);

  const selected = useMemo(
    () => barangays.find((b) => String(b.barangay_id) === String(value)) ?? null,
    [barangays, value]
  );

  function openDropdown() {
    if (disabled) return;
    if (!open && triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      const menuWidth = Math.max(r.width, 300);
      setMenuRect({
        top: r.bottom + 4,
        left: Math.min(r.left, Math.max(8, window.innerWidth - menuWidth - 8)),
        width: menuWidth,
      });
      setOpen(true);
    } else {
      setOpen(false);
    }
  }

  // Keep portal position synced on scroll / resize and focus search bar
  useEffect(() => {
    if (!open) return;

    const updateRect = () => {
      if (!triggerRef.current) return;
      const r = triggerRef.current.getBoundingClientRect();
      const menuWidth = Math.max(r.width, 300);
      const spaceBelow = window.innerHeight - r.bottom - 12;
      const openAbove = spaceBelow < 220 && r.top > spaceBelow;
      setMenuRect({
        top: openAbove ? undefined : r.bottom + 4,
        bottom: openAbove ? window.innerHeight - r.top + 4 : undefined,
        left: Math.min(r.left, Math.max(8, window.innerWidth - menuWidth - 8)),
        width: menuWidth,
      });
    };

    updateRect();
    const timer = setTimeout(() => searchInputRef.current?.focus(), 20);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [open]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;

    function handleMouseDown(e) {
      const insideTrigger = containerRef.current?.contains(e.target);
      const insideMenu = dropdownRef.current?.contains(e.target);
      if (!insideTrigger && !insideMenu) {
        setOpen(false);
        onBlur?.({ target: { name, value } });
      }
    }

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setOpen(false);
        onBlur?.({ target: { name, value } });
      }
    }

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, name, value, onBlur]);

  const { ruralCount, urbanCount, ruralList, urbanList } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allRural = [];
    const allUrban = [];

    for (const b of barangays) {
      const cls = getBarangayClassification(b);
      if (cls === 'Rural') allRural.push(b);
      else allUrban.push(b);
    }

    const matchQuery = (b) => !q || (b.barangay_name || '').toLowerCase().includes(q);
    return {
      ruralCount: allRural.length,
      urbanCount: allUrban.length,
      ruralList:  zoneTab === 'Urban' ? [] : allRural.filter(matchQuery),
      urbanList:  zoneTab === 'Rural' ? [] : allUrban.filter(matchQuery),
    };
  }, [barangays, query, zoneTab]);

  function handleSelect(nextValue) {
    onChange?.({ target: { name, value: nextValue } });
    setOpen(false);
    setQuery('');
    onBlur?.({ target: { name, value: nextValue } });
  }

  const selectedCls = selected ? getBarangayClassification(selected) : null;
  const totalResults = ruralList.length + urbanList.length;

  return (
    <div ref={containerRef} className={`${styles.wrapper} ${className}`}>
      {label && (
        <Label htmlFor={id} required={required}>
          {label}
        </Label>
      )}

      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={!!error}
        onClick={openDropdown}
        className={`${styles.trigger} ${compact ? styles.triggerCompact : ''} ${error ? styles.triggerError : ''} ${open ? styles.triggerOpen : ''}`}
      >
        <span className={styles.triggerLeft}>
          {selected ? (
            <>
              <span className={styles.selectedName}>{selected.barangay_name}</span>
              <span
                className={`${styles.clsPill} ${
                  selectedCls === 'Rural' ? styles.clsRural : styles.clsUrban
                }`}
              >
                {selectedCls}
              </span>
            </>
          ) : allowEmpty ? (
            <span className={styles.selectedName}>{emptyLabel}</span>
          ) : (
            <span className={styles.placeholder}>{placeholder}</span>
          )}
        </span>
        <CaretDown
          size={14}
          aria-hidden="true"
          className={`${styles.caret} ${open ? styles.caretOpen : ''}`}
        />
      </button>

      {error && (
        <span id={`${id}-error`} className={styles.errorMsg} role="alert">
          {error}
        </span>
      )}

      {open && menuRect && createPortal(
        <div
          ref={dropdownRef}
          className={styles.dropdown}
          style={{
            position: 'fixed',
            top: menuRect.top,
            bottom: menuRect.bottom,
            left: menuRect.left,
            width: menuRect.width,
          }}
          role="listbox"
          aria-label={label || 'Barangay list'}
        >
          {/* Search bar */}
          <div className={styles.searchRow}>
            <MagnifyingGlass size={14} className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className={styles.searchInput}
              placeholder="Search barangay name..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search barangay"
            />
            {query && (
              <button
                type="button"
                className={styles.clearBtn}
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Rural / Urban filter pills */}
          <div className={styles.zoneTabs}>
            <button
              type="button"
              className={`${styles.zoneTab} ${zoneTab === 'all' ? styles.zoneTabActive : ''}`}
              onClick={() => setZoneTab('all')}
            >
              All ({barangays.length})
            </button>
            <button
              type="button"
              className={`${styles.zoneTab} ${zoneTab === 'Rural' ? styles.zoneTabRuralActive : ''}`}
              onClick={() => setZoneTab('Rural')}
            >
              <TreeEvergreen size={12} aria-hidden="true" />
              Rural ({ruralCount})
            </button>
            <button
              type="button"
              className={`${styles.zoneTab} ${zoneTab === 'Urban' ? styles.zoneTabUrbanActive : ''}`}
              onClick={() => setZoneTab('Urban')}
            >
              <Buildings size={12} aria-hidden="true" />
              Urban ({urbanCount})
            </button>
          </div>

          {/* Scrollable grouped options */}
          <div className={styles.optionsList}>
            {allowEmpty && !query.trim() && zoneTab === 'all' && (
              <button
                type="button"
                role="option"
                aria-selected={!value}
                className={`${styles.optionBtn} ${!value ? styles.optionSelected : ''}`}
                onClick={() => handleSelect('')}
              >
                <span>{emptyLabel}</span>
                {!value && <CheckCircle size={14} weight="fill" className={styles.checkIcon} />}
              </button>
            )}

            {totalResults === 0 ? (
              <div className={styles.emptyMsg}>
                No barangay matching &ldquo;{query}&rdquo;
              </div>
            ) : (
              <>
                {ruralList.length > 0 && (
                  <div>
                    <div className={`${styles.groupHeader} ${styles.groupHeaderRural}`}>
                      <TreeEvergreen size={12} aria-hidden="true" />
                      <span>Rural Barangays ({ruralList.length})</span>
                    </div>
                    {ruralList.map((b) => {
                      const isSel = String(b.barangay_id) === String(value);
                      return (
                        <button
                          key={b.barangay_id}
                          type="button"
                          role="option"
                          aria-selected={isSel}
                          className={`${styles.optionBtn} ${isSel ? styles.optionSelected : ''}`}
                          onClick={() => handleSelect(String(b.barangay_id))}
                        >
                          <span className={styles.optionLeft}>
                            <span>{b.barangay_name}</span>
                            <span className={`${styles.clsPill} ${styles.clsRural}`}>Rural</span>
                          </span>
                          {isSel && <CheckCircle size={14} weight="fill" className={styles.checkIcon} />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {urbanList.length > 0 && (
                  <div>
                    <div className={`${styles.groupHeader} ${styles.groupHeaderUrban}`}>
                      <Buildings size={12} aria-hidden="true" />
                      <span>Urban Barangays ({urbanList.length})</span>
                    </div>
                    {urbanList.map((b) => {
                      const isSel = String(b.barangay_id) === String(value);
                      return (
                        <button
                          key={b.barangay_id}
                          type="button"
                          role="option"
                          aria-selected={isSel}
                          className={`${styles.optionBtn} ${isSel ? styles.optionSelected : ''}`}
                          onClick={() => handleSelect(String(b.barangay_id))}
                        >
                          <span className={styles.optionLeft}>
                            <span>{b.barangay_name}</span>
                            <span className={`${styles.clsPill} ${styles.clsUrban}`}>Urban</span>
                          </span>
                          {isSel && <CheckCircle size={14} weight="fill" className={styles.checkIcon} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

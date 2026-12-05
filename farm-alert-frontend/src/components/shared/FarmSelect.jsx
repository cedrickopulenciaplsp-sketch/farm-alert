import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  MagnifyingGlass,
  CaretDown,
  CheckCircle,
  X,
} from '@phosphor-icons/react';
import { Label } from './FormElements';
import styles from './FarmSelect.module.css';

function normalizeSpecies(f) {
  const raw = (f?.livestock_type_name || f?.livestock_type || '').trim();
  if (raw === 'Swine' || raw === 'Poultry' || raw === 'Both') return raw;
  return 'Other';
}

function getSpeciesPillClass(cls) {
  if (cls === 'Swine') return styles.clsSwine;
  if (cls === 'Poultry') return styles.clsPoultry;
  return styles.clsBoth;
}

export default function FarmSelect({
  id = 'farm_id',
  name = 'farm_id',
  label = 'Farm',
  required = false,
  value = '',
  farms = [],
  onChange,
  onBlur,
  error,
  placeholder = 'Select a farm',
  allowEmpty = false,
  emptyLabel = 'All Farms',
  showDisabledStatus = false,
  getOptionMeta = null,
  className = '',
  disabled = false,
  loading = false,
}) {
  const [open, setOpen]             = useState(false);
  const [query, setQuery]           = useState('');
  const [speciesTab, setSpeciesTab] = useState('all'); // 'all' | 'Swine' | 'Poultry' | 'Both'
  const [menuRect, setMenuRect]     = useState(null);

  const containerRef   = useRef(null);
  const triggerRef     = useRef(null);
  const dropdownRef    = useRef(null);
  const searchInputRef = useRef(null);

  const selected = useMemo(
    () => farms.find((f) => String(f.farm_id) === String(value)) ?? null,
    [farms, value]
  );

  function computeMenuRect(r) {
    const menuWidth = Math.min(Math.max(r.width, 440), window.innerWidth - 16);
    const spaceBelow = window.innerHeight - r.bottom - 12;
    const openAbove = spaceBelow < 240 && r.top > spaceBelow;
    return {
      top: openAbove ? undefined : r.bottom + 4,
      bottom: openAbove ? window.innerHeight - r.top + 4 : undefined,
      left: Math.min(r.left, Math.max(8, window.innerWidth - menuWidth - 8)),
      width: menuWidth,
    };
  }

  function openDropdown() {
    if (disabled || loading) return;
    if (!open && triggerRef.current) {
      setMenuRect(computeMenuRect(triggerRef.current.getBoundingClientRect()));
      setOpen(true);
    } else {
      setOpen(false);
    }
  }

  useEffect(() => {
    if (!open) return;

    const updateRect = () => {
      if (!triggerRef.current) return;
      setMenuRect(computeMenuRect(triggerRef.current.getBoundingClientRect()));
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
        e.stopImmediatePropagation?.();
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

  const { counts, filteredFarms } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const nextCounts = { all: farms.length, Swine: 0, Poultry: 0, Both: 0 };

    for (const f of farms) {
      const sp = normalizeSpecies(f);
      if (sp in nextCounts) nextCounts[sp] += 1;
    }

    const list = farms.filter((f) => {
      if (speciesTab !== 'all' && normalizeSpecies(f) !== speciesTab) return false;
      if (!q) return true;
      const hay = `${f.farm_name || ''} ${f.barangay_name || ''} ${f.owner_name || ''}`.toLowerCase();
      return hay.includes(q);
    });

    return { counts: nextCounts, filteredFarms: list };
  }, [farms, query, speciesTab]);

  function handleSelect(nextValue) {
    onChange?.({ target: { name, value: nextValue } });
    setOpen(false);
    setQuery('');
    onBlur?.({ target: { name, value: nextValue } });
  }

  const selectedSpecies = selected ? normalizeSpecies(selected) : null;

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
        disabled={disabled || loading}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={!!error}
        onClick={openDropdown}
        className={`${styles.trigger} ${error ? styles.triggerError : ''} ${open ? styles.triggerOpen : ''}`}
      >
        <span className={styles.triggerLeft}>
          {loading ? (
            <span className={styles.placeholder}>Loading farms...</span>
          ) : selected ? (
            <>
              <span className={styles.selectedName}>
                {selected.farm_name}{selected.barangay_name ? ` - ${selected.barangay_name}` : ''}
              </span>
              {selectedSpecies !== 'Other' && (
                <span className={`${styles.clsPill} ${getSpeciesPillClass(selectedSpecies)}`}>
                  {selectedSpecies}
                </span>
              )}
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
          aria-label={label || 'Farm list'}
        >
          {/* Search bar */}
          <div className={styles.searchRow}>
            <MagnifyingGlass size={14} className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className={styles.searchInput}
              placeholder="Search farm name, barangay, or owner..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search farm"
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

          {/* Species filter tabs */}
          <div className={styles.speciesTabs}>
            {[
              { key: 'all',     label: `All (${counts.all})` },
              { key: 'Swine',   label: `Swine (${counts.Swine})` },
              { key: 'Poultry', label: `Poultry (${counts.Poultry})` },
              { key: 'Both',    label: `Both (${counts.Both})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                className={`${styles.speciesTab} ${speciesTab === t.key ? styles.speciesTabActive : ''}`}
                onClick={() => setSpeciesTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Scrollable farm options */}
          <div className={styles.optionsList}>
            {allowEmpty && !query.trim() && speciesTab === 'all' && (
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

            {filteredFarms.length === 0 ? (
              <div className={styles.emptyMsg}>
                No farm matching {query ? `"${query}"` : speciesTab}
              </div>
            ) : (
              filteredFarms.map((f) => {
                const isSel = String(f.farm_id) === String(value);
                const sp = normalizeSpecies(f);
                const isClosed = f.status === 'Temporarily Closed' || f.farm_status === 'Temporarily Closed';
                const isInactive = f.status === 'Inactive';
                const isOptDisabled = showDisabledStatus && (isClosed || isInactive);
                const extraMeta = getOptionMeta ? getOptionMeta(f) : null;

                return (
                  <button
                    key={f.farm_id}
                    type="button"
                    role="option"
                    disabled={isOptDisabled}
                    aria-selected={isSel}
                    className={`${styles.optionBtn} ${isSel ? styles.optionSelected : ''}`}
                    onClick={() => handleSelect(String(f.farm_id))}
                  >
                    <div className={styles.optionMain}>
                      <div className={styles.optionTopRow}>
                        <span>{f.farm_name}</span>
                        {sp !== 'Other' && (
                          <span className={`${styles.clsPill} ${getSpeciesPillClass(sp)}`}>{sp}</span>
                        )}
                        {extraMeta?.tag && (
                          <span
                            className={`${styles.clsPill} ${
                              extraMeta.tagVariant === 'success'
                                ? styles.clsSuccess
                                : extraMeta.tagVariant === 'danger'
                                ? styles.clsDanger
                                : extraMeta.tagVariant === 'neutral'
                                ? styles.clsNeutral
                                : styles.clsBoth
                            }`}
                          >
                            {extraMeta.tag}
                          </span>
                        )}
                        {showDisabledStatus && (isClosed || isInactive) && (
                          <span className={`${styles.clsPill} ${styles.clsInactive}`}>
                            {isClosed ? 'Temporarily Closed' : 'Inactive'}
                          </span>
                        )}
                      </div>
                      <span className={styles.optionSub}>
                        {[f.barangay_name ? `Brgy. ${f.barangay_name}` : null, f.owner_name].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    {isSel && <CheckCircle size={14} weight="fill" className={styles.checkIcon} />}
                  </button>
                );
              })
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

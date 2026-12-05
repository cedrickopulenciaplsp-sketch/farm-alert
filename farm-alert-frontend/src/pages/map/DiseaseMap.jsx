import { useState, useEffect, useCallback, useMemo } from 'react';
import { getMapFarms } from '../../services/analytics';
import { useRealtime } from '../../hooks/useRealtime';
import { getFarmExposure } from '../../utils/geo';
import {
  Heartbeat as Activity,
  ShieldWarning as ShieldAlert,
  ShieldCheck,
  MapPin,
  PaperPlaneTilt,
} from '@phosphor-icons/react';
import MapWidget, { hasActiveIncident } from '../../components/map/MapWidget';
import LoadingSpinner from '../../components/shared/LoadingSpinner';
import Card from '../../components/shared/Card';
import Button from '../../components/shared/Button';
import FarmSelect from '../../components/shared/FarmSelect';
import SmsBroadcastModal from '../../components/sms/SmsBroadcastModal';
import { useAuth } from '../../context/AuthContext';
import styles from './DiseaseMap.module.css';

// ---------------------------------------------------------------------------
// DiseaseMap — main page
// ---------------------------------------------------------------------------
const SPECIES_TABS = [
  { key: 'all',     label: 'All Species' },
  { key: 'Swine',   label: 'Swine' },
  { key: 'Poultry', label: 'Poultry' },
];

function farmMatchesSpecies(farm, speciesKey) {
  if (speciesKey === 'all') return true;
  const t = (farm.livestock_type_name || '').trim();
  return t === speciesKey || t === 'Both';
}

function outbreakMatchesSpecies(farm, speciesKey) {
  if (speciesKey === 'all') return true;
  const dName = (farm.latest_disease || '').toLowerCase();
  const isSwineOnlyName =
    dName.includes('foot-and-mouth') ||
    dName.includes('foot and mouth') ||
    /\bfmd\b/.test(dName) ||
    dName.includes('african swine') ||
    /\basf\b/.test(dName) ||
    dName.includes('swine cholera') ||
    dName.includes('classical swine fever');
  const isPoultryOnlyName =
    dName.includes('avian') ||
    dName.includes('bird flu') ||
    dName.includes('newcastle') ||
    dName.includes('fowl') ||
    dName.includes('coryza');

  if (speciesKey === 'Poultry' && isSwineOnlyName) return false;
  if (speciesKey === 'Swine' && isPoultryOnlyName) return false;

  const ot = (farm.outbreak_livestock_type || '').trim();
  if (!ot || ot === 'Both') return true;
  return ot === speciesKey;
}

function SpeciesPill({ typeName }) {
  const t = (typeName || '').trim();
  if (!t) return null;
  const cls =
    t === 'Swine'
      ? styles.pillSwine
      : t === 'Poultry'
      ? styles.pillPoultry
      : styles.pillBoth;
  return <span className={`${styles.speciesPill} ${cls}`}>{t}</span>;
}

export default function DiseaseMap() {
  const { userRole } = useAuth();
  const [farms, setFarms]               = useState([]);
  const [loading, setLoading]           = useState(true);
  const [speciesFilter, setSpeciesFilter] = useState('all'); // 'all' | 'Swine' | 'Poultry'
  const [focusTarget, setFocusTarget]   = useState(null);
  const [searchedFarmId, setSearchedFarmId] = useState('');
  const [smsModalOpen, setSmsModalOpen] = useState(false);

  const loadFarms = useCallback(async () => {
    const { data } = await getMapFarms();
    if (data) setFarms(data.filter(f => f.latitude && f.longitude));
    setLoading(false);
  }, []);

  useEffect(() => { loadFarms(); }, [loadFarms]);

  useRealtime('disease_reports', () => loadFarms());
  useRealtime('outbreak_alerts', () => loadFarms());
  useRealtime('farms',           () => loadFarms());

  const handleFocusFarm = useCallback((farm) => {
    setFocusTarget(prev => ({ farm, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const speciesCounts = useMemo(() => ({
    all:     farms.length,
    Swine:   farms.filter(f => farmMatchesSpecies(f, 'Swine')).length,
    Poultry: farms.filter(f => farmMatchesSpecies(f, 'Poultry')).length,
  }), [farms]);

  const visibleFarms = useMemo(() => {
    const matching = farms.filter(f => farmMatchesSpecies(f, speciesFilter));
    if (speciesFilter === 'all') return matching;
    return matching.map((f) => {
      if (outbreakMatchesSpecies(f, speciesFilter)) return f;
      return {
        ...f,
        outbreak_status: null,
        lab_result: null,
        checkpoint_issued: false,
        latest_disease: null,
      };
    });
  }, [farms, speciesFilter]);

  const infectedFarms = useMemo(() => visibleFarms.filter(hasActiveIncident), [visibleFarms]);
  const closedFarms   = useMemo(() => visibleFarms.filter(f => f.farm_status === 'Temporarily Closed'), [visibleFarms]);
  const healthyFarms  = useMemo(
    () => visibleFarms.filter(f => f.farm_status !== 'Temporarily Closed' && !hasActiveIncident(f)),
    [visibleFarms]
  );

  function handleSpeciesChange(nextKey) {
    setSpeciesFilter(nextKey);
    setSearchedFarmId('');
    setFocusTarget(null);
  }

  function handleSearchFarmChange(e) {
    const nextId = e.target.value;
    setSearchedFarmId(nextId);
    if (!nextId) {
      setFocusTarget(null);
      return;
    }
    const targetFarm = visibleFarms.find((f) => String(f.farm_id) === String(nextId));
    if (targetFarm) {
      handleFocusFarm(targetFarm);
    }
  }

  const { quarantineFarms, surveillanceFarms } = useMemo(() => {
    if (infectedFarms.length === 0) {
      return { quarantineFarms: [], surveillanceFarms: [] };
    }

    const q = [];
    const s = [];

    for (const farm of healthyFarms) {
      const exposure = getFarmExposure(farm, infectedFarms);
      if (exposure.zone === 'quarantine') {
        q.push({ farm, ...exposure });
      } else if (exposure.zone === 'surveillance') {
        s.push({ farm, ...exposure });
      }
    }

    q.sort((a, b) => a.minDistance - b.minDistance);
    s.sort((a, b) => a.minDistance - b.minDistance);

    return { quarantineFarms: q, surveillanceFarms: s };
  }, [healthyFarms, infectedFarms]);

  if (loading) {
    return (
      <div className={styles.loadingWrapper}>
        <LoadingSpinner size={40} />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>Disease Map</h1>
          <p className={styles.pageSubtitle}>
            {speciesFilter === 'all'
              ? 'Geospatial view of all registered farms and active incidents (hover over a pin for details)'
              : `Showing ${speciesFilter} farms and ${speciesFilter}-relevant incidents (includes farms raising Both)`}
          </p>
        </div>

        <div className={styles.headerControls}>
          <div className={styles.farmFinder}>
            <FarmSelect
              id="map-farm-search"
              label=""
              value={searchedFarmId}
              farms={visibleFarms}
              onChange={handleSearchFarmChange}
              placeholder="Locate farm or owner on map..."
              allowEmpty
              emptyLabel="Locate farm or owner on map..."
            />
          </div>

          <div className={styles.speciesTabs} role="tablist" aria-label="Segregate map by livestock species">
            {SPECIES_TABS.map((tab) => {
              const active = speciesFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  id={`map-species-${tab.key.toLowerCase()}-tab`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`${styles.speciesTab} ${active ? styles.speciesTabActive : ''}`}
                  onClick={() => handleSpeciesChange(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span className={styles.speciesCount}>{speciesCounts[tab.key]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className={styles.mapLayout}>
        {/* ── Map ─────────────────────────────────────────────────────────── */}
        <div className={styles.mapContainer}>
          <MapWidget
            farms={visibleFarms}
            zoom={13}
            focusTarget={focusTarget}
            className={styles.map}
          />
        </div>

        {/* ── Sidebar ─────────────────────────────────────────────────────── */}
        <div className={styles.sidebar}>
          <Card className={styles.sidebarCardCompact}>
            <Card.Header title="Active Incidents" />
            <Card.Body className={styles.sidebarBody}>
              {infectedFarms.length === 0 ? (
                <p className={styles.noIncidents}>No active incidents mapped.</p>
              ) : (
                <ul className={styles.incidentList}>
                  {infectedFarms.map(f => (
                    <li key={f.farm_id}>
                      <button
                        type="button"
                        className={styles.incidentItemBtn}
                        onClick={() => handleFocusFarm(f)}
                        title={`Locate ${f.farm_name} on map`}
                      >
                        <Activity size={14} color="var(--color-danger)" style={{ flexShrink: 0, marginTop: 2 }} />
                        <div>
                          <div className={styles.farmNameRow}>
                            <strong>{f.farm_name}</strong>
                            <SpeciesPill typeName={f.livestock_type_name} />
                          </div>
                          <p>{f.latest_disease} ({f.barangay_name})</p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card.Body>
          </Card>

          <Card className={styles.sidebarCardExposure}>
            <Card.Header title="Buffer Zone Exposure" />
            <Card.Body className={styles.sidebarBody}>
              {infectedFarms.length === 0 ? (
                <div className={styles.safeExposureBox}>
                  <ShieldCheck size={18} color="var(--color-success)" style={{ flexShrink: 0, marginTop: 1 }} />
                  <p>
                    {speciesFilter === 'all'
                      ? 'No active disease buffer zones. All registered farms in San Pablo City are currently in safe status.'
                      : `No active ${speciesFilter} disease buffer zones. All displayed ${speciesFilter} farms are currently in safe status.`}
                  </p>
                </div>
              ) : (
                <div className={styles.exposureContainer}>
                  {/* 1 km Quarantine Zone */}
                  <div className={styles.exposureSection}>
                    <div className={styles.exposureHeader}>
                      <span className={styles.exposureTitle}>
                        <ShieldAlert size={13} color="hsl(4, 74%, 42%)" />
                        1 km Quarantine Zone
                      </span>
                      <span className={`${styles.exposureBadge} ${styles.badgeQuarantine}`}>
                        {quarantineFarms.length} {quarantineFarms.length === 1 ? 'Farm' : 'Farms'}
                      </span>
                    </div>
                    {quarantineFarms.length === 0 ? (
                      <p className={styles.exposureEmpty}>No neighboring farms within 1 km.</p>
                    ) : (
                      <ul className={styles.exposureList}>
                        {quarantineFarms.map(({ farm, minDistance }) => (
                          <li key={farm.farm_id}>
                            <button
                              type="button"
                              className={`${styles.exposureItem} ${focusTarget?.farm?.farm_id === farm.farm_id ? styles.exposureItemActive : ''}`}
                              onClick={() => handleFocusFarm(farm)}
                              title={`Pan map to ${farm.farm_name}`}
                            >
                              <div className={styles.exposureFarmInfo}>
                                <span className={styles.exposureFarmName}>{farm.farm_name}</span>
                                <span className={styles.exposureFarmBrgy}>
                                  <MapPin size={10} aria-hidden="true" />
                                  {farm.barangay_name}
                                  <SpeciesPill typeName={farm.livestock_type_name} />
                                  {farm.is_approximate_location && (
                                    <span
                                      className={styles.approxTag}
                                      title="Measured from Barangay Hall fallback coordinates (exact farm pin not yet set)"
                                    >
                                      Approx. Pin
                                    </span>
                                  )}
                                </span>
                              </div>
                              <span className={`${styles.distanceTag} ${styles.distanceQuarantine}`}>
                                {minDistance.toFixed(2)} km
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* 7 km Surveillance Zone */}
                  <div className={styles.exposureSection}>
                    <div className={styles.exposureHeader}>
                      <span className={styles.exposureTitle}>
                        <ShieldAlert size={13} color="hsl(32, 85%, 36%)" />
                        7 km Surveillance Zone
                      </span>
                      <span className={`${styles.exposureBadge} ${styles.badgeSurveillance}`}>
                        {surveillanceFarms.length} {surveillanceFarms.length === 1 ? 'Farm' : 'Farms'}
                      </span>
                    </div>
                    {surveillanceFarms.length === 0 ? (
                      <p className={styles.exposureEmpty}>No neighboring farms between 1 km and 7 km.</p>
                    ) : (
                      <ul className={styles.exposureList}>
                        {surveillanceFarms.map(({ farm, minDistance }) => (
                          <li key={farm.farm_id}>
                            <button
                              type="button"
                              className={`${styles.exposureItem} ${focusTarget?.farm?.farm_id === farm.farm_id ? styles.exposureItemActive : ''}`}
                              onClick={() => handleFocusFarm(farm)}
                              title={`Pan map to ${farm.farm_name}`}
                            >
                              <div className={styles.exposureFarmInfo}>
                                <span className={styles.exposureFarmName}>{farm.farm_name}</span>
                                <span className={styles.exposureFarmBrgy}>
                                  <MapPin size={10} aria-hidden="true" />
                                  {farm.barangay_name}
                                  <SpeciesPill typeName={farm.livestock_type_name} />
                                  {farm.is_approximate_location && (
                                    <span
                                      className={styles.approxTag}
                                      title="Measured from Barangay Hall fallback coordinates (exact farm pin not yet set)"
                                    >
                                      Approx. Pin
                                    </span>
                                  )}
                                </span>
                              </div>
                              <span className={`${styles.distanceTag} ${styles.distanceSurveillance}`}>
                                {minDistance.toFixed(2)} km
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {userRole === 'admin' && (quarantineFarms.length > 0 || surveillanceFarms.length > 0) && (
                    <div className={styles.smsActionBox}>
                      <Button
                        id="open-sms-broadcast-btn"
                        variant="danger"
                        size="sm"
                        className={styles.smsBroadcastBtn}
                        onClick={() => setSmsModalOpen(true)}
                      >
                        <PaperPlaneTilt size={14} weight="duotone" />
                        Broadcast Emergency SMS ({quarantineFarms.length + surveillanceFarms.length})
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Card.Body>
          </Card>

          <Card className={styles.sidebarCardCompact}>
            <Card.Header title="Map Legend" />
            <Card.Body className={styles.sidebarBody}>
              <ul className={styles.legendList}>
                <li className={styles.legendItem}>
                  <img src="https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png" alt="Green marker" className={styles.legendPin} />
                  <div className={styles.legendText}>
                    <span className={styles.legendLabel}>Healthy / Active</span>
                    <span className={styles.legendDesc}>Farm is operational with no active disease incident.</span>
                  </div>
                  <span className={styles.legendCount}>{healthyFarms.length}</span>
                </li>
                <li className={styles.legendItem}>
                  <img src="https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png" alt="Red marker" className={styles.legendPin} />
                  <div className={styles.legendText}>
                    <span className={styles.legendLabel}>Active Incident / Quarantine</span>
                    <span className={styles.legendDesc}>Farm has an active disease report or is under quarantine.</span>
                  </div>
                  <span className={styles.legendCount}>{infectedFarms.length}</span>
                </li>
                <li className={styles.legendItem}>
                  <img src="https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-black.png" alt="Black marker" className={styles.legendPin} />
                  <div className={styles.legendText}>
                    <span className={styles.legendLabel}>Temporarily Closed</span>
                    <span className={styles.legendDesc}>Farm has been temporarily closed and is not operational.</span>
                  </div>
                  <span className={styles.legendCount}>{closedFarms.length}</span>
                </li>
                <li className={styles.legendItem}>
                  <div className={styles.legendZone} style={{ borderColor: '#ef4444', backgroundColor: 'rgba(239, 68, 68, 0.25)' }}></div>
                  <div className={styles.legendText}>
                    <span className={styles.legendLabel}>1km Infected Zone</span>
                    <span className={styles.legendDesc}>Immediate radius around confirmed outbreaks. Requires strict quarantine.</span>
                  </div>
                </li>
                <li className={styles.legendItem}>
                  <div className={styles.legendZone} style={{ borderColor: '#f59e0b', backgroundColor: 'rgba(245, 158, 11, 0.15)', borderStyle: 'dashed', borderWidth: '1.5px' }}></div>
                  <div className={styles.legendText}>
                    <span className={styles.legendLabel}>7km Surveillance Zone</span>
                    <span className={styles.legendDesc}>Monitoring radius for potential disease spread. Requires elevated monitoring.</span>
                  </div>
                </li>
              </ul>
            </Card.Body>
          </Card>
        </div>
      </div>

      {userRole === 'admin' && smsModalOpen && (
        <SmsBroadcastModal
          isOpen={smsModalOpen}
          onClose={() => setSmsModalOpen(false)}
          quarantineFarms={quarantineFarms}
          surveillanceFarms={surveillanceFarms}
        />
      )}
    </div>
  );
}

/**
 * MapWidget.jsx
 * A reusable Leaflet map component that renders farm markers on a map.
 * Accepts `farms` as a prop so it can be used inside the Dashboard
 * without needing to fetch data itself.
 *
 * The standalone DiseaseMap page continues to own its own data fetching
 * and realtime subscriptions, then passes the result to this widget.
 */
import { MapContainer, Marker, Popup, Tooltip, Circle, useMap } from 'react-leaflet';
import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { ShieldWarning as ShieldAlert } from '@phosphor-icons/react';
import { getFarmExposure } from '../../utils/geo';
import MapTileSwitcher from './MapTileSwitcher';

// ── Fix default Leaflet icons (must run once, module-level) ──────────────────
delete L.Icon.Default.prototype._getIconUrl;

const SHADOW_URL = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png';
const PIN_URLS = {
  safe:   'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png',
  danger: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
  closed: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-black.png',
};

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const labeledIconCache = new Map();

const PIN_LABEL_COLORS = {
  safe:   '#166534',
  danger: '#b91c1c',
  closed: '#475569',
};

function getLabeledPinIcon(variant, labelText) {
  const safeText = (labelText || '').trim();
  const key = `${variant}::${safeText}`;
  if (labeledIconCache.has(key)) return labeledIconCache.get(key);

  const iconUrl = PIN_URLS[variant] || PIN_URLS.safe;
  const labelColor = PIN_LABEL_COLORS[variant] || PIN_LABEL_COLORS.safe;
  const escaped = escapeHtml(safeText);
  const labelHtml = escaped
    ? `<span style="position:absolute;left:25px;top:16px;background:transparent;border:none;color:${labelColor};font-family:var(--font-body),system-ui,sans-serif;font-size:11px;font-weight:700;line-height:1.2;max-width:136px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;text-shadow:-1px -1px 0 rgba(255,255,255,0.92),1px -1px 0 rgba(255,255,255,0.92),-1px 1px 0 rgba(255,255,255,0.92),1px 1px 0 rgba(255,255,255,0.92),0 0 4px rgba(255,255,255,0.95);">${escaped}</span>`
    : '';

  const icon = L.divIcon({
    className: 'fa-pin-div-icon',
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    tooltipAnchor: [12, -34],
    html: `<div style="position:relative;width:25px;height:41px;background:transparent;">
      <img src="${SHADOW_URL}" alt="" style="position:absolute;left:0;top:0;width:41px;height:41px;pointer-events:none;" />
      <img src="${iconUrl}" alt="" style="position:relative;width:25px;height:41px;display:block;" />
      ${labelHtml}
    </div>`,
  });

  labeledIconCache.set(key, icon);
  return icon;
}

/**
 * A farm has an active incident only when there is an open (non-Resolved)
 * outbreak alert for it that has not been cleared by a Negative RADDL result.
 */
export function hasActiveIncident(farm) {
  if (farm.lab_result === 'Negative') return false;
  if (!farm.outbreak_status || farm.outbreak_status === 'Resolved') return false;
  return true;
}

/**
 * 1 km Infected Zone and 7 km Surveillance Zone rings are drawn for every
 * farm with an active (non-Resolved, non-Negative) incident.
 */
export function hasQuarantineZones(farm) {
  return hasActiveIncident(farm);
}

function resolveIcon(farm, showLabels = true) {
  const variant =
    farm.farm_status === 'Temporarily Closed' ? 'closed' :
    hasActiveIncident(farm)                   ? 'danger' :
                                                'safe';
  const label = showLabels ? (farm.farm_name || farm.owner_name || '') : '';
  return getLabeledPinIcon(variant, label);
}

function resolveZIndex(farm) {
  if (hasActiveIncident(farm)) return 1000;
  if (farm.farm_status === 'Temporarily Closed') return 100;
  return 200;
}

/**
 * Separate pins that share identical coordinates (e.g. Barangay Hall fallback coords)
 * in a small ~32m ring so overlapping Green pins never bury Red outbreak pins.
 */
function buildDisplayPositions(farms) {
  const sorted = [...farms].sort((a, b) => {
    const aInc = hasActiveIncident(a) ? 1 : 0;
    const bInc = hasActiveIncident(b) ? 1 : 0;
    if (aInc !== bInc) return aInc - bInc; // Draw healthy first, active incidents last (on top)
    return String(a.farm_id).localeCompare(String(b.farm_id));
  });

  const groups = new Map();
  for (const f of sorted) {
    const key = `${Number(f.latitude).toFixed(5)},${Number(f.longitude).toFixed(5)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }

  const posById = new Map();
  for (const list of groups.values()) {
    if (list.length === 1) {
      const only = list[0];
      posById.set(only.farm_id, [Number(only.latitude), Number(only.longitude)]);
      continue;
    }

    // Place highest-priority incident pin at exact center; fan others in a tiny ring
    const ordered = [...list].sort((a, b) => {
      const aInc = hasActiveIncident(a) ? 1 : 0;
      const bInc = hasActiveIncident(b) ? 1 : 0;
      return bInc - aInc;
    });

    const centerFarm = ordered[0];
    const baseLat = Number(centerFarm.latitude);
    const baseLng = Number(centerFarm.longitude);
    const centerIsIncident = hasActiveIncident(centerFarm);

    ordered.forEach((f, idx) => {
      if (idx === 0 && centerIsIncident) {
        posById.set(f.farm_id, [baseLat, baseLng]);
        return;
      }
      const ringCount = centerIsIncident ? ordered.length - 1 : ordered.length;
      const ringIdx = centerIsIncident ? idx - 1 : idx;
      const angle = (2 * Math.PI * ringIdx) / Math.max(1, ringCount);
      const radiusDeg = 0.00032; // ~35 meters at 14 deg N
      posById.set(f.farm_id, [
        baseLat + radiusDeg * Math.sin(angle),
        baseLng + radiusDeg * Math.cos(angle),
      ]);
    });
  }

  return { orderedFarms: sorted, posById };
}

import MapLockControl from './MapLockControl';

// Center of San Pablo City
const MAP_CENTER = [14.0722, 121.3253];

/**
 * Smoothly flies to a selected farm and opens its Leaflet popup when clicked from the sidebar.
 */
function MapFocusHandler({ focusTarget, markerRefs, posById }) {
  const map = useMap();

  useEffect(() => {
    const farm = focusTarget?.farm;
    if (!farm?.latitude || !farm?.longitude) return;

    const targetPos = posById?.get(farm.farm_id) ?? [farm.latitude, farm.longitude];
    const targetZoom = Math.max(map.getZoom(), 14);
    map.flyTo(targetPos, targetZoom, { duration: 0.7 });

    const marker = markerRefs.current[farm.farm_id];
    if (!marker) return undefined;

    const timer = setTimeout(() => {
      marker.openPopup();
    }, 250);
    return () => clearTimeout(timer);
  }, [focusTarget, map, markerRefs, posById]);

  return null;
}

function renderFarmDetailsCard(farm, hasIncident, exposure) {
  return (
    <div style={{ fontFamily: 'var(--font-body)', minWidth: 200, maxWidth: 265, whiteSpace: 'normal' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <strong style={{ fontSize: 13 }}>{farm.farm_name}</strong>
        {hasIncident && <ShieldAlert size={13} color="var(--color-danger)" />}
      </div>
      <p style={{ fontSize: 12, margin: '2px 0' }}><strong>Owner:</strong> {farm.owner_name}</p>
      <p style={{ fontSize: 12, margin: '2px 0' }}><strong>Barangay:</strong> {farm.barangay_name}</p>
      {farm.facility_address && (
        <p style={{ fontSize: 12, margin: '2px 0' }}>
          <strong>Address / Purok:</strong> {farm.facility_address}
        </p>
      )}
      <p style={{ fontSize: 12, margin: '2px 0' }}>
        <strong>Livestock:</strong> {farm.livestock_type_name}
        {farm.head_count != null ? ` (${Number(farm.head_count).toLocaleString()} heads)` : ''}
      </p>
      {typeof farm.is_approximate_location === 'boolean' && (
        <p style={{ fontSize: 11, margin: '2px 0' }}>
          <strong>Pin Accuracy:</strong>{' '}
          <span
            style={{
              fontWeight: 600,
              color: farm.is_approximate_location ? 'hsl(32, 85%, 34%)' : 'hsl(145, 58%, 30%)',
            }}
          >
            {farm.is_approximate_location
              ? 'Approximate (Barangay Center)'
              : 'Custom Farm Coordinates'}
          </span>
        </p>
      )}
      <p style={{ fontSize: 12, margin: '2px 0' }}>
        <strong>Status:</strong>{' '}
        {hasIncident
          ? (farm.lab_result === 'Positive'
              ? 'Confirmed Outbreak (1km/7km Quarantine)'
              : farm.outbreak_status === 'Acknowledged'
              ? 'Under Investigation (Samples Collected)'
              : 'Suspected Incident (Awaiting Dispatch)')
          : (farm.farm_status === 'Temporarily Closed'
              ? 'Temporarily Closed'
              : farm.lab_result === 'Negative'
              ? 'Healthy (Lab Cleared)'
              : 'Healthy / Active')}
      </p>
      {hasIncident && (
        <div style={{ marginTop: 6, padding: '6px 8px', background: 'var(--color-danger-light)', borderRadius: 4 }}>
          <p style={{ fontSize: 12, margin: '2px 0', color: 'var(--color-danger)' }}>
            <strong>Active Incident:</strong> {farm.latest_disease || 'Suspected Incident'}
          </p>
          <p style={{ fontSize: 11, margin: '2px 0', color: 'var(--color-danger)' }}>
            <strong>Lab Result:</strong> {farm.lab_result ? `${farm.lab_result} (RADDL)` : 'Pending Lab Confirmation'}
          </p>
          {farm.checkpoint_issued && (
            <p style={{ fontSize: 11, margin: '2px 0', fontWeight: 700, color: 'var(--color-danger)' }}>
              Quarantine Checkpoint Active
            </p>
          )}
        </div>
      )}
      {exposure?.zone === 'quarantine' && (
        <div style={{ marginTop: 6, padding: '6px 8px', background: 'hsl(4, 74%, 94%)', border: '1px solid hsl(4, 74%, 82%)', borderRadius: 4 }}>
          <p style={{ fontSize: 11, margin: '0 0 2px', fontWeight: 700, color: 'hsl(4, 74%, 38%)' }}>
            1 km Quarantine Zone Alert
          </p>
          <p style={{ fontSize: 11, margin: 0, color: 'hsl(4, 74%, 35%)', lineHeight: 1.4 }}>
            {exposure.minDistance.toFixed(2)} km from {exposure.nearestOutbreak?.farm_name || 'Outbreak'} — Strict Animal Movement Lockdown Required.
          </p>
        </div>
      )}
      {exposure?.zone === 'surveillance' && (
        <div style={{ marginTop: 6, padding: '6px 8px', background: 'hsl(38, 95%, 93%)', border: '1px solid hsl(38, 85%, 78%)', borderRadius: 4 }}>
          <p style={{ fontSize: 11, margin: '0 0 2px', fontWeight: 700, color: 'hsl(32, 85%, 30%)' }}>
            7 km Surveillance Zone
          </p>
          <p style={{ fontSize: 11, margin: 0, color: 'hsl(32, 80%, 28%)', lineHeight: 1.4 }}>
            {exposure.minDistance.toFixed(2)} km from {exposure.nearestOutbreak?.farm_name || 'Outbreak'} — Elevated Biosecurity &amp; Fever Monitoring.
          </p>
        </div>
      )}
      {exposure?.zone === 'safe' && (
        <p style={{ fontSize: 11, margin: '6px 0 0', fontWeight: 600, color: 'hsl(145, 58%, 32%)' }}>
          Outside Buffer Zones (&gt; 7 km Safe Area)
        </p>
      )}
    </div>
  );
}

/**
 * @param {object}   props
 * @param {Array}    props.farms       – Array of farm objects from v_map_farms view.
 *                                       Only farms with latitude & longitude are rendered.
 * @param {number}   props.zoom        – Initial zoom level (default 13).
 * @param {string}   props.className   – Optional CSS class for the MapContainer element.
 * @param {object}   props.style       – Optional inline style object for the MapContainer.
 * @param {object}   props.focusTarget – Optional `{ farm, nonce }` to pan to and open popup.
 */
export default function MapWidget({
  farms = [],
  zoom = 13,
  className = '',
  style = {},
  focusTarget = null,
  showLabels = true,
}) {
  const markerRefs = useRef({});
  const validFarms = farms.filter(f => f.latitude && f.longitude);
  const infectedFarms = validFarms.filter(hasActiveIncident);
  const { orderedFarms, posById } = buildDisplayPositions(validFarms);

  return (
    <MapContainer
      center={MAP_CENTER}
      zoom={zoom}
      scrollWheelZoom={false} // Initially false, managed by MapLockControl
      className={className}
      style={{ height: '100%', width: '100%', ...style }}
    >
      <MapTileSwitcher />

      {/* Lock Toggle for Scroll Zoom */}
      <MapLockControl />

      {/* Sidebar click-to-pan handler */}
      <MapFocusHandler focusTarget={focusTarget} markerRefs={markerRefs} posById={posById} />

      {/* ── Buffer Zones (Underneath Markers) ── */}
      {validFarms.map(farm => {
        if (!hasQuarantineZones(farm)) return null;
        return (
          <React.Fragment key={`buffers-${farm.farm_id}`}>
            {/* 7km Surveillance Zone - Orange */}
            <Circle
              center={[farm.latitude, farm.longitude]}
              radius={7000} // 7km in meters
              pathOptions={{
                color: '#f59e0b',
                fillColor: '#f59e0b',
                fillOpacity: 0.15,
                weight: 1.5,
                dashArray: '5, 5'
              }}
            />
            {/* 1km Infected Zone - Red */}
            <Circle
              center={[farm.latitude, farm.longitude]}
              radius={1000} // 1km in meters
              pathOptions={{
                color: '#ef4444',
                fillColor: '#ef4444',
                fillOpacity: 0.25,
                weight: 2
              }}
            />
          </React.Fragment>
        );
      })}

      {orderedFarms.map(farm => {
        const hasIncident = hasActiveIncident(farm);
        const showExposure = !hasIncident && farm.farm_status !== 'Temporarily Closed' && infectedFarms.length > 0;
        const exposure = showExposure ? getFarmExposure(farm, infectedFarms) : null;
        const position = posById.get(farm.farm_id) ?? [farm.latitude, farm.longitude];

        return (
          <Marker
            key={farm.farm_id}
            position={position}
            icon={resolveIcon(farm, showLabels)}
            zIndexOffset={resolveZIndex(farm)}
            eventHandlers={{
              click: (e) => e.target.closeTooltip(),
            }}
            ref={(el) => {
              if (el) markerRefs.current[farm.farm_id] = el;
              else delete markerRefs.current[farm.farm_id];
            }}
          >
            <Tooltip direction="top" offset={[0, -34]} opacity={1}>
              {renderFarmDetailsCard(farm, hasIncident, exposure)}
            </Tooltip>
            <Popup>
              {renderFarmDetailsCard(farm, hasIncident, exposure)}
            </Popup>
          </Marker>
        );
      })}
    </MapContainer>
  );
}

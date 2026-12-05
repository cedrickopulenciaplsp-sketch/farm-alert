import { useState, useEffect, useRef } from 'react';
import { TileLayer } from 'react-leaflet';
import L from 'leaflet';

/**
 * Reusable basemap switcher for Leaflet maps (OpenStreetMap Street View vs Esri Satellite Imagery).
 */
export default function MapTileSwitcher({ defaultLayer = 'street' }) {
  const [layer, setLayer] = useState(defaultLayer);
  const controlRef = useRef(null);

  useEffect(() => {
    const el = controlRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  return (
    <>
      {layer === 'satellite' ? (
        <>
          <TileLayer
            key="esri-satellite"
            attribution="Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
          />
          <TileLayer
            key="esri-labels"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
            opacity={0.85}
          />
        </>
      ) : (
        <TileLayer
          key="osm-street"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
      )}

      <div
        ref={controlRef}
        data-map-control="true"
        role="group"
        aria-label="Map layer switcher"
        style={{
          position: 'absolute',
          top: '16px',
          right: '60px',
          zIndex: 1000,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '2px',
          padding: '3px',
          background: 'var(--color-surface, #ffffff)',
          border: '1px solid var(--color-border, #e2e8f0)',
          borderRadius: '8px',
          boxShadow: 'var(--shadow-md, 0 4px 6px -1px rgba(0,0,0,0.1))',
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setLayer('street');
          }}
          style={{
            border: 'none',
            borderRadius: '6px',
            padding: '5px 10px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            background: layer === 'street' ? 'var(--color-brand, #228b57)' : 'transparent',
            color: layer === 'street' ? '#ffffff' : 'var(--color-text-secondary, #475569)',
            transition: 'all 0.15s ease',
          }}
        >
          Street Map
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setLayer('satellite');
          }}
          style={{
            border: 'none',
            borderRadius: '6px',
            padding: '5px 10px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            background: layer === 'satellite' ? 'var(--color-brand, #228b57)' : 'transparent',
            color: layer === 'satellite' ? '#ffffff' : 'var(--color-text-secondary, #475569)',
            transition: 'all 0.15s ease',
          }}
        >
          Satellite
        </button>
      </div>
    </>
  );
}

/**
 * geo.js — Geospatial calculation helpers for FarmAlert GIS buffer zones
 */

/**
 * Calculate the great-circle distance between two GPS coordinates in kilometers
 * using the Haversine formula.
 *
 * @param {number|string} lat1
 * @param {number|string} lon1
 * @param {number|string} lat2
 * @param {number|string} lon2
 * @returns {number|null} Distance in kilometers (rounded to 2 decimal places), or null if invalid.
 */
export function calculateHaversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const numLat1 = Number(lat1);
  const numLon1 = Number(lon1);
  const numLat2 = Number(lat2);
  const numLon2 = Number(lon2);

  if (
    Number.isNaN(numLat1) ||
    Number.isNaN(numLon1) ||
    Number.isNaN(numLat2) ||
    Number.isNaN(numLon2)
  ) {
    return null;
  }

  const R = 6371; // Earth's mean radius in kilometers
  const dLat = (numLat2 - numLat1) * (Math.PI / 180);
  const dLon = (numLon2 - numLon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(numLat1 * (Math.PI / 180)) *
      Math.cos(numLat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Number((R * c).toFixed(2));
}

/**
 * Determine a farm's buffer zone exposure relative to active outbreak farms.
 *
 * Zones (DA-BAI Protocol):
 * - 'quarantine'   : <= 1.0 km from nearest active outbreak (1 km Infected Zone)
 * - 'surveillance' : > 1.0 km and <= 7.0 km from nearest active outbreak (7 km Surveillance Zone)
 * - 'safe'         : > 7.0 km or no active outbreaks
 *
 * @param {object} farm
 * @param {Array}  activeOutbreakFarms
 * @returns {{ zone: 'quarantine'|'surveillance'|'safe', minDistance: number|null, nearestOutbreak: object|null }}
 */
export function getFarmExposure(farm, activeOutbreakFarms = []) {
  if (!farm?.latitude || !farm?.longitude || activeOutbreakFarms.length === 0) {
    return { zone: 'safe', minDistance: null, nearestOutbreak: null };
  }

  let minDistance = Infinity;
  let nearestOutbreak = null;

  for (const outbreak of activeOutbreakFarms) {
    if (!outbreak?.latitude || !outbreak?.longitude) continue;
    if (outbreak.farm_id === farm.farm_id) continue;

    const dist = calculateHaversineDistanceKm(
      farm.latitude,
      farm.longitude,
      outbreak.latitude,
      outbreak.longitude
    );

    if (dist != null && dist < minDistance) {
      minDistance = dist;
      nearestOutbreak = outbreak;
    }
  }

  if (minDistance === Infinity) {
    return { zone: 'safe', minDistance: null, nearestOutbreak: null };
  }

  if (minDistance <= 1.0) {
    return { zone: 'quarantine', minDistance, nearestOutbreak };
  }
  if (minDistance <= 7.0) {
    return { zone: 'surveillance', minDistance, nearestOutbreak };
  }

  return { zone: 'safe', minDistance, nearestOutbreak };
}

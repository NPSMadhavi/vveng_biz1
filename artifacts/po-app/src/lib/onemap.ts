/** Singapore OneMap (SLA) helpers — token is a JWT from OneMap auth. */

const DEFAULT_CENTER = { lat: 1.3521, lng: 103.8198 };

export function getOneMapToken(): string {
  const dedicated = String(import.meta.env.VITE_ONEMAP_TOKEN || "").trim();
  if (dedicated) return dedicated;
  // Users sometimes paste OneMap JWT into the Google key slot
  const maybe = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
  if (maybe.startsWith("eyJ")) return maybe;
  return "";
}

export function isOneMapToken(value: string): boolean {
  return value.trim().startsWith("eyJ");
}

export function getOneMapDefaultCenter() {
  return DEFAULT_CENTER;
}

export interface OneMapSearchHit {
  searchVal: string;
  address: string;
  latitude: number;
  longitude: number;
}

export async function searchOneMap(query: string, token: string): Promise<OneMapSearchHit[]> {
  const q = query.trim();
  if (!q || !token) return [];
  const url =
    `https://www.onemap.gov.sg/api/common/elastic/search` +
    `?searchVal=${encodeURIComponent(q)}&returnGeom=Y&getAddrDetails=Y&pageNum=1`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`OneMap search failed (${res.status})`);
  const data = await res.json();
  const rows = Array.isArray(data?.results) ? data.results : [];
  return rows
    .map((r: any) => {
      const lat = Number(r.LATITUDE ?? r.latitude);
      const lng = Number(r.LONGITUDE ?? r.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        searchVal: String(r.SEARCHVAL || r.searchVal || ""),
        address: String(r.ADDRESS || r.address || r.SEARCHVAL || `${lat}, ${lng}`),
        latitude: lat,
        longitude: lng,
      } satisfies OneMapSearchHit;
    })
    .filter(Boolean) as OneMapSearchHit[];
}

function formatPhotonAddress(props: Record<string, unknown>, lat: number, lng: number): string {
  const parts = [props.name, props.street, props.district, props.city, props.county, props.state, props.country]
    .map((part) => (part == null ? "" : String(part).trim()))
    .filter(Boolean);
  const unique = parts.filter((part, index) => parts.indexOf(part) === index);
  return unique.join(", ") || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

export function parseLatLngQuery(query: string): { lat: number; lng: number } | null {
  const match = query.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export async function searchPlaces(query: string): Promise<OneMapSearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const typed = parseLatLngQuery(q);
  if (typed) {
    return [{
      searchVal: q,
      address: `${typed.lat.toFixed(6)}, ${typed.lng.toFixed(6)}`,
      latitude: typed.lat,
      longitude: typed.lng,
    }];
  }
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const data = await res.json();
  const features = Array.isArray(data?.features) ? data.features : [];
  return features
    .map((feature: any) => {
      const lng = Number(feature?.geometry?.coordinates?.[0]);
      const lat = Number(feature?.geometry?.coordinates?.[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const props = feature?.properties && typeof feature.properties === "object" ? feature.properties : {};
      const address = formatPhotonAddress(props, lat, lng);
      return {
        searchVal: String(props.name || address),
        address,
        latitude: lat,
        longitude: lng,
      } satisfies OneMapSearchHit;
    })
    .filter(Boolean) as OneMapSearchHit[];
}

export async function reverseGeocodePlace(lat: number, lng: number): Promise<string> {
  const url = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`;
  const res = await fetch(url);
  if (!res.ok) return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const data = await res.json();
  const feature = Array.isArray(data?.features) ? data.features[0] : null;
  const props = feature?.properties && typeof feature.properties === "object" ? feature.properties : null;
  if (!props) return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  return formatPhotonAddress(props, lat, lng);
}

export async function reverseGeocodeOneMap(
  lat: number,
  lng: number,
  token: string,
): Promise<string> {
  if (!token) return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const url =
    `https://www.onemap.gov.sg/api/public/revgeocode` +
    `?location=${encodeURIComponent(`${lat},${lng}`)}&buffer=40&addressType=All&otherFeatures=N`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const data = await res.json();
  const first = Array.isArray(data?.GeocodeInfo) ? data.GeocodeInfo[0] : null;
  if (!first) return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const parts = [
    first.BUILDINGNAME,
    first.ROAD,
    first.POSTALCODE ? `Singapore ${first.POSTALCODE}` : "Singapore",
  ].filter(Boolean);
  return parts.join(", ") || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

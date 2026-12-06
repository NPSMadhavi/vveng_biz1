import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { LocateFixed, MapPin, AlertTriangle, Search } from "lucide-react";
import { hasValidCoordinates, loadGoogleMaps, parseCoordinate, getGoogleMapsApiKey } from "@/lib/google-maps";
import {
  getOneMapToken,
  isOneMapToken,
  reverseGeocodePlace,
  searchPlaces,
  type OneMapSearchHit,
} from "@/lib/onemap";

const GOOGLE_DEFAULT = { lat: 1.3521, lng: 103.8198 };

export interface LocationValue {
  address: string;
  latitude: number | null;
  longitude: number | null;
}

interface PickerProps {
  value: LocationValue;
  radius: number;
  onChange: (next: LocationValue) => void;
}

function coordsFromValue(value: LocationValue): { lat: number; lng: number } | null {
  const lat = parseCoordinate(value.latitude);
  const lng = parseCoordinate(value.longitude);
  if (lat == null || lng == null) return null;
  if (!hasValidCoordinates(lat, lng)) return null;
  return { lat, lng };
}

function getMapProvider(): "onemap" | "google" | "none" {
  const one = getOneMapToken();
  if (one && isOneMapToken(one)) return "onemap";
  const g = getGoogleMapsApiKey();
  if (g && !isOneMapToken(g)) return "google";
  return "none";
}

/** Public OpenStreetMap tiles — no API key required */
function addStreetBasemap(map: L.Map) {
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}

function ensureLeafletIcons() {
  // @ts-expect-error leaflet private
  delete L.Icon.Default.prototype._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
    iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
    shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  });
}

function OneMapLocationPicker({ value, radius, onChange }: PickerProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [searchText, setSearchText] = useState(value.address || "");
  const [hits, setHits] = useState<OneMapSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const lat = parseCoordinate(value.latitude);
  const lng = parseCoordinate(value.longitude);

  useEffect(() => {
    setSearchText(value.address || "");
  }, [value.address]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    let resizeObs: ResizeObserver | null = null;
    let cancelled = false;

    try {
      ensureLeafletIcons();
      const initial = coordsFromValue(value);
      const start = initial || GOOGLE_DEFAULT;
      const map = L.map(mapContainerRef.current, {
        minZoom: 2,
        maxZoom: 19,
        zoomControl: true,
        worldCopyJump: true,
      });

      addStreetBasemap(map);

      const marker = L.marker([start.lat, start.lng], { draggable: true }).addTo(map);
      const circle = L.circle([start.lat, start.lng], {
        radius: radius || 100,
        color: "#2563EB",
        fillColor: "#2563EB",
        fillOpacity: 0.16,
        weight: 2,
      }).addTo(map);
      map.setView([start.lat, start.lng], initial ? 16 : 12);

      mapRef.current = map;
      markerRef.current = marker;
      circleRef.current = circle;
      setMapError(null);

      const showPin = (nextLat: number, nextLng: number) => {
        marker.setLatLng([nextLat, nextLng]);
        circle.setLatLng([nextLat, nextLng]);
        if (!map.hasLayer(marker)) marker.addTo(map);
        if (!map.hasLayer(circle)) circle.addTo(map);
        map.setView([nextLat, nextLng], Math.max(map.getZoom(), 16));
        map.invalidateSize();
      };

      const applyLatLng = async (nextLat: number, nextLng: number) => {
        showPin(nextLat, nextLng);
        try {
          const address = await reverseGeocodePlace(nextLat, nextLng);
          setSearchText(address);
          onChangeRef.current({ address, latitude: nextLat, longitude: nextLng });
        } catch {
          const fallback = `${nextLat.toFixed(6)}, ${nextLng.toFixed(6)}`;
          setSearchText(fallback);
          onChangeRef.current({ address: fallback, latitude: nextLat, longitude: nextLng });
        }
      };

      map.on("click", (e: L.LeafletMouseEvent) => {
        void applyLatLng(e.latlng.lat, e.latlng.lng);
      });
      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        void applyLatLng(pos.lat, pos.lng);
      });

      const fitMap = () => {
        if (cancelled) return;
        map.invalidateSize({ animate: false });
      };
      requestAnimationFrame(fitMap);
      setTimeout(fitMap, 100);
      setTimeout(fitMap, 350);
      setTimeout(fitMap, 700);

      if (typeof ResizeObserver !== "undefined" && mapContainerRef.current) {
        resizeObs = new ResizeObserver(() => fitMap());
        resizeObs.observe(mapContainerRef.current);
      }
    } catch (err: any) {
      setMapError(err?.message || "Failed to load the map");
    }

    return () => {
      cancelled = true;
      resizeObs?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (circleRef.current) circleRef.current.setRadius(radius || 100);
    const pos = coordsFromValue(value);
    if (mapRef.current && markerRef.current && circleRef.current && pos) {
      markerRef.current.setLatLng([pos.lat, pos.lng]);
      circleRef.current.setLatLng([pos.lat, pos.lng]);
      mapRef.current.setView([pos.lat, pos.lng], Math.max(mapRef.current.getZoom(), 16));
      setTimeout(() => mapRef.current?.invalidateSize(), 50);
    }
  }, [value.latitude, value.longitude, radius]);

  const pickHit = (hit: OneMapSearchHit) => {
    setHits([]); // close dropdown after selection
    setMapError(null);
    setSearchText(hit.address);
    if (mapRef.current && markerRef.current && circleRef.current) {
      mapRef.current.setView([hit.latitude, hit.longitude], 16);
      markerRef.current.setLatLng([hit.latitude, hit.longitude]);
      circleRef.current.setLatLng([hit.latitude, hit.longitude]);
      if (!mapRef.current.hasLayer(markerRef.current)) markerRef.current.addTo(mapRef.current);
      if (!mapRef.current.hasLayer(circleRef.current)) circleRef.current.addTo(mapRef.current);
      setTimeout(() => mapRef.current?.invalidateSize(), 50);
    }
    onChange({ address: hit.address, latitude: hit.latitude, longitude: hit.longitude });
  };

  const runSearch = async () => {
    if (!searchText.trim()) return;
    setSearching(true);
    setHits([]);
    try {
      const results = await searchPlaces(searchText);
      if (results.length === 0) {
        setHits([]);
        setMapError("No matching place. Try an area name or coordinates like 17.74, 83.25.");
      } else if (results.length === 1) {
        setMapError(null);
        pickHit(results[0]);
      } else {
        // Show list; close only after user picks one
        setMapError(null);
        setHits(results.slice(0, 6));
      }
    } catch (err: any) {
      setMapError(err?.message || "Place search failed.");
    } finally {
      setSearching(false);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setMapError("Geolocation is not supported by this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        if (mapRef.current && markerRef.current && circleRef.current) {
          mapRef.current.setView([nextLat, nextLng], 16);
          markerRef.current.setLatLng([nextLat, nextLng]);
          circleRef.current.setLatLng([nextLat, nextLng]);
        }
        try {
          const address = await reverseGeocodePlace(nextLat, nextLng);
          setSearchText(address);
          onChange({ address, latitude: nextLat, longitude: nextLng });
        } catch {
          const fallback = `${nextLat.toFixed(6)}, ${nextLng.toFixed(6)}`;
          setSearchText(fallback);
          onChange({ address: fallback, latitude: nextLat, longitude: nextLng });
        }
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setMapError(err.message || "Location permission denied.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <MapPin className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              if (hits.length) setHits([]);
              onChange({ ...value, address: e.target.value });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void runSearch();
              }
              if (e.key === "Escape") setHits([]);
            }}
            placeholder="Search area, address, or coordinates..."
            className="pl-8 pr-10 text-sm"
          />
          <button
            type="button"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            onClick={() => void runSearch()}
            title="Search place"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="shrink-0 gap-1.5 text-xs"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          {locating ? "Locating..." : "Current"}
        </Button>
      </div>

      {hits.length > 0 && (
        <div className="rounded-md border bg-white shadow-sm max-h-40 overflow-auto">
          {hits.map((hit, idx) => (
            <button
              key={`${hit.latitude}-${hit.longitude}-${idx}`}
              type="button"
              className="w-full text-left px-3 py-2 text-xs hover:bg-muted/50 border-b last:border-b-0"
              onClick={() => pickHit(hit)}
            >
              <span className="font-medium">{hit.searchVal || hit.address}</span>
              {hit.searchVal && hit.address !== hit.searchVal && (
                <span className="block text-muted-foreground truncate">{hit.address}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {searching && <p className="text-[11px] text-muted-foreground">Searching…</p>}

      {mapError ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <p className="font-medium">Map notice</p>
            <p className="text-[11px] mt-0.5">{mapError}</p>
          </div>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <p className="text-[11px] text-muted-foreground">
          Search an address, or click / drag the pin on the map to set the site location.
        </p>
        <div
          ref={mapContainerRef}
          className="w-full h-56 min-h-[224px] rounded-md border border-slate-200 bg-slate-100 overflow-hidden relative z-[1]"
          style={{ minHeight: 224 }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border bg-muted/30 px-2.5 py-1.5">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Latitude</p>
          <p className="font-mono text-xs tabular-nums text-gray-900">{lat != null ? lat.toFixed(6) : "—"}</p>
        </div>
        <div className="rounded-md border bg-muted/30 px-2.5 py-1.5">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Longitude</p>
          <p className="font-mono text-xs tabular-nums text-gray-900">{lng != null ? lng.toFixed(6) : "—"}</p>
        </div>
      </div>
    </div>
  );
}

function GoogleMapsLocationPickerInner({ value, radius, onChange }: PickerProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const circleRef = useRef<any>(null);
  const geocoderRef = useRef<any>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [searchText, setSearchText] = useState(value.address || "");
  const [mapError, setMapError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const lat = parseCoordinate(value.latitude);
  const lng = parseCoordinate(value.longitude);

  useEffect(() => {
    setSearchText(value.address || "");
  }, [value.address]);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then((maps) => {
        if (cancelled || !mapContainerRef.current) return;
        setMapError(null);
        const initial = coordsFromValue(value);
        const center = initial || GOOGLE_DEFAULT;
        const map = new maps.Map(mapContainerRef.current, {
          center,
          zoom: initial ? 16 : 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });
        mapRef.current = map;
        geocoderRef.current = new maps.Geocoder();
        const marker = new maps.Marker({ position: center, map, draggable: true });
        markerRef.current = marker;
        const circle = new maps.Circle({
          map,
          center,
          radius: radius || 100,
          fillColor: "#2563EB",
          fillOpacity: 0.16,
          strokeColor: "#2563EB",
          strokeOpacity: 0.8,
          strokeWeight: 2,
        });
        circleRef.current = circle;

        const reverseGeocode = (nextLat: number, nextLng: number) => {
          geocoderRef.current?.geocode({ location: { lat: nextLat, lng: nextLng } }, (results: any, status: string) => {
            const formatted =
              status === "OK" && Array.isArray(results) && results[0]?.formatted_address
                ? String(results[0].formatted_address)
                : `${nextLat.toFixed(6)}, ${nextLng.toFixed(6)}`;
            setSearchText(formatted);
            onChangeRef.current({ address: formatted, latitude: nextLat, longitude: nextLng });
          });
        };

        map.addListener("click", (e: any) => {
          const nextLat = e.latLng.lat();
          const nextLng = e.latLng.lng();
          marker.setPosition({ lat: nextLat, lng: nextLng });
          circle.setCenter({ lat: nextLat, lng: nextLng });
          reverseGeocode(nextLat, nextLng);
        });
        marker.addListener("dragend", () => {
          const pos = marker.getPosition();
          if (!pos) return;
          const nextLat = pos.lat();
          const nextLng = pos.lng();
          circle.setCenter({ lat: nextLat, lng: nextLng });
          reverseGeocode(nextLat, nextLng);
        });

        if (searchInputRef.current && maps.places?.Autocomplete) {
          const autocomplete = new maps.places.Autocomplete(searchInputRef.current, {
            fields: ["formatted_address", "geometry", "name"],
          });
          autocomplete.addListener("place_changed", () => {
            const place = autocomplete.getPlace();
            const loc = place?.geometry?.location;
            if (!loc) return;
            const nextLat = loc.lat();
            const nextLng = loc.lng();
            const formatted = place.formatted_address || place.name || `${nextLat.toFixed(6)}, ${nextLng.toFixed(6)}`;
            map.setCenter({ lat: nextLat, lng: nextLng });
            map.setZoom(16);
            marker.setPosition({ lat: nextLat, lng: nextLng });
            circle.setCenter({ lat: nextLat, lng: nextLng });
            setSearchText(formatted);
            onChangeRef.current({ address: formatted, latitude: nextLat, longitude: nextLng });
          });
        }
      })
      .catch((err: any) => {
        if (!cancelled) setMapError(err?.message || "Unable to load Google Maps");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (circleRef.current) circleRef.current.setRadius(radius || 100);
    const pos = coordsFromValue(value);
    if (mapRef.current && markerRef.current && circleRef.current && pos) {
      markerRef.current.setPosition(pos);
      circleRef.current.setCenter(pos);
      mapRef.current.panTo(pos);
    }
  }, [value.latitude, value.longitude, radius]);

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setMapError("Geolocation is not supported by this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        if (mapRef.current && markerRef.current && circleRef.current) {
          mapRef.current.setCenter({ lat: nextLat, lng: nextLng });
          mapRef.current.setZoom(16);
          markerRef.current.setPosition({ lat: nextLat, lng: nextLng });
          circleRef.current.setCenter({ lat: nextLat, lng: nextLng });
        }
        if (geocoderRef.current) {
          geocoderRef.current.geocode({ location: { lat: nextLat, lng: nextLng } }, (results: any, status: string) => {
            const formatted =
              status === "OK" && Array.isArray(results) && results[0]?.formatted_address
                ? String(results[0].formatted_address)
                : `${nextLat.toFixed(6)}, ${nextLng.toFixed(6)}`;
            setSearchText(formatted);
            onChange({ address: formatted, latitude: nextLat, longitude: nextLng });
            setLocating(false);
          });
        } else {
          const fallback = `${nextLat.toFixed(6)}, ${nextLng.toFixed(6)}`;
          setSearchText(fallback);
          onChange({ address: fallback, latitude: nextLat, longitude: nextLng });
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        setMapError(err.message || "Location permission denied.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <MapPin className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            ref={searchInputRef}
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              onChange({ ...value, address: e.target.value });
            }}
            placeholder="Search site address on Google Maps..."
            className="pl-8 text-sm"
          />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handleUseCurrentLocation} disabled={locating} className="shrink-0 gap-1.5 text-xs">
          <LocateFixed className="h-3.5 w-3.5" />
          {locating ? "Locating..." : "Current"}
        </Button>
      </div>
      {mapError ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <p className="font-medium">Google Maps unavailable</p>
            <p className="text-[11px] mt-0.5">{mapError}</p>
          </div>
        </div>
      ) : (
        <div ref={mapContainerRef} className="w-full h-44 rounded-md border border-slate-200 bg-slate-100 overflow-hidden" />
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border bg-muted/30 px-2.5 py-1.5">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Latitude</p>
          <p className="font-mono text-xs tabular-nums">{lat != null ? lat.toFixed(6) : "—"}</p>
        </div>
        <div className="rounded-md border bg-muted/30 px-2.5 py-1.5">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Longitude</p>
          <p className="font-mono text-xs tabular-nums">{lng != null ? lng.toFixed(6) : "—"}</p>
        </div>
      </div>
    </div>
  );
}

export function GoogleMapsLocationPicker(props: PickerProps) {
  return <OneMapLocationPicker {...props} />;
}

export function GoogleMapsPreview({
  latitude,
  longitude,
  radius = 100,
  heightClass = "h-36",
  showCoordinates = true,
}: {
  latitude?: number | string | null;
  longitude?: number | string | null;
  radius?: number;
  heightClass?: string;
  showCoordinates?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const lat = parseCoordinate(latitude);
  const lng = parseCoordinate(longitude);
  const provider = getMapProvider();

  useEffect(() => {
    if (lat == null || lng == null || !hasValidCoordinates(lat, lng)) return;
    let cancelled = false;
    let map: L.Map | null = null;

    if (provider === "onemap") {
      try {
        if (!containerRef.current) return;
        ensureLeafletIcons();
        map = L.map(containerRef.current, {
          center: [lat, lng],
          zoom: 15,
          zoomControl: false,
          dragging: false,
          scrollWheelZoom: false,
          doubleClickZoom: false,
          boxZoom: false,
          keyboard: false,
        });
        addStreetBasemap(map);
        L.marker([lat, lng]).addTo(map);
        L.circle([lat, lng], {
          radius: radius || 100,
          color: "#2563EB",
          fillColor: "#2563EB",
          fillOpacity: 0.16,
          weight: 2,
        }).addTo(map);
        setError(null);
        setTimeout(() => map?.invalidateSize(), 150);
      } catch (err: any) {
        if (!cancelled) setError(err?.message || "Map preview unavailable");
      }
      return () => {
        cancelled = true;
        map?.remove();
      };
    }

    if (provider === "google") {
      loadGoogleMaps()
        .then((maps) => {
          if (cancelled || !containerRef.current) return;
          setError(null);
          const center = { lat, lng };
          const gmap = new maps.Map(containerRef.current, {
            center,
            zoom: 15,
            disableDefaultUI: true,
            gestureHandling: "cooperative",
          });
          new maps.Marker({ position: center, map: gmap });
          new maps.Circle({
            map: gmap,
            center,
            radius: radius || 100,
            fillColor: "#2563EB",
            fillOpacity: 0.16,
            strokeColor: "#2563EB",
            strokeOpacity: 0.8,
            strokeWeight: 2,
          });
        })
        .catch((err: any) => {
          if (!cancelled) setError(err?.message || "Map preview unavailable");
        });
      return () => {
        cancelled = true;
      };
    }

    setError("Map not configured");
    return () => {
      cancelled = true;
    };
  }, [lat, lng, radius, provider]);

  if (lat == null || lng == null || !hasValidCoordinates(lat, lng)) return null;

  return (
    <div className="space-y-1.5">
      {error ? (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
          Map unavailable — coordinates: {lat.toFixed(6)}, {lng.toFixed(6)} ({radius}m radius)
        </div>
      ) : (
        <div ref={containerRef} className={`w-full ${heightClass} rounded-md border border-slate-200 bg-slate-100 overflow-hidden z-0`} />
      )}
      {showCoordinates && (
        <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
          Lat {lat.toFixed(6)} · Lng {lng.toFixed(6)} · {radius || 100}m
        </p>
      )}
    </div>
  );
}

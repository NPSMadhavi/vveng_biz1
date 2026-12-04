import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { LocateFixed, MapPin, AlertTriangle } from "lucide-react";
import { loadGoogleMaps } from "@/lib/google-maps";

const DEFAULT_CENTER = { lat: 1.3521, lng: 103.8198 }; // Singapore default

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

export function GoogleMapsLocationPicker({ value, radius, onChange }: PickerProps) {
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

  useEffect(() => {
    setSearchText(value.address || "");
  }, [value.address]);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then((maps) => {
        if (cancelled || !mapContainerRef.current) return;
        setMapError(null);

        const hasCoords =
          typeof value.latitude === "number" &&
          Number.isFinite(value.latitude) &&
          typeof value.longitude === "number" &&
          Number.isFinite(value.longitude);
        const center = hasCoords ? { lat: value.latitude!, lng: value.longitude! } : DEFAULT_CENTER;

        const map = new maps.Map(mapContainerRef.current, {
          center,
          zoom: hasCoords ? 16 : 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });
        mapRef.current = map;
        geocoderRef.current = new maps.Geocoder();

        const marker = new maps.Marker({
          position: center,
          map,
          draggable: true,
        });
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

        const reverseGeocode = (lat: number, lng: number) => {
          geocoderRef.current?.geocode({ location: { lat, lng } }, (results: any, status: string) => {
            const formatted =
              status === "OK" && Array.isArray(results) && results[0]?.formatted_address
                ? String(results[0].formatted_address)
                : `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
            setSearchText(formatted);
            onChangeRef.current({ address: formatted, latitude: lat, longitude: lng });
          });
        };

        map.addListener("click", (e: any) => {
          const lat = e.latLng.lat();
          const lng = e.latLng.lng();
          marker.setPosition({ lat, lng });
          circle.setCenter({ lat, lng });
          reverseGeocode(lat, lng);
        });

        marker.addListener("dragend", () => {
          const pos = marker.getPosition();
          if (!pos) return;
          const lat = pos.lat();
          const lng = pos.lng();
          circle.setCenter({ lat, lng });
          reverseGeocode(lat, lng);
        });

        if (searchInputRef.current && maps.places?.Autocomplete) {
          const autocomplete = new maps.places.Autocomplete(searchInputRef.current, {
            fields: ["formatted_address", "geometry", "name"],
          });
          autocomplete.addListener("place_changed", () => {
            const place = autocomplete.getPlace();
            const loc = place?.geometry?.location;
            if (!loc) return;
            const lat = loc.lat();
            const lng = loc.lng();
            const formatted = place.formatted_address || place.name || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
            map.setCenter({ lat, lng });
            map.setZoom(16);
            marker.setPosition({ lat, lng });
            circle.setCenter({ lat, lng });
            setSearchText(formatted);
            onChangeRef.current({ address: formatted, latitude: lat, longitude: lng });
          });
        }
      })
      .catch((err: any) => {
        if (!cancelled) setMapError(err?.message || "Unable to load Google Maps");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Sync marker & circle when external value or radius changes
  useEffect(() => {
    if (circleRef.current) {
      circleRef.current.setRadius(radius || 100);
    }
    if (
      mapRef.current &&
      markerRef.current &&
      circleRef.current &&
      typeof value.latitude === "number" &&
      typeof value.longitude === "number"
    ) {
      const pos = { lat: value.latitude, lng: value.longitude };
      markerRef.current.setPosition(pos);
      circleRef.current.setCenter(pos);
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
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (mapRef.current && markerRef.current && circleRef.current) {
          mapRef.current.setCenter({ lat, lng });
          mapRef.current.setZoom(16);
          markerRef.current.setPosition({ lat, lng });
          circleRef.current.setCenter({ lat, lng });
        }
        if (geocoderRef.current) {
          geocoderRef.current.geocode({ location: { lat, lng } }, (results: any, status: string) => {
            const formatted =
              status === "OK" && Array.isArray(results) && results[0]?.formatted_address
                ? String(results[0].formatted_address)
                : `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
            setSearchText(formatted);
            onChange({ address: formatted, latitude: lat, longitude: lng });
            setLocating(false);
          });
        } else {
          const fallback = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
          setSearchText(fallback);
          onChange({ address: fallback, latitude: lat, longitude: lng });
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="shrink-0 gap-1.5 text-xs"
          title="Use current browser location"
        >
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
        <div
          ref={mapContainerRef}
          className="w-full h-44 rounded-md border border-slate-200 bg-slate-100 overflow-hidden"
        />
      )}
    </div>
  );
}

export function GoogleMapsPreview({
  latitude,
  longitude,
  radius = 100,
  heightClass = "h-36",
}: {
  latitude?: number | null;
  longitude?: number | null;
  radius?: number;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof latitude !== "number" || typeof longitude !== "number") return;
    let cancelled = false;
    loadGoogleMaps()
      .then((maps) => {
        if (cancelled || !containerRef.current) return;
        setError(null);
        const center = { lat: latitude, lng: longitude };
        const map = new maps.Map(containerRef.current, {
          center,
          zoom: 15,
          disableDefaultUI: true,
          gestureHandling: "cooperative",
        });
        new maps.Marker({ position: center, map });
        new maps.Circle({
          map,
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
  }, [latitude, longitude, radius]);

  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  if (error) {
    return (
      <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
        Coordinates: {latitude.toFixed(6)}, {longitude.toFixed(6)} ({radius}m radius)
      </div>
    );
  }
  return <div ref={containerRef} className={`w-full ${heightClass} rounded-md border border-slate-200 bg-slate-100 overflow-hidden`} />;
}

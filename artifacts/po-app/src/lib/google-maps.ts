let googleMapsPromise: Promise<any> | null = null;

export function getGoogleMapsApiKey(): string {
  const key = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
  // OneMap JWTs start with eyJ — never pass those to Google Maps
  if (!key || key.startsWith("eyJ")) return "";
  return key;
}

/** Coerce API/DB values (string | number | null) into a finite coordinate. */
export function parseCoordinate(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function hasValidCoordinates(lat: unknown, lng: unknown): boolean {
  const latitude = parseCoordinate(lat);
  const longitude = parseCoordinate(lng);
  if (latitude == null || longitude == null) return false;
  if (latitude < -90 || latitude > 90) return false;
  if (longitude < -180 || longitude > 180) return false;
  return true;
}

export function loadGoogleMaps(): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Maps can only be loaded in the browser"));
  }
  if ((window as any).google?.maps?.places) {
    return Promise.resolve((window as any).google.maps);
  }
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return Promise.reject(
      new Error(
        "Google Maps key missing. Use a Google key starting with AIza…, or set VITE_ONEMAP_TOKEN for Singapore OneMap.",
      ),
    );
  }
  if (googleMapsPromise) return googleMapsPromise;

  googleMapsPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-bizone-gmaps="1"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => {
        if ((window as any).google?.maps) resolve((window as any).google.maps);
        else reject(new Error("Google Maps failed to initialize"));
      });
      existing.addEventListener("error", () => reject(new Error("Failed to load Google Maps script")));
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places&v=weekly`;
    script.async = true;
    script.defer = true;
    script.setAttribute("data-bizone-gmaps", "1");
    script.onload = () => {
      if ((window as any).google?.maps) resolve((window as any).google.maps);
      else reject(new Error("Google Maps failed to initialize"));
    };
    script.onerror = () => {
      googleMapsPromise = null;
      reject(new Error("Failed to load Google Maps script. Check your API key and network."));
    };
    document.head.appendChild(script);
  });

  return googleMapsPromise;
}

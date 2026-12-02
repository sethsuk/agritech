/** A GPS fix with its accuracy radius, so the UI can show "±8 m" — a bare "✓" gave no sense of quality. */
export interface GpsFix {
  lat: number;
  long: number;
  accuracyMeters: number;
}

export type GpsError = "unsupported" | "denied" | "unavailable" | "imprecise";

/** A tree's saved location must be at least this precise (± metres). Trees are ~9 m apart. */
export const TREE_LOCATION_MAX_ACCURACY_M = 10;

/**
 * Watch the position until a fix is at least `targetAccuracy` precise, or `timeoutMs`
 * passes; reports every sharper fix to `onUpdate` so the UI can show "±23 m… ±8 m".
 * Resolves with the precise fix; rejects "imprecise" (with the best fix seen) on timeout.
 * Exists because one getCurrentPosition read happily returned ±35 m fixes, and three
 * trees captured seconds apart got the identical (cached) coordinates.
 */
export function readPreciseGps(
  onUpdate: (fix: GpsFix) => void,
  targetAccuracy = TREE_LOCATION_MAX_ACCURACY_M,
  timeoutMs = 30_000,
): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject({ code: "unsupported" satisfies GpsError });
      return;
    }
    let best: GpsFix | null = null;
    const finish = (fn: () => void) => { navigator.geolocation.clearWatch(id); clearTimeout(timer); fn(); };
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const fix = { lat: pos.coords.latitude, long: pos.coords.longitude, accuracyMeters: Math.round(pos.coords.accuracy) };
        if (best && best.accuracyMeters <= fix.accuracyMeters) return;
        best = fix;
        onUpdate(fix);
        if (fix.accuracyMeters <= targetAccuracy) finish(() => resolve(fix));
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) finish(() => reject({ code: "denied" satisfies GpsError }));
        // Other errors are often transient while the receiver warms up — keep waiting.
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs },
    );
    const timer = setTimeout(
      () => finish(() => reject({ code: (best ? "imprecise" : "unavailable") satisfies GpsError, best })),
      timeoutMs,
    );
  });
}


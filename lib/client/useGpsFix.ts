import { useCallback, useEffect, useRef, useState } from "react";

export type GpsState = { status: "reading" } | { status: "ok"; lat: number; long: number; accuracy: number } | { status: "off" };

/**
 * GPS for a form: watched while the form is open, keeping the MOST ACCURATE fix (a phone's
 * first fix is often ±30 m+ and sharpens over the next seconds). Its ± radius is sent with the
 * log, so the server allows for it instead of flagging "too far". Shown (GpsChip), with a
 * retry, when it fails (it used to fail silently → gps_missing).
 */
export function useGpsFix() {
  const [gps, setGps] = useState<GpsState>({ status: "reading" });
  const gpsRef = useRef<GpsState>({ status: "reading" });
  const watchId = useRef<number | null>(null);
  const readGps = useCallback(() => {
    if (!navigator.geolocation) { setGps((gpsRef.current = { status: "off" })); return; }
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    setGps((gpsRef.current = { status: "reading" }));
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const accuracy = Math.round(pos.coords.accuracy);
        const prev = gpsRef.current;
        if (prev.status === "ok" && prev.accuracy <= accuracy) return; // keep the sharper fix
        setGps((gpsRef.current = { status: "ok", lat: pos.coords.latitude, long: pos.coords.longitude, accuracy }));
      },
      () => { if (gpsRef.current.status !== "ok") setGps((gpsRef.current = { status: "off" })); },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }, []);
  useEffect(() => {
    readGps();
    return () => { if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current); };
  }, [readGps]);

  /** At submit: if the first fix hasn't arrived yet, wait a little for it (≤ 10 s). As the
   *  request fields every submission sends. */
  const settledGps = useCallback(async () => {
    for (let waited = 0; gpsRef.current.status === "reading" && waited < 10_000; waited += 250) {
      await new Promise((r) => setTimeout(r, 250));
    }
    const fix = gpsRef.current;
    return fix.status === "ok"
      ? { gpsLat: fix.lat, gpsLong: fix.long, gpsAccuracy: fix.accuracy }
      : { gpsLat: null, gpsLong: null, gpsAccuracy: null };
  }, []);

  return { gps, readGps, settledGps };
}

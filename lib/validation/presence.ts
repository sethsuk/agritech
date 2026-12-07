import type { DbTree } from "@/types/database";

function haversineMeters(
  lat1: number, lon1: number,
  lat2: number, lon2: number,
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * The farm "fence": a centre and a radius (deployment config). Phone GPS can't tell one
 * tree from the next (trees ~9 m apart; a phone under canopy is off by 10–30 m, and cheap
 * phones repeat stale fixes), but it CAN tell whether someone is at the farm at all — which
 * is what catches logging from home or the road. The QR scan proves which tree.
 * Read per call (not at import) so tests and a changed env take effect.
 */
export function farmFence() {
  const num = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return v !== undefined && v !== "" && Number.isFinite(n) ? n : fallback;
  };
  return {
    // Default: the middle of zone A (Thipwiman), from the locations captured Dec 2026.
    lat: num(process.env.FARM_LAT, 20.031561),
    long: num(process.env.FARM_LONG, 99.990976),
    radiusMeters: num(process.env.FARM_RADIUS_M, 1000),
  };
}

export function checkPresence(params: {
  /**
   * The scanned QR payload, or null when the form was opened without a scan — from the
   * worker home list's to-do (owner's ruling, Dec 2026: no scan needed, no flag; presence
   * then rests on the at-the-farm GPS check, like a typed QR payload already does).
   */
  qrValue: string | null;
  tree: DbTree;
  gpsLat: number | null;
  gpsLong: number | null;
  /** The worker's fix ± radius (m); unknown → treated as exact. */
  gpsAccuracy?: number | null;
}): { flags: string[]; gpsDistanceMeters: number | null } {
  const flags: string[] = [];
  let gpsDistanceMeters: number | null = null;

  // A worker who typed the tree ID (camera broken, label unreadable) submits the bare ID
  // instead of the QR payload. That's reviewable but not fraud — distinct flag, no
  // tier-1 fraud alert. A *different* QR value is still a mismatch.
  if (params.qrValue === null) {
    // opened without a scan — not flagged (see above)
  } else if (params.qrValue.trim().toUpperCase() === params.tree.tree_id) {
    flags.push("manual_entry");
  } else if (params.qrValue !== params.tree.qr_code) {
    flags.push("qr_mismatch");
  }

  if (params.gpsLat === null || params.gpsLong === null) {
    flags.push("gps_missing"); // can't confirm they were at the farm — reviewable, no alert
    return { flags, gpsDistanceMeters };
  }

  // At the farm? Flag only when even the nearest the worker could really be (their fix
  // minus its ± accuracy) is outside the fence.
  const fence = farmFence();
  const fromFarm = haversineMeters(params.gpsLat, params.gpsLong, fence.lat, fence.long);
  if (fromFarm - Math.max(0, params.gpsAccuracy ?? 0) > fence.radiusMeters) {
    flags.push("gps_off_farm");
  }

  // Distance from the tree's saved spot — recorded as a quiet trail for managers, never
  // flagged: per-tree GPS isn't reliable enough to judge anyone (tree locations are
  // also on hold). Only for trees whose location was captured on site.
  if (params.tree.location_set_at) {
    gpsDistanceMeters = haversineMeters(
      params.gpsLat, params.gpsLong, Number(params.tree.lat), Number(params.tree.long),
    );
  }

  return { flags, gpsDistanceMeters };
}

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

const parsedTolerance = Number(process.env.GPS_TOLERANCE_METERS ?? 15);
// A typo'd env value (NaN) would make `distance > NaN` always false — the check silently off.
const GPS_TOLERANCE_METERS = Number.isFinite(parsedTolerance) ? parsedTolerance : 15;
/** Assumed accuracy of a tree location captured before accuracy was recorded (022). */
const UNKNOWN_TREE_ACCURACY_METERS = 10;

export function checkPresence(params: {
  qrValue: string;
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
  if (params.qrValue.trim().toUpperCase() === params.tree.tree_id) {
    flags.push("manual_entry");
  } else if (params.qrValue !== params.tree.qr_code) {
    flags.push("qr_mismatch");
  }

  // No GPS verdict for a tree whose real location was never captured: its coordinates
  // are a placeholder, so any distance would be meaningless and every scan would raise a
  // false tier-1 fraud alert. The check switches on per tree once it is located.
  if (!params.tree.location_set_at) {
    return { flags, gpsDistanceMeters };
  }

  if (params.gpsLat === null || params.gpsLong === null) {
    flags.push("gps_missing");
  } else {
    gpsDistanceMeters = haversineMeters(
      params.gpsLat, params.gpsLong,
      Number(params.tree.lat), Number(params.tree.long),
    );
    // Both positions are fuzzy: the worker's fix (±gpsAccuracy) and the tree's saved spot
    // (±location_accuracy_m). Flag only when even the closest the two could really be is
    // beyond the tolerance — a ±35 m fix 25 m from the tree proves nothing.
    const fixAccuracy = Math.max(0, params.gpsAccuracy ?? 0);
    const treeAccuracy = Math.max(0, Number(params.tree.location_accuracy_m ?? UNKNOWN_TREE_ACCURACY_METERS));
    if (gpsDistanceMeters - fixAccuracy - treeAccuracy > GPS_TOLERANCE_METERS) {
      flags.push("gps_off_tree");
    }
  }

  return { flags, gpsDistanceMeters };
}

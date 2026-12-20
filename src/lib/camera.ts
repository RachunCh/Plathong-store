// Why a camera can't be used, as a short code the scanner turns into a Thai/Japanese message.
export type CameraProblem = "insecure" | "unsupported" | "denied" | "nocamera" | "busy" | "error";

// Before asking for the camera: it only works on HTTPS (or localhost) and in browsers that have the camera API.
export function cameraSupport(env: { isSecureContext?: boolean; getUserMedia?: unknown }): "ok" | "insecure" | "unsupported" {
  if (!env.isSecureContext) return "insecure";
  return typeof env.getUserMedia === "function" ? "ok" : "unsupported";
}

// After the browser refused or failed (the error's name is what browsers agree on).
export function cameraProblem(error: unknown): CameraProblem {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") return "nocamera";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "busy";
  return "error";
}

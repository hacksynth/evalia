/**
 * Clients opt into background processing with `Prefer: respond-async` (RFC 7240) or `?async=1`.
 * Without it a request runs inline as before, so already-shipped clients keep working.
 */
export function wantsAsync(request: Request): boolean {
  const prefer = request.headers.get("prefer")?.toLowerCase() ?? "";
  if (prefer.split(/[,;]/).some((token) => token.trim() === "respond-async")) return true;
  const flag = new URL(request.url).searchParams.get("async");
  return flag === "1" || flag === "true";
}

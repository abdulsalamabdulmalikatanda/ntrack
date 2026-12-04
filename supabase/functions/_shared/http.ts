const configuredOrigins = (Deno.env.get("CORS_ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// The preview app needs an explicit browser origin until project-level CORS
// configuration is supplied. Keep this allowlist narrow; never use "*".
const allowedOrigins = configuredOrigins.length > 0
  ? configuredOrigins
  : [
    "https://ntrack-coyevwvr2-matech2.vercel.app",
    "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app",
  ];

export function isOriginAllowed(origin: string | null): boolean {
  // Native/server-to-server clients may omit Origin. Authentication remains required.
  if (!origin) return true;
  return allowedOrigins.includes(origin);
}

export function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "86400",
  };
  if (origin && isOriginAllowed(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

export function jsonResponse(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function handlePreflight(req: Request): Response | null {
  if (req.method !== "OPTIONS") return null;
  const origin = req.headers.get("Origin");
  if (!isOriginAllowed(origin)) {
    return jsonResponse({ success: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Origin is not allowed." } }, 403, null);
  }
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export function rejectDisallowedOrigin(req: Request): Response | null {
  const origin = req.headers.get("Origin");
  if (!isOriginAllowed(origin)) {
    return jsonResponse({ success: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Origin is not allowed." } }, 403, null);
  }
  return null;
}

export function errorResponse(code: string, message: string, status: number, origin: string | null): Response {
  return jsonResponse({ success: false, error: { code, message } }, status, origin);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

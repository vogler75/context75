import express from 'express';

export interface ClientMetadata {
  clientIp?: string | null;
  forwardedFor?: string | null;
  userAgent?: string | null;
  acceptLanguage?: string | null;
  origin?: string | null;
  referer?: string | null;
  host?: string | null;
  timezone?: string | null;
  country?: string | null;
  region?: string | null;
  city?: string | null;
  secChUa?: string | null;
  secChUaPlatform?: string | null;
  secChUaMobile?: string | null;
  mcpProtocolVersion?: string | null;
  clientName?: string | null;
  clientVersion?: string | null;
  clientCapabilities?: Record<string, unknown> | null;
}

const getHeaderString = (req: express.Request, name: string): string | null => {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) {
    const joined = val.map((v) => v.trim()).filter(Boolean).join(', ');
    return joined || null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed || null;
  }
  return null;
};

const normalizeIp = (raw: string | null): string | null => {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
};

export const getClientIp = (req: express.Request): string | null => {
  const cfIp = getHeaderString(req, 'cf-connecting-ip');
  if (cfIp) return normalizeIp(cfIp);

  const trueClientIp = getHeaderString(req, 'true-client-ip');
  if (trueClientIp) return normalizeIp(trueClientIp);

  const realIp = getHeaderString(req, 'x-real-ip');
  if (realIp) return normalizeIp(realIp);

  const forwarded = getHeaderString(req, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0];
    if (first) return normalizeIp(first);
  }

  return normalizeIp(req.ip || req.socket?.remoteAddress || null);
};

export const extractHttpClientMetadata = (req: express.Request): ClientMetadata => {
  const clientIp = getClientIp(req);
  const forwardedFor = getHeaderString(req, 'x-forwarded-for');
  const userAgent = getHeaderString(req, 'user-agent');
  const acceptLanguage = getHeaderString(req, 'accept-language');
  const origin = getHeaderString(req, 'origin');
  const referer = getHeaderString(req, 'referer');
  const host = getHeaderString(req, 'host');
  const secChUa = getHeaderString(req, 'sec-ch-ua');
  const secChUaPlatform = getHeaderString(req, 'sec-ch-ua-platform');
  const secChUaMobile = getHeaderString(req, 'sec-ch-ua-mobile');
  const mcpProtocolVersion = getHeaderString(req, 'mcp-protocol-version');

  const timezone =
    getHeaderString(req, 'x-timezone') ||
    getHeaderString(req, 'x-client-timezone') ||
    getHeaderString(req, 'cf-timezone') ||
    getHeaderString(req, 'x-vercel-ip-timezone') ||
    getHeaderString(req, 'x-appengine-timezone') ||
    null;

  const country =
    getHeaderString(req, 'cf-ipcountry') ||
    getHeaderString(req, 'x-vercel-ip-country') ||
    getHeaderString(req, 'cloudfront-viewer-country') ||
    getHeaderString(req, 'x-country-code') ||
    getHeaderString(req, 'x-geo-country') ||
    null;

  const region =
    getHeaderString(req, 'cf-region') ||
    getHeaderString(req, 'x-vercel-ip-country-region') ||
    getHeaderString(req, 'cloudfront-viewer-country-region-name') ||
    null;

  const city =
    getHeaderString(req, 'cf-ipcity') ||
    getHeaderString(req, 'x-vercel-ip-city') ||
    getHeaderString(req, 'cloudfront-viewer-city') ||
    null;

  const meta: ClientMetadata = {
    clientIp,
    userAgent,
    acceptLanguage,
    origin,
    referer,
    host,
    timezone,
    country,
    region,
    city,
    secChUa,
    secChUaPlatform,
    secChUaMobile,
    mcpProtocolVersion,
  };

  if (forwardedFor && forwardedFor !== clientIp) {
    meta.forwardedFor = forwardedFor;
  }

  return meta;
};

/**
 * Strip null/undefined keys so stored JSONB stays compact and readable.
 */
export const compactClientMetadata = (meta?: ClientMetadata | null): Record<string, unknown> | null => {
  if (!meta) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value !== null && value !== undefined && value !== '') {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
};

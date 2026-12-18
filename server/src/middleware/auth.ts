import express from 'express';
import { getSessionByToken, getUserByMcpToken, SESSION_COOKIE_NAME, UserRecord } from '../db/users';

export interface AuthenticatedRequest extends express.Request {
  user?: UserRecord;
  sessionToken?: string;
  authViaApiToken?: boolean;
  isMcpSuperuser?: boolean;
}

export const parseCookies = (cookieHeader?: string): Record<string, string> => {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
};

export const extractSessionToken = (req: express.Request): string | null => {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }

  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  return null;
};

export const extractApiToken = (req: express.Request): string | null => {
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const headerToken = req.headers['x-api-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }

  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }

  if (typeof req.query.apiKey === 'string' && req.query.apiKey.trim()) {
    return req.query.apiKey.trim();
  }

  return null;
};

export const setSessionCookie = (req: express.Request, res: express.Response, token: string, expiresAt: Date): void => {
  const isSecure =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.COOKIE_SECURE === 'true';

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
};

export const clearSessionCookie = (req: express.Request, res: express.Response): void => {
  const isSecure =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.COOKIE_SECURE === 'true';

  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
};

/**
 * Resolve optional user session on a request without rejecting unauthenticated callers.
 */
export const resolveSession = async (req: AuthenticatedRequest): Promise<UserRecord | null> => {
  const token = extractSessionToken(req);
  if (!token) return null;

  const session = await getSessionByToken(token);
  if (!session) return null;

  req.user = session.user;
  req.sessionToken = token;
  return session.user;
};

/**
 * Protects admin API endpoints (document/collection management, search playground, stats, logs).
 * - Always allows `/health` and `/auth/*`
 * - Leaves `/mcp` free unless `MCP_TOKEN` is explicitly configured
 * - Requires an authenticated admin user session (or matching `API_TOKEN` if configured for scripts)
 */
export const apiAuthMiddleware = async (
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) => {
  // Public health check
  if (req.path === '/health' || req.path === '/health/') {
    return next();
  }

  // Public read-only landing page catalog
  if (req.path === '/public' || req.path.startsWith('/public/')) {
    return next();
  }

  // Auth routes manage their own authentication rules
  if (req.path === '/auth' || req.path.startsWith('/auth/')) {
    return next();
  }

  // MCP endpoint:
  // - Supports personal user MCP access tokens (unlocks private collections)
  // - Supports optional global MCP_TOKEN (unlocks private collections; if set, required when no user token is provided)
  // - When MCP_TOKEN is blank and no token is sent, allows free access to public collections only
  const isMcpPath = req.path === '/mcp' || req.path === '/mcp/';
  if (isMcpPath) {
    const mcpToken = process.env.MCP_TOKEN?.trim();
    const provided = extractApiToken(req);

    if (provided) {
      if (mcpToken && provided === mcpToken) {
        req.isMcpSuperuser = true;
        return next();
      }
      try {
        const tokenUser = await getUserByMcpToken(provided);
        if (tokenUser) {
          req.user = tokenUser;
          return next();
        }
      } catch (err) {
        console.error('[AUTH] Failed to verify MCP access token:', err);
        return res.status(500).json({
          error: 'Internal Server Error',
          message: 'Failed to verify MCP access token.',
        });
      }
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Invalid or revoked MCP access token.',
      });
    }

    if (mcpToken) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Missing MCP Token.',
      });
    }

    return next();
  }

  // Optional static API_TOKEN for programmatic admin integrations (if configured in .env)
  const configuredApiToken = process.env.API_TOKEN?.trim();
  if (configuredApiToken) {
    const provided = extractApiToken(req);
    if (provided && provided === configuredApiToken) {
      req.authViaApiToken = true;
      return next();
    }
  }

  // Require logged-in user session
  try {
    const user = await resolveSession(req);
    if (!user) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Authentication required.',
      });
    }

    // Registered users are allowed to manage their own collections & documents
    // (strict per-collection ownership is enforced in collections & documents routes).
    const isUserManageablePath =
      req.path === '/collections' ||
      req.path.startsWith('/collections/') ||
      req.path.startsWith('/documents/');

    if (user.role !== 'admin' && !isUserManageablePath) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Administrator privileges required.',
      });
    }
    return next();
  } catch (err) {
    console.error('[AUTH] Session verification error:', err);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to verify authentication session.',
    });
  }
};

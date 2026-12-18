import { Router, Response } from 'express';
import {
  assignOrphanCollectionsToAdmin,
  authenticateUser,
  changeUserPassword,
  countAdminUsers,
  createSession,
  createUser,
  deleteSessionByToken,
  regenerateUserMcpToken,
  UserRecord,
} from '../db/users';
import {
  AuthenticatedRequest,
  clearSessionCookie,
  extractSessionToken,
  resolveSession,
  setSessionCookie,
} from '../middleware/auth';
import { getClientIp } from '../utils/clientInfo';

const router = Router();

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

const formatUserResponse = (user: UserRecord) => ({
  id: user.id,
  username: user.username,
  email: user.email,
  role: user.role,
  mcpToken: user.mcpToken,
  mcpTokenCreatedAt: user.mcpTokenCreatedAt,
  lastLoginAt: user.lastLoginAt,
});

/**
 * GET /api/auth/me
 * Returns current authentication status and whether initial admin setup is needed.
 */
router.get('/me', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminCount = await countAdminUsers();
    const needsSetup = adminCount === 0;
    const user = await resolveSession(req);

    res.json({
      authenticated: Boolean(user),
      needsSetup,
      user: user ? formatUserResponse(user) : null,
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to check authentication status', details: error.message });
  }
});

/**
 * POST /api/auth/setup
 * Create the initial administrator account. Only permitted when no admin exists yet.
 */
router.post('/setup', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminCount = await countAdminUsers();
    if (adminCount > 0) {
      return res.status(403).json({
        error: 'Admin account already exists. Please log in instead.',
      });
    }

    const { username, email, password } = req.body || {};
    const trimmedUsername = typeof username === 'string' ? username.trim() : '';
    const trimmedEmail = typeof email === 'string' && email.trim() ? email.trim() : null;
    const rawPassword = typeof password === 'string' ? password : '';

    if (!USERNAME_REGEX.test(trimmedUsername)) {
      return res.status(400).json({
        error: 'Username must be 3–50 characters and contain only letters, numbers, dots, underscores, or hyphens.',
      });
    }

    if (rawPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
      });
    }

    const admin = await createUser({
      username: trimmedUsername,
      email: trimmedEmail,
      password: rawPassword,
      role: 'admin',
    });

    // Assign any pre-existing collections to this initial administrator
    await assignOrphanCollectionsToAdmin(admin.id);

    const session = await createSession(admin.id, {
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      clientIp: getClientIp(req),
    });

    setSessionCookie(req, res, session.token, session.expiresAt);

    res.status(201).json({
      authenticated: true,
      needsSetup: false,
      user: formatUserResponse(admin),
    });
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'Username or email is already in use.' });
    }
    res.status(500).json({ error: 'Failed to create initial admin account', details: error.message });
  }
});

/**
 * POST /api/auth/register
 * Free self-registration for normal users (unlocks private collections & personal MCP access token).
 */
router.post('/register', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { username, email, password } = req.body || {};
    const trimmedUsername = typeof username === 'string' ? username.trim() : '';
    const trimmedEmail = typeof email === 'string' && email.trim() ? email.trim() : null;
    const rawPassword = typeof password === 'string' ? password : '';

    if (!USERNAME_REGEX.test(trimmedUsername)) {
      return res.status(400).json({
        error: 'Username must be 3–50 characters and contain only letters, numbers, dots, underscores, or hyphens.',
      });
    }

    if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    if (rawPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
      });
    }

    const user = await createUser({
      username: trimmedUsername,
      email: trimmedEmail,
      password: rawPassword,
      role: 'user',
    });

    const session = await createSession(user.id, {
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      clientIp: getClientIp(req),
    });

    setSessionCookie(req, res, session.token, session.expiresAt);

    res.status(201).json({
      authenticated: true,
      user: formatUserResponse(user),
    });
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'Username or email is already registered.' });
    }
    res.status(500).json({ error: 'Registration failed', details: error.message });
  }
});

/**
 * POST /api/auth/login
 * Authenticate with username (or email) and password.
 */
router.post('/login', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { username, password, adminOnly } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const user = await authenticateUser(username, password);
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    if (adminOnly && user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator privileges are required to access the admin panel.' });
    }

    const session = await createSession(user.id, {
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      clientIp: getClientIp(req),
    });

    setSessionCookie(req, res, session.token, session.expiresAt);

    res.json({
      authenticated: true,
      user: formatUserResponse(user),
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Login failed', details: error.message });
  }
});

/**
 * POST /api/auth/regenerate-token
 * Regenerate the authenticated user's personal MCP access token (immediately invalidates the previous token).
 */
router.post('/regenerate-token', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await resolveSession(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const updated = await regenerateUserMcpToken(user.id);
    if (!updated) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    res.json({
      success: true,
      mcpToken: updated.mcpToken,
      mcpTokenCreatedAt: updated.mcpTokenCreatedAt,
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to regenerate MCP access token', details: error.message });
  }
});

/**
 * POST /api/auth/logout
 * Revoke the active session and clear the session cookie.
 */
router.post('/logout', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const token = extractSessionToken(req);
    if (token) {
      await deleteSessionByToken(token);
    }
    clearSessionCookie(req, res);
    res.json({ success: true });
  } catch (error: any) {
    clearSessionCookie(req, res);
    res.status(500).json({ error: 'Logout failed', details: error.message });
  }
});

/**
 * POST /api/auth/change-password
 * Allow an authenticated user to change their password.
 */
router.post('/change-password', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await resolveSession(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
      });
    }

    const result = await changeUserPassword(user.id, currentPassword, newPassword, req.sessionToken);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Failed to change password.' });
    }

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to change password', details: error.message });
  }
});

export default router;

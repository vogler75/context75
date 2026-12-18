import crypto from 'crypto';
import * as db from './index';

export type UserRole = 'admin' | 'user';

export interface UserRecord {
  id: string;
  username: string;
  email: string | null;
  role: UserRole;
  isActive: boolean;
  mcpToken: string | null;
  mcpTokenCreatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface SessionInfo {
  sessionId: string;
  user: UserRecord;
  expiresAt: string;
}

export const SESSION_COOKIE_NAME = 'context75_session';
const DEFAULT_SESSION_TTL_HOURS = 24 * 7; // 7 days
const SCRYPT_KEYLEN = 64;

let initialized = false;
let cleanupInterval: NodeJS.Timeout | null = null;

export const getSessionTtlMs = (): number => {
  const hours = parseInt(process.env.SESSION_TTL_HOURS || String(DEFAULT_SESSION_TTL_HOURS), 10);
  const validHours = Number.isNaN(hours) || hours < 1 ? DEFAULT_SESSION_TTL_HOURS : hours;
  return validHours * 60 * 60 * 1000;
};

export const normalizeUsername = (username: string): string => username.trim().toLowerCase();

export const hashPassword = async (password: string): Promise<string> => {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
};

export const verifyPassword = async (password: string, storedHash: string): Promise<boolean> => {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expectedBuf.length, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (derived.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expectedBuf);
};

export const hashSessionToken = (token: string): string => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

export const generateMcpAccessToken = (): string => {
  return `c75_${crypto.randomBytes(24).toString('hex')}`;
};

const mapUserRow = (row: any): UserRecord => ({
  id: row.id,
  username: row.username,
  email: row.email ?? null,
  role: row.role === 'admin' ? 'admin' : 'user',
  isActive: Boolean(row.is_active),
  mcpToken: row.mcp_token ?? null,
  mcpTokenCreatedAt: row.mcp_token_created_at ?? null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  lastLoginAt: row.last_login_at ?? null,
});

export const initUserDb = async (): Promise<void> => {
  if (initialized) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      username VARCHAR(100) UNIQUE NOT NULL,
      email VARCHAR(255) UNIQUE,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'user',
      is_active BOOLEAN NOT NULL DEFAULT true,
      mcp_token VARCHAR(128) UNIQUE,
      mcp_token_created_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      last_login_at TIMESTAMP WITH TIME ZONE
    );
  `);

  // Migration fallback for existing users table
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS mcp_token VARCHAR(128) UNIQUE;`);
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS mcp_token_created_at TIMESTAMP WITH TIME ZONE;`);

  // Ensure existing users without an MCP token get one automatically
  const usersWithoutToken = await db.query(`SELECT id FROM users WHERE mcp_token IS NULL`);
  for (const row of usersWithoutToken.rows) {
    await db.query(
      `UPDATE users SET mcp_token = $1, mcp_token_created_at = CURRENT_TIMESTAMP WHERE id = $2 AND mcp_token IS NULL`,
      [generateMcpAccessToken(), row.id]
    );
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      token_hash VARCHAR(64) UNIQUE NOT NULL,
      user_agent TEXT,
      client_ip VARCHAR(64),
      expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions(expires_at);
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
  `);

  // Optional bootstrap admin user from environment variables (only if no admin exists yet)
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
  if (envAdminPassword) {
    const adminCount = await countAdminUsers();
    if (adminCount === 0) {
      const envAdminUsername = normalizeUsername(process.env.ADMIN_USERNAME || 'admin');
      const envAdminEmail = process.env.ADMIN_EMAIL?.trim() || null;
      await createUser({
        username: envAdminUsername,
        email: envAdminEmail,
        password: envAdminPassword,
        role: 'admin',
      });
      console.log(`[AUTH] Bootstrapped initial admin user '${envAdminUsername}' from environment variables.`);
    }
  }

  await cleanupExpiredSessions();
  await assignOrphanCollectionsToAdmin();

  if (!cleanupInterval) {
    cleanupInterval = setInterval(async () => {
      try {
        await cleanupExpiredSessions();
      } catch (err) {
        console.error('[AUTH] Failed to clean up expired sessions:', err);
      }
    }, 60 * 60 * 1000);
    cleanupInterval.unref();
  }

  initialized = true;
};

export const countAdminUsers = async (): Promise<number> => {
  const res = await db.query(`SELECT COUNT(*)::int as count FROM users WHERE role = 'admin' AND is_active = true`);
  return Number(res.rows[0]?.count || 0);
};

export const createUser = async (input: {
  username: string;
  email?: string | null;
  password: string;
  role?: UserRole;
}): Promise<UserRecord> => {
  const username = normalizeUsername(input.username);
  const email = input.email ? input.email.trim().toLowerCase() : null;
  const role: UserRole = input.role === 'admin' ? 'admin' : 'user';
  const passwordHash = await hashPassword(input.password);
  const mcpToken = generateMcpAccessToken();

  const res = await db.query(
    `
    INSERT INTO users (username, email, password_hash, role, mcp_token, mcp_token_created_at)
    VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
    RETURNING id, username, email, role, is_active, mcp_token, mcp_token_created_at, created_at, updated_at, last_login_at
    `,
    [username, email, passwordHash, role, mcpToken]
  );

  return mapUserRow(res.rows[0]);
};

export const authenticateUser = async (
  identifier: string,
  password: string
): Promise<UserRecord | null> => {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized || !password) return null;

  const res = await db.query(
    `
    SELECT id, username, email, password_hash, role, is_active, mcp_token, mcp_token_created_at, created_at, updated_at, last_login_at
    FROM users
    WHERE LOWER(username) = $1 OR LOWER(email) = $1
    LIMIT 1
    `,
    [normalized]
  );

  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  if (!row.is_active) return null;

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) return null;

  await db.query(
    `UPDATE users SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [row.id]
  );

  return mapUserRow({ ...row, last_login_at: new Date().toISOString() });
};

export const createSession = async (
  userId: string,
  meta: { userAgent?: string | null; clientIp?: string | null } = {}
): Promise<{ token: string; expiresAt: Date }> => {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + getSessionTtlMs());

  await db.query(
    `
    INSERT INTO user_sessions (user_id, token_hash, user_agent, client_ip, expires_at)
    VALUES ($1, $2, $3, $4, $5)
    `,
    [userId, tokenHash, meta.userAgent ?? null, meta.clientIp ?? null, expiresAt.toISOString()]
  );

  return { token, expiresAt };
};

export const getSessionByToken = async (token: string): Promise<SessionInfo | null> => {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);

  const res = await db.query(
    `
    SELECT
      s.id as session_id,
      s.expires_at,
      u.id,
      u.username,
      u.email,
      u.role,
      u.is_active,
      u.mcp_token,
      u.mcp_token_created_at,
      u.created_at,
      u.updated_at,
      u.last_login_at
    FROM user_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1
      AND s.expires_at > CURRENT_TIMESTAMP
      AND u.is_active = true
    LIMIT 1
    `,
    [tokenHash]
  );

  if (res.rows.length === 0) return null;
  const row = res.rows[0];

  // Update last_seen_at asynchronously (non-blocking)
  db.query(`UPDATE user_sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = $1`, [row.session_id]).catch(() => {});

  return {
    sessionId: row.session_id,
    expiresAt: row.expires_at,
    user: mapUserRow(row),
  };
};

export const deleteSessionByToken = async (token: string): Promise<void> => {
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  await db.query(`DELETE FROM user_sessions WHERE token_hash = $1`, [tokenHash]);
};

export const changeUserPassword = async (
  userId: string,
  currentPassword: string,
  newPassword: string,
  keepSessionToken?: string
): Promise<{ ok: boolean; error?: string }> => {
  const res = await db.query(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
  if (res.rows.length === 0) {
    return { ok: false, error: 'User not found.' };
  }

  const valid = await verifyPassword(currentPassword, res.rows[0].password_hash);
  if (!valid) {
    return { ok: false, error: 'Current password is incorrect.' };
  }

  const newHash = await hashPassword(newPassword);
  await db.query(
    `UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
    [newHash, userId]
  );

  // Invalidate other sessions for security
  if (keepSessionToken) {
    const keepHash = hashSessionToken(keepSessionToken);
    await db.query(`DELETE FROM user_sessions WHERE user_id = $1 AND token_hash != $2`, [userId, keepHash]);
  } else {
    await db.query(`DELETE FROM user_sessions WHERE user_id = $1`, [userId]);
  }

  return { ok: true };
};

export const cleanupExpiredSessions = async (): Promise<number> => {
  const res = await db.query(`DELETE FROM user_sessions WHERE expires_at <= CURRENT_TIMESTAMP`);
  return res.rowCount || 0;
};

export const regenerateUserMcpToken = async (
  userId: string
): Promise<{ mcpToken: string; mcpTokenCreatedAt: string } | null> => {
  const newToken = generateMcpAccessToken();
  const res = await db.query(
    `
    UPDATE users
    SET mcp_token = $1, mcp_token_created_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE id = $2 AND is_active = true
    RETURNING mcp_token, mcp_token_created_at
    `,
    [newToken, userId]
  );
  if (res.rows.length === 0) return null;
  return {
    mcpToken: res.rows[0].mcp_token,
    mcpTokenCreatedAt: res.rows[0].mcp_token_created_at,
  };
};

export const getUserByMcpToken = async (token: string): Promise<UserRecord | null> => {
  if (!token || !token.trim()) return null;
  const res = await db.query(
    `
    SELECT id, username, email, role, is_active, mcp_token, mcp_token_created_at, created_at, updated_at, last_login_at
    FROM users
    WHERE mcp_token = $1 AND is_active = true
    LIMIT 1
    `,
    [token.trim()]
  );
  if (res.rows.length === 0) return null;
  return mapUserRow(res.rows[0]);
};

export const getPrimaryAdminId = async (): Promise<string | null> => {
  const res = await db.query(
    `SELECT id FROM users WHERE role = 'admin' AND is_active = true ORDER BY created_at ASC LIMIT 1`
  );
  return res.rows[0]?.id ?? null;
};

/**
 * Assign any existing collections without an owner_id to the primary administrator.
 */
export const assignOrphanCollectionsToAdmin = async (adminId?: string): Promise<number> => {
  const targetAdminId = adminId || (await getPrimaryAdminId());
  if (!targetAdminId) return 0;

  const res = await db.query(
    `UPDATE collections SET owner_id = $1 WHERE owner_id IS NULL`,
    [targetAdminId]
  );
  return res.rowCount || 0;
};

export interface AdminUserSummary {
  id: string;
  username: string;
  email: string | null;
  role: UserRole;
  isActive: boolean;
  hasMcpToken: boolean;
  mcpTokenCreatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  collectionCount: number;
  privateCollectionCount: number;
  documentCount: number;
  collections: Array<{
    id: string;
    name: string;
    displayName: string;
    description: string;
    isPrivate: boolean;
    documentCount: number;
    chunkCount: number;
    totalStorageBytes: number;
    createdAt: string;
  }>;
}

export const listAllUsersWithCollections = async (): Promise<AdminUserSummary[]> => {
  const usersRes = await db.query(`
    SELECT
      u.id,
      u.username,
      u.email,
      u.role,
      u.is_active,
      u.mcp_token,
      u.mcp_token_created_at,
      u.created_at,
      u.updated_at,
      u.last_login_at
    FROM users u
    ORDER BY (CASE WHEN u.role = 'admin' THEN 0 ELSE 1 END), u.created_at DESC
  `);

  const colsRes = await db.query(`
    SELECT
      c.id,
      c.name,
      c.display_name,
      c.description,
      c.is_private,
      c.owner_id,
      c.created_at,
      COALESCE(d_stats.doc_count, 0)::int as "documentCount",
      COALESCE(d_stats.total_size, 0)::bigint as "totalStorageBytes",
      COALESCE(ch_stats.chunk_count, 0)::int as "chunkCount"
    FROM collections c
    LEFT JOIN (
      SELECT collection_id, COUNT(id) as doc_count, SUM(file_size_bytes) as total_size
      FROM documents
      GROUP BY collection_id
    ) d_stats ON d_stats.collection_id = c.id
    LEFT JOIN (
      SELECT d.collection_id, COUNT(ch.id) as chunk_count
      FROM document_chunks ch
      JOIN documents d ON d.id = ch.document_id
      GROUP BY d.collection_id
    ) ch_stats ON ch_stats.collection_id = c.id
    ORDER BY c.created_at DESC
  `);

  const colsByOwner = new Map<string, AdminUserSummary['collections']>();
  for (const row of colsRes.rows) {
    if (!row.owner_id) continue;
    const list = colsByOwner.get(row.owner_id) || [];
    list.push({
      id: row.id,
      name: row.name,
      displayName: row.display_name,
      description: row.description || '',
      isPrivate: Boolean(row.is_private),
      documentCount: Number(row.documentCount || 0),
      chunkCount: Number(row.chunkCount || 0),
      totalStorageBytes: Number(row.totalStorageBytes || 0),
      createdAt: row.created_at,
    });
    colsByOwner.set(row.owner_id, list);
  }

  return usersRes.rows.map((u) => {
    const collections = colsByOwner.get(u.id) || [];
    const privateCollectionCount = collections.filter((c) => c.isPrivate).length;
    const documentCount = collections.reduce((sum, c) => sum + c.documentCount, 0);
    return {
      id: u.id,
      username: u.username,
      email: u.email ?? null,
      role: u.role === 'admin' ? 'admin' : 'user',
      isActive: Boolean(u.is_active),
      hasMcpToken: Boolean(u.mcp_token),
      mcpTokenCreatedAt: u.mcp_token_created_at ?? null,
      createdAt: u.created_at,
      updatedAt: u.updated_at,
      lastLoginAt: u.last_login_at ?? null,
      collectionCount: collections.length,
      privateCollectionCount,
      documentCount,
      collections,
    };
  });
};

export const getUserById = async (userId: string): Promise<UserRecord | null> => {
  const res = await db.query(
    `
    SELECT id, username, email, role, is_active, mcp_token, mcp_token_created_at, created_at, updated_at, last_login_at
    FROM users
    WHERE id = $1
    LIMIT 1
    `,
    [userId]
  );
  if (res.rows.length === 0) return null;
  return mapUserRow(res.rows[0]);
};

export const updateUserAdmin = async (
  userId: string,
  updates: { role?: UserRole; isActive?: boolean; email?: string | null }
): Promise<UserRecord | null> => {
  const existing = await getUserById(userId);
  if (!existing) return null;

  const nextRole: UserRole = updates.role !== undefined ? (updates.role === 'admin' ? 'admin' : 'user') : existing.role;
  const nextActive = updates.isActive !== undefined ? Boolean(updates.isActive) : existing.isActive;
  const nextEmail =
    updates.email !== undefined ? (updates.email ? updates.email.trim().toLowerCase() : null) : existing.email;

  const res = await db.query(
    `
    UPDATE users
    SET role = $1, is_active = $2, email = $3, updated_at = CURRENT_TIMESTAMP
    WHERE id = $4
    RETURNING id, username, email, role, is_active, mcp_token, mcp_token_created_at, created_at, updated_at, last_login_at
    `,
    [nextRole, nextActive, nextEmail, userId]
  );

  // If account was deactivated, immediately revoke all active sessions
  if (!nextActive) {
    await db.query(`DELETE FROM user_sessions WHERE user_id = $1`, [userId]);
  }

  return mapUserRow(res.rows[0]);
};

export const adminResetUserPassword = async (userId: string, newPassword: string): Promise<boolean> => {
  const newHash = await hashPassword(newPassword);
  const res = await db.query(
    `UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
    [newHash, userId]
  );
  if ((res.rowCount || 0) === 0) return false;
  await db.query(`DELETE FROM user_sessions WHERE user_id = $1`, [userId]);
  return true;
};

export const deleteUserAccount = async (
  userId: string,
  options: { deleteCollections?: boolean; reassignOwnerId?: string | null } = {}
): Promise<boolean> => {
  if (options.deleteCollections) {
    await db.query(`DELETE FROM collections WHERE owner_id = $1`, [userId]);
  } else {
    const fallbackAdminId = options.reassignOwnerId ?? (await getPrimaryAdminId());
    await db.query(`UPDATE collections SET owner_id = $1 WHERE owner_id = $2`, [fallbackAdminId, userId]);
  }

  const res = await db.query(`DELETE FROM users WHERE id = $1`, [userId]);
  return (res.rowCount || 0) > 0;
};

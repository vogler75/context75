import { Router, Response } from 'express';
import {
  adminResetUserPassword,
  countAdminUsers,
  deleteUserAccount,
  getUserById,
  listAllUsersWithCollections,
  regenerateUserMcpToken,
  updateUserAdmin,
} from '../db/users';
import { AuthenticatedRequest } from '../middleware/auth';

const router = Router();
const MIN_PASSWORD_LENGTH = 8;

/**
 * GET /api/users
 * List all registered users with their uploaded collections & counts (Admin only).
 */
router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const users = await listAllUsersWithCollections();
    res.json({
      users,
      summary: {
        totalUsers: users.length,
        activeUsers: users.filter((u) => u.isActive).length,
        adminUsers: users.filter((u) => u.role === 'admin').length,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to list users', details: error.message });
  }
});

/**
 * PATCH /api/users/:id
 * Update user role ('admin' | 'user') or active status (Admin only).
 */
router.patch('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { role, isActive, email } = req.body || {};

    const target = await getUserById(id);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const isSelf = Boolean(req.user?.id && req.user.id === target.id);
    const nextRole = role !== undefined ? (role === 'admin' ? 'admin' : 'user') : target.role;
    const nextActive = isActive !== undefined ? Boolean(isActive) : target.isActive;

    if (isSelf && (!nextActive || nextRole !== 'admin')) {
      return res.status(400).json({ error: 'You cannot disable or demote your own administrator account.' });
    }

    if (target.role === 'admin' && target.isActive && (!nextActive || nextRole !== 'admin')) {
      const adminCount = await countAdminUsers();
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot disable or demote the last active administrator.' });
      }
    }

    const updated = await updateUserAdmin(id, {
      role: role !== undefined ? nextRole : undefined,
      isActive: isActive !== undefined ? nextActive : undefined,
      email,
    });

    res.json({
      success: true,
      user: updated
        ? {
            id: updated.id,
            username: updated.username,
            email: updated.email,
            role: updated.role,
            isActive: updated.isActive,
          }
        : null,
    });
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'Email address is already in use by another user.' });
    }
    res.status(500).json({ error: 'Failed to update user', details: error.message });
  }
});

/**
 * POST /api/users/:id/reset-password
 * Admin-initiated password reset (revokes all active sessions for that user).
 */
router.post('/:id/reset-password', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body || {};

    if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
      });
    }

    const ok = await adminResetUserPassword(id, newPassword);
    if (!ok) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ success: true, message: 'Password reset successfully and existing sessions revoked.' });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to reset user password', details: error.message });
  }
});

/**
 * POST /api/users/:id/regenerate-token
 * Admin-initiated MCP access token rotation for a user.
 */
router.post('/:id/regenerate-token', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const updated = await regenerateUserMcpToken(id);
    if (!updated) {
      return res.status(404).json({ error: 'Active user not found.' });
    }
    res.json({
      success: true,
      message: 'User MCP access token regenerated (previous token revoked).',
      mcpTokenCreatedAt: updated.mcpTokenCreatedAt,
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to regenerate user token', details: error.message });
  }
});

/**
 * DELETE /api/users/:id
 * Delete a user account. Pass `?deleteCollections=true` to also delete their collections,
 * otherwise their collections are reassigned to the administrator.
 */
router.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const deleteCollections = req.query.deleteCollections === 'true' || req.query.deleteCollections === '1';

    const target = await getUserById(id);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (req.user?.id && req.user.id === target.id) {
      return res.status(400).json({ error: 'You cannot delete your own administrator account.' });
    }

    if (target.role === 'admin' && target.isActive) {
      const adminCount = await countAdminUsers();
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last active administrator.' });
      }
    }

    await deleteUserAccount(id, {
      deleteCollections,
      reassignOwnerId: req.user?.id ?? null,
    });

    res.json({
      success: true,
      message: deleteCollections
        ? `User '${target.username}' and all their collections were deleted.`
        : `User '${target.username}' was deleted (their collections were reassigned to the administrator).`,
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to delete user', details: error.message });
  }
});

export default router;

import { Router, Response } from 'express';
import * as db from '../db';
import { getPrimaryAdminId } from '../db/users';
import { AuthenticatedRequest } from '../middleware/auth';

const router = Router();

const isAdminRequest = (req: AuthenticatedRequest): boolean =>
  Boolean(req.authViaApiToken || req.user?.role === 'admin');

const mapCollection = (row: any) => ({
  id: row.id,
  name: row.name,
  displayName: row.display_name,
  description: row.description,
  isPrivate: Boolean(row.is_private),
  ownerId: row.owner_id ?? null,
  ownerUsername: row.ownerUsername ?? null,
  documentCount: parseInt(row.documentCount || '0'),
  chunkCount: parseInt(row.chunkCount || '0'),
  totalStorageBytes: parseInt(row.totalStorageBytes || '0'),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

/**
 * GET /api/collections
 * List documentation collections:
 * - Admins see all collections (unless `?mine=1` is passed).
 * - Standard users see only collections they own.
 */
router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const admin = isAdminRequest(req);
    const mineOnly = req.query.mine === '1' || req.query.mine === 'true';
    const filterByOwner = (!admin || mineOnly) && Boolean(req.user?.id);

    const whereClause = filterByOwner ? 'WHERE c.owner_id = $1' : '';
    const params = filterByOwner ? [req.user!.id] : [];

    const result = await db.query(`
      SELECT c.*,
             u.username as "ownerUsername",
             COALESCE(d_stats.doc_count, 0) as "documentCount",
             COALESCE(d_stats.total_size, 0) as "totalStorageBytes",
             COALESCE(ch_stats.chunk_count, 0) as "chunkCount"
      FROM collections c
      LEFT JOIN users u ON u.id = c.owner_id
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
      ${whereClause}
      ORDER BY c.created_at DESC
    `, params);
    
    res.json(result.rows.map(mapCollection));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to list collections", details: error.message });
  }
});

/**
 * GET /api/collections/:id
 * Retrieve details for a single collection by ID or name slug.
 */
router.get('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    
    const queryStr = isUuid
      ? `SELECT c.*,
                u.username as "ownerUsername",
                COALESCE(d_stats.doc_count, 0) as "documentCount",
                COALESCE(d_stats.total_size, 0) as "totalStorageBytes",
                COALESCE(ch_stats.chunk_count, 0) as "chunkCount"
         FROM collections c
         LEFT JOIN users u ON u.id = c.owner_id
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
         WHERE c.id = $1`
      : `SELECT c.*,
                u.username as "ownerUsername",
                COALESCE(d_stats.doc_count, 0) as "documentCount",
                COALESCE(d_stats.total_size, 0) as "totalStorageBytes",
                COALESCE(ch_stats.chunk_count, 0) as "chunkCount"
         FROM collections c
         LEFT JOIN users u ON u.id = c.owner_id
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
         WHERE c.name = $1`;

    const result = await db.query(queryStr, [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Collection not found" });
    }

    const row = result.rows[0];
    if (!isAdminRequest(req) && row.owner_id !== req.user?.id && row.is_private) {
      return res.status(403).json({ error: "Forbidden: you do not have access to this private collection." });
    }
    
    res.json(mapCollection(row));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to fetch collection details", details: error.message });
  }
});

/**
 * POST /api/collections
 * Create a new documentation collection owned by the authenticated user.
 */
router.post('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, displayName, description, isPrivate } = req.body;

    if (!name || !displayName) {
      return res.status(400).json({ error: "Missing required fields: 'name' and 'displayName' are required" });
    }

    const slugRegex = /^[a-z0-9-_]+$/;
    if (!slugRegex.test(name)) {
      return res.status(400).json({ error: "Invalid 'name' format. Must be lower-case URL-friendly slug (e.g. nextjs-docs)" });
    }

    // Check conflict
    const conflictCheck = await db.query('SELECT id FROM collections WHERE name = $1', [name]);
    if (conflictCheck.rows.length > 0) {
      return res.status(409).json({ error: `Collection with name '${name}' already exists` });
    }

    const ownerId = req.user?.id || (await getPrimaryAdminId());

    const result = await db.query(`
      INSERT INTO collections (name, display_name, description, is_private, owner_id)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [name, displayName, description || "", Boolean(isPrivate), ownerId]);

    res.status(201).json(mapCollection({
      ...result.rows[0],
      ownerUsername: req.user?.username ?? null,
      documentCount: 0,
      chunkCount: 0,
      totalStorageBytes: 0,
    }));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to create collection", details: error.message });
  }
});

/**
 * PUT /api/collections/:id
 * Update details of a documentation collection (admin or collection owner only).
 */
router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { name, displayName, description, isPrivate } = req.body;

    // Verify collection exists
    const checkExist = await db.query('SELECT name, display_name, description, is_private, owner_id FROM collections WHERE id = $1', [id]);
    if (checkExist.rows.length === 0) {
      return res.status(404).json({ error: "Collection not found" });
    }
    const current = checkExist.rows[0];

    if (!isAdminRequest(req) && current.owner_id !== req.user?.id) {
      return res.status(403).json({ error: "Forbidden: you can only edit your own collections." });
    }

    const targetName = name !== undefined ? name.trim() : current.name;
    const targetDisplayName = displayName !== undefined ? displayName.trim() : current.display_name;
    const targetDescription = description !== undefined ? description.trim() : current.description;
    const targetIsPrivate = isPrivate !== undefined ? Boolean(isPrivate) : Boolean(current.is_private);

    if (!targetDisplayName) {
      return res.status(400).json({ error: "Missing required field: 'displayName'" });
    }

    if (name) {
      const slugRegex = /^[a-z0-9-_]+$/;
      if (!slugRegex.test(targetName)) {
        return res.status(400).json({ error: "Invalid 'name' format. Must be lower-case URL-friendly slug (e.g. nextjs-docs)" });
      }

      // Check conflict
      const conflictCheck = await db.query('SELECT id FROM collections WHERE name = $1 AND id != $2', [targetName, id]);
      if (conflictCheck.rows.length > 0) {
        return res.status(409).json({ error: `Collection with name '${targetName}' already exists` });
      }
    }

    const result = await db.query(`
      UPDATE collections
      SET name = $1, display_name = $2, description = $3, is_private = $4, updated_at = CURRENT_TIMESTAMP
      WHERE id = $5
      RETURNING *
    `, [targetName, targetDisplayName, targetDescription || "", targetIsPrivate, id]);

    // Fetch counts to keep payload shape consistent
    const counts = await db.query(`
      SELECT 
        (SELECT COUNT(id) FROM documents WHERE collection_id = $1) as "documentCount",
        (SELECT COALESCE(SUM(file_size_bytes), 0) FROM documents WHERE collection_id = $1) as "totalStorageBytes",
        (SELECT COUNT(ch.id) FROM document_chunks ch JOIN documents d ON d.id = ch.document_id WHERE d.collection_id = $1) as "chunkCount"
    `, [id]);

    res.json(mapCollection({ 
      ...result.rows[0], 
      documentCount: counts.rows[0].documentCount,
      chunkCount: counts.rows[0].chunkCount,
      totalStorageBytes: counts.rows[0].totalStorageBytes
    }));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to update collection", details: error.message });
  }
});

/**
 * DELETE /api/collections/:id
 * Delete a collection and all associated document/vector data (admin or collection owner only).
 */
router.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const check = await db.query('SELECT owner_id, display_name FROM collections WHERE id = $1', [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ error: "Collection not found" });
    }
    if (!isAdminRequest(req) && check.rows[0].owner_id !== req.user?.id) {
      return res.status(403).json({ error: "Forbidden: you can only delete your own collections." });
    }

    await db.query('DELETE FROM collections WHERE id = $1', [id]);

    res.json({ 
      success: true, 
      message: `Collection '${check.rows[0].display_name}' and all its vector assets were successfully deleted.` 
    });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to delete collection", details: error.message });
  }
});

export default router;

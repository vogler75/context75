import { Router, Request, Response } from 'express';
import * as db from '../db';

const router = Router();

const mapCollection = (row: any) => ({
  id: row.id,
  name: row.name,
  displayName: row.display_name,
  description: row.description,
  documentCount: parseInt(row.documentCount || '0'),
  chunkCount: parseInt(row.chunkCount || '0'),
  totalStorageBytes: parseInt(row.totalStorageBytes || '0'),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

/**
 * GET /api/collections
 * List all documentation collections with count stats.
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const result = await db.query(`
      SELECT c.*, 
             COALESCE(d_stats.doc_count, 0) as "documentCount",
             COALESCE(d_stats.total_size, 0) as "totalStorageBytes",
             COALESCE(ch_stats.chunk_count, 0) as "chunkCount"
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
    
    res.json(result.rows.map(mapCollection));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to list collections", details: error.message });
  }
});

/**
 * GET /api/collections/:id
 * Retrieve details for a single collection by ID or name slug.
 */
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    
    const queryStr = isUuid
      ? `SELECT c.*, 
                COALESCE(d_stats.doc_count, 0) as "documentCount",
                COALESCE(d_stats.total_size, 0) as "totalStorageBytes",
                COALESCE(ch_stats.chunk_count, 0) as "chunkCount"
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
         WHERE c.id = $1`
      : `SELECT c.*, 
                COALESCE(d_stats.doc_count, 0) as "documentCount",
                COALESCE(d_stats.total_size, 0) as "totalStorageBytes",
                COALESCE(ch_stats.chunk_count, 0) as "chunkCount"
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
         WHERE c.name = $1`;

    const result = await db.query(queryStr, [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Collection not found" });
    }
    
    res.json(mapCollection(result.rows[0]));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to fetch collection details", details: error.message });
  }
});

/**
 * POST /api/collections
 * Create a new documentation collection.
 */
router.post('/', async (req: Request, res: Response) => {
  try {
    const { name, displayName, description } = req.body;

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

    const result = await db.query(`
      INSERT INTO collections (name, display_name, description)
      VALUES ($1, $2, $3)
      RETURNING *
    `, [name, displayName, description || ""]);

    res.status(201).json(mapCollection({ ...result.rows[0], documentCount: 0, chunkCount: 0, totalStorageBytes: 0 }));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to create collection", details: error.message });
  }
});

/**
 * PUT /api/collections/:id
 * Update details of a documentation collection.
 */
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, displayName, description } = req.body;

    // Verify collection exists
    const checkExist = await db.query('SELECT name, display_name, description FROM collections WHERE id = $1', [id]);
    if (checkExist.rows.length === 0) {
      return res.status(404).json({ error: "Collection not found" });
    }
    const current = checkExist.rows[0];

    const targetName = name !== undefined ? name.trim() : current.name;
    const targetDisplayName = displayName !== undefined ? displayName.trim() : current.display_name;
    const targetDescription = description !== undefined ? description.trim() : current.description;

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
      SET name = $1, display_name = $2, description = $3, updated_at = CURRENT_TIMESTAMP
      WHERE id = $4
      RETURNING *
    `, [targetName, targetDisplayName, targetDescription || "", id]);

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
 * Delete a collection and all associated document/vector data.
 */
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await db.query('DELETE FROM collections WHERE id = $1 RETURNING display_name', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Collection not found" });
    }

    res.json({ 
      success: true, 
      message: `Collection '${result.rows[0].display_name}' and all its vector assets were successfully deleted.` 
    });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to delete collection", details: error.message });
  }
});

export default router;

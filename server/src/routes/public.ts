import { Router, Response } from 'express';
import * as db from '../db';
import { AuthenticatedRequest, resolveSession } from '../middleware/auth';

const router = Router();

/**
 * GET /api/public/catalog
 * Read-only overview of available documentation collections, document titles,
 * and MCP connection metadata.
 * - Unauthenticated visitors only see public collections (no private counts or names leaked).
 * - Authenticated users see public collections plus their own private collections.
 */
router.get('/catalog', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await resolveSession(req);
    const userId = user?.id ?? null;

    const collectionsRes = await db.query(
      `
      SELECT
        c.id,
        c.name,
        c.display_name,
        c.description,
        c.is_private,
        c.owner_id,
        c.updated_at,
        u.username as "ownerUsername",
        COALESCE(d_stats.doc_count, 0)::int as "documentCount",
        COALESCE(ch_stats.chunk_count, 0)::int as "chunkCount"
      FROM collections c
      LEFT JOIN users u ON u.id = c.owner_id
      LEFT JOIN (
        SELECT collection_id, COUNT(id) as doc_count
        FROM documents
        GROUP BY collection_id
      ) d_stats ON d_stats.collection_id = c.id
      LEFT JOIN (
        SELECT d.collection_id, COUNT(ch.id) as chunk_count
        FROM document_chunks ch
        JOIN documents d ON d.id = ch.document_id
        GROUP BY d.collection_id
      ) ch_stats ON ch_stats.collection_id = c.id
      WHERE c.is_private = false
         OR ($1::uuid IS NOT NULL AND c.owner_id = $1::uuid)
      ORDER BY c.display_name ASC
      `,
      [userId]
    );

    const visibleIds = collectionsRes.rows.map((r) => r.id);
    const docsByCollection = new Map<string, Array<{ id: string; title: string; fileType: string; updatedAt: string }>>();

    if (visibleIds.length > 0) {
      const docsRes = await db.query(
        `
        SELECT id, collection_id, title, file_type, updated_at
        FROM documents
        WHERE collection_id = ANY($1::uuid[])
          AND (status IS NULL OR status != 'error')
        ORDER BY title ASC
        `,
        [visibleIds]
      );

      for (const row of docsRes.rows) {
        const list = docsByCollection.get(row.collection_id) || [];
        list.push({
          id: row.id,
          title: row.title,
          fileType: row.file_type,
          updatedAt: row.updated_at,
        });
        docsByCollection.set(row.collection_id, list);
      }
    }

    let totalDocs = 0;
    let totalChunks = 0;

    const collections = collectionsRes.rows.map((row) => {
      const documentCount = Number(row.documentCount || 0);
      const chunkCount = Number(row.chunkCount || 0);
      totalDocs += documentCount;
      totalChunks += chunkCount;

      return {
        id: row.id,
        name: row.name,
        displayName: row.display_name,
        description: row.description || '',
        isPrivate: Boolean(row.is_private),
        isOwner: Boolean(userId && row.owner_id === userId),
        ownerUsername: row.ownerUsername ?? null,
        documentCount,
        chunkCount,
        updatedAt: row.updated_at,
        documents: docsByCollection.get(row.id) || [],
      };
    });

    res.json({
      authenticated: Boolean(user),
      stats: {
        collectionsCount: collections.length,
        documentsCount: totalDocs,
        chunksCount: totalChunks,
      },
      mcp: {
        endpointPath: '/api/mcp',
        transport: 'Streamable HTTP',
        requiresToken: Boolean(process.env.MCP_TOKEN?.trim()),
        tools: [
          {
            name: 'list_collections',
            description: 'List all available documentation collections with slugs, descriptions, and document counts.',
          },
          {
            name: 'search_documentation',
            description: 'Run semantic vector search across a collection to retrieve the most relevant documentation chunks.',
          },
          {
            name: 'get_document_content',
            description: 'Fetch the full text of a specific document by its UUID.',
          },
        ],
      },
      collections,
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to load public documentation catalog', details: error.message });
  }
});

export default router;

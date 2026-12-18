import { Router, Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import * as db from '../db';
import { AuthenticatedRequest } from '../middleware/auth';
import { parseDocument } from '../services/parser';
import { chunkText } from '../services/chunker';
import { generateEmbedding } from '../services/embedder';

const router = Router();
const upload = multer({ dest: 'uploads/' });

const isAdminRequest = (req: AuthenticatedRequest): boolean =>
  Boolean(req.authViaApiToken || req.user?.role === 'admin');

const verifyCollectionOwnership = async (req: AuthenticatedRequest, collectionId: string): Promise<'ok' | 'not_found' | 'forbidden'> => {
  const res = await db.query('SELECT id, owner_id FROM collections WHERE id = $1', [collectionId]);
  if (res.rows.length === 0) return 'not_found';
  if (isAdminRequest(req) || res.rows[0].owner_id === req.user?.id) return 'ok';
  return 'forbidden';
};

const mapDocument = (row: any) => ({
  id: row.id,
  collectionId: row.collection_id,
  title: row.title,
  filePath: row.file_path,
  fileType: row.file_type,
  fileSizeBytes: parseInt(row.file_size_bytes || '0'),
  chunkCount: parseInt(row.chunkCount || '0'),
  checksum: row.checksum,
  status: row.status || 'pending',
  statusMessage: row.status_message || '',
  progressPercent: parseInt(row.progress_percent || '0'),
  totalChunks: parseInt(row.total_chunks || '0'),
  processedChunks: parseInt(row.processed_chunks || '0'),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

/**
 * GET /api/collections/:collectionId/documents
 * List all documents inside a specific collection.
 */
router.get('/collections/:collectionId/documents', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { collectionId } = req.params;
    const access = await verifyCollectionOwnership(req, collectionId);
    if (access === 'not_found') return res.status(404).json({ error: "Collection not found" });
    if (access === 'forbidden') return res.status(403).json({ error: "Forbidden: you can only manage your own collections." });

    const result = await db.query(`
      SELECT d.*, 
             COUNT(ch.id) as "chunkCount"
      FROM documents d
      LEFT JOIN document_chunks ch ON ch.document_id = d.id
      WHERE d.collection_id = $1
      GROUP BY d.id
      ORDER BY d.created_at DESC
    `, [collectionId]);

    res.json(result.rows.map(mapDocument));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to list documents", details: error.message });
  }
});

/**
 * GET /api/documents/:id
 * Retrieve details of a single document.
 */
router.get('/documents/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const result = await db.query(`
      SELECT d.*,
             c.owner_id as "collectionOwnerId",
             COUNT(ch.id) as "chunkCount"
      FROM documents d
      JOIN collections c ON c.id = d.collection_id
      LEFT JOIN document_chunks ch ON ch.document_id = d.id
      WHERE d.id = $1
      GROUP BY d.id, c.owner_id
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Document not found" });
    }

    if (!isAdminRequest(req) && result.rows[0].collectionOwnerId !== req.user?.id) {
      return res.status(403).json({ error: "Forbidden: you can only access documents in your own collections." });
    }

    res.json(mapDocument(result.rows[0]));
  } catch (error: any) {
    res.status(500).json({ error: "Failed to fetch document", details: error.message });
  }
});

/**
 * DELETE /api/documents/:id
 * Delete a document, its vector chunks, and remove file from local disk.
 */
router.delete('/documents/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    
    // Fetch file path and collection owner before deleting
    const docResult = await db.query(
      'SELECT d.title, d.file_path, c.owner_id FROM documents d JOIN collections c ON c.id = d.collection_id WHERE d.id = $1',
      [id]
    );
    if (docResult.rows.length === 0) {
      return res.status(404).json({ error: "Document not found" });
    }

    if (!isAdminRequest(req) && docResult.rows[0].owner_id !== req.user?.id) {
      return res.status(403).json({ error: "Forbidden: you can only delete documents in your own collections." });
    }

    const { title, file_path } = docResult.rows[0];

    // Delete database records (cascades automatically to document_chunks)
    await db.query('DELETE FROM documents WHERE id = $1', [id]);

    // Clean up local disk
    if (file_path && fs.existsSync(file_path)) {
      fs.unlinkSync(file_path);
    }

    res.json({
      success: true,
      message: `Document '${title}' and its associated vector chunks were successfully deleted.`
    });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to delete document", details: error.message });
  }
});

/**
 * Helper to process document parsing and vectorization in the background.
 */
const runBackgroundVectorization = async (docId: string, filePath: string, ext: string) => {
  try {
    // 1. Update status to parsing
    await db.query(`
      UPDATE documents 
      SET status = 'processing', status_message = 'Parsing and extracting text content...'
      WHERE id = $1
    `, [docId]);

    const parsedDoc = await parseDocument(filePath, ext);
    
    // Update raw content and use parsed title if available
    await db.query(`
      UPDATE documents 
      SET raw_content = $1, title = COALESCE(NULLIF($2, ''), title), status_message = 'Segmenting text into chunks...'
      WHERE id = $3
    `, [parsedDoc.rawContent, parsedDoc.title || '', docId]);

    // 2. Chunker
    const allChunks: { content: string; chunkIndex: number; metadata: any }[] = [];
    for (const page of parsedDoc.pages) {
      const pageChunks = chunkText(page.content, 800, 150, page.pageNumber, page.headerPath);
      allChunks.push(...pageChunks);
    }

    if (allChunks.length === 0) {
      throw new Error("No readable text content extracted from document.");
    }

    // Update total chunks count
    await db.query(`
      UPDATE documents 
      SET total_chunks = $1, status_message = 'Generating vector embeddings...'
      WHERE id = $2
    `, [allChunks.length, docId]);

    // 3. Process, embed, and insert chunks sequentially
    for (let i = 0; i < allChunks.length; i++) {
      const chunk = allChunks[i];
      const embedding = await generateEmbedding(chunk.content);
      const embeddingStr = `[${embedding.join(',')}]`;

      await db.query(`
        INSERT INTO document_chunks (document_id, chunk_index, content, embedding, metadata)
        VALUES ($1, $2, $3, $4, $5)
      `, [docId, chunk.chunkIndex, chunk.content, embeddingStr, JSON.stringify(chunk.metadata)]);

      const processed = i + 1;
      const progress = Math.round((processed / allChunks.length) * 100);

      await db.query(`
        UPDATE documents 
        SET processed_chunks = $1, progress_percent = $2, status_message = $3
        WHERE id = $4
      `, [processed, progress, `Vectorized chunk ${processed}/${allChunks.length} (${progress}%)`, docId]);
    }

    // 4. Set final completed status
    await db.query(`
      UPDATE documents 
      SET status = 'completed', status_message = 'Completed successfully.', progress_percent = 100
      WHERE id = $1
    `, [docId]);

  } catch (error: any) {
    console.error(`Background vectorization error for document ${docId}:`, error);

    // Update DB status to failed
    await db.query(`
      UPDATE documents 
      SET status = 'failed', status_message = $1, progress_percent = 0
      WHERE id = $2
    `, [error.message || 'Unknown processing error', docId]);

    // Cleanup local file on failure
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.error("Cleanup of failed file failed:", err);
      }
    }
  }
};

/**
 * POST /api/collections/:collectionId/upload
 * Upload a file (Markdown, PDF, or ZIP archive) and trigger background vectorization.
 */
router.post('/collections/:collectionId/upload', upload.single('file'), async (req: AuthenticatedRequest, res: Response) => {
  const { collectionId } = req.params;
  const file = req.file;
  const title = req.body.title;

  if (!file) {
    return res.status(400).json({ error: "No file uploaded. Please upload a file via multipart form-data under key 'file'" });
  }

  const fileExtension = file.originalname.split('.').pop()?.toLowerCase();
  if (fileExtension !== 'md' && fileExtension !== 'pdf' && fileExtension !== 'mdx' && fileExtension !== 'zip') {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    return res.status(400).json({ error: "Unsupported file type. Only Markdown (.md, .mdx), PDF (.pdf), and ZIP archives (.zip) are supported." });
  }

  // Check if collection exists and user owns it (or is admin)
  const access = await verifyCollectionOwnership(req, collectionId);
  if (access === 'not_found') {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    return res.status(404).json({ error: "Collection not found" });
  }
  if (access === 'forbidden') {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    return res.status(403).json({ error: "Forbidden: you can only upload documents to your own collections." });
  }

  // Handle ZIP Archives
  if (fileExtension === 'zip') {
    try {
      const zip = new AdmZip(file.path);
      const zipEntries = zip.getEntries();

      // Filter valid entries (.md, .mdx, .pdf) ignoring macOS metadata (__MACOSX) and hidden files (.*)
      const validEntries = zipEntries.filter(entry => {
        if (entry.isDirectory) return false;
        const entryName = entry.entryName;
        if (entryName.includes('__MACOSX') || entryName.split('/').some(part => part.startsWith('.'))) {
          return false;
        }
        const ext = entryName.split('.').pop()?.toLowerCase();
        return ext === 'md' || ext === 'mdx' || ext === 'pdf';
      });

      if (validEntries.length === 0) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        return res.status(400).json({ error: "No supported documents (.md, .mdx, .pdf) found inside the uploaded ZIP archive." });
      }

      const createdDocs: any[] = [];
      let skippedCount = 0;
      const tasksToProcess: { docId: string; filePath: string; ext: string }[] = [];

      for (const entry of validEntries) {
        const entryBuffer = entry.getData();
        const ext = entry.entryName.split('.').pop()?.toLowerCase() || 'md';
        const checksum = crypto.createHash('sha256').update(entryBuffer).digest('hex');

        // Duplicate check per file in this collection
        const duplicateResult = await db.query(
          'SELECT id FROM documents WHERE collection_id = $1 AND checksum = $2',
          [collectionId, checksum]
        );
        if (duplicateResult.rows.length > 0) {
          skippedCount++;
          continue;
        }

        // Save extracted file to disk inside uploads/
        const fileId = crypto.randomBytes(16).toString('hex');
        const destPath = path.join('uploads', `${fileId}.${ext}`);
        fs.writeFileSync(destPath, entryBuffer);

        const docTitle = entry.entryName.replace(/^\.\//, '');
        const fileSize = entryBuffer.length;

        // Save initial document record as pending
        const docInsertResult = await db.query(`
          INSERT INTO documents (collection_id, title, file_path, file_type, checksum, file_size_bytes, status, status_message, progress_percent)
          VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'Initializing vectorization task...', 0)
          RETURNING *
        `, [collectionId, docTitle, destPath, ext, checksum, fileSize]);

        const insertedDoc = docInsertResult.rows[0];
        createdDocs.push(mapDocument({ ...insertedDoc, chunkCount: 0 }));
        tasksToProcess.push({ docId: insertedDoc.id, filePath: destPath, ext });
      }

      // Cleanup uploaded temp zip file
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);

      if (createdDocs.length === 0 && skippedCount > 0) {
        return res.status(409).json({
          error: `All ${skippedCount} supported document(s) inside the ZIP archive already exist in this collection.`,
          skippedDuplicates: skippedCount
        });
      }

      // Trigger sequential background vectorization for all extracted files
      (async () => {
        for (const task of tasksToProcess) {
          try {
            await runBackgroundVectorization(task.docId, task.filePath, task.ext);
          } catch (err) {
            console.error(`Error in zip background vectorization for ${task.docId}:`, err);
          }
        }
      })().catch(err => {
        console.error("Unhandled error in zip batch vectorization worker:", err);
      });

      return res.status(202).json({
        message: `ZIP archive processed. Extracted ${createdDocs.length} document(s) for background vectorization.` + (skippedCount > 0 ? ` (${skippedCount} duplicate(s) skipped)` : ''),
        summary: {
          totalFound: validEntries.length,
          createdCount: createdDocs.length,
          skippedDuplicates: skippedCount
        },
        documents: createdDocs
      });

    } catch (error: any) {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      console.error("ZIP processing error:", error);
      return res.status(500).json({ error: "Failed to extract or process ZIP archive", details: error.message });
    }
  }

  // Calculate file checksum to detect duplicates for single file upload
  const fileBuffer = fs.readFileSync(file.path);
  const checksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  try {
    // Check if same file is already uploaded in this collection
    const duplicateResult = await db.query(
      'SELECT id, title FROM documents WHERE collection_id = $1 AND checksum = $2',
      [collectionId, checksum]
    );
    if (duplicateResult.rows.length > 0) {
      fs.unlinkSync(file.path);
      return res.status(409).json({
        error: "Duplicate file detected. This exact document has already been vectorized in this collection.",
        documentId: duplicateResult.rows[0].id,
        title: duplicateResult.rows[0].title
      });
    }

    const docTitle = title || file.originalname.replace(/\.[^/.]+$/, "");
    const fileSize = file.size || fileBuffer.length;

    // Save initial document record as pending
    const docInsertResult = await db.query(`
      INSERT INTO documents (collection_id, title, file_path, file_type, checksum, file_size_bytes, status, status_message, progress_percent)
      VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'Initializing vectorization task...', 0)
      RETURNING *
    `, [collectionId, docTitle, file.path, fileExtension, checksum, fileSize]);

    const insertedDoc = docInsertResult.rows[0];

    // Trigger background thread worker loop without awaiting it
    runBackgroundVectorization(insertedDoc.id, file.path, fileExtension).catch(err => {
      console.error(`Unhandled crash inside background vectorization loop for document ${insertedDoc.id}:`, err);
    });

    // Return the response immediately with 202 Accepted status code
    res.status(202).json({
      message: "File successfully uploaded. Vectorization is processing in the background.",
      document: mapDocument({ ...insertedDoc, chunkCount: 0 })
    });

  } catch (error: any) {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    console.error("Upload routing initialization error:", error);
    res.status(500).json({ error: "Failed to initialize document upload", details: error.message });
  }
});

/**
 * GET /api/documents/:id/chunks
 * List all chunk representations and metadata for a specific document (useful for GUI previewing).
 */
router.get('/documents/:id/chunks', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    
    const docResult = await db.query(
      'SELECT d.id, d.title, c.owner_id FROM documents d JOIN collections c ON c.id = d.collection_id WHERE d.id = $1',
      [id]
    );
    if (docResult.rows.length === 0) {
      return res.status(404).json({ error: "Document not found" });
    }
    if (!isAdminRequest(req) && docResult.rows[0].owner_id !== req.user?.id) {
      return res.status(403).json({ error: "Forbidden: you can only inspect chunks of your own documents." });
    }

    const chunksResult = await db.query(`
      SELECT id, chunk_index as "chunkIndex", content, embedding, metadata
      FROM document_chunks
      WHERE document_id = $1
      ORDER BY chunk_index ASC
    `, [id]);

    const formattedChunks = chunksResult.rows.map(row => {
      // Map vector array representation to a string summary
      let emb: number[] = [];
      if (typeof row.embedding === 'string') {
        emb = row.embedding.replace(/[\[\]]/g, '').split(',').map(Number);
      } else if (Array.isArray(row.embedding)) {
        emb = row.embedding;
      }
      const embSnippet = `[${emb.slice(0, 5).join(', ')}, ... ${emb.length} total dimensions]`;
      
      return {
        id: row.id,
        chunkIndex: row.chunkIndex,
        content: row.content,
        embeddingSnippet: embSnippet,
        metadata: row.metadata
      };
    });

    res.json({
      documentId: docResult.rows[0].id,
      documentTitle: docResult.rows[0].title,
      chunks: formattedChunks
    });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to retrieve chunks", details: error.message });
  }
});

export default router;

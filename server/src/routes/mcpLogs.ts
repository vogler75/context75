import { Router, Request, Response } from 'express';
import { getMcpLogs, getMcpLogStats } from '../db/mcpLogs';

const router = Router();

/**
 * GET /api/mcp-logs
 * Query paginated MCP access logs with optional filters.
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
    const offset = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;
    const tzOffset = req.query.tzOffset !== undefined ? parseInt(String(req.query.tzOffset), 10) : 0;

    const result = await getMcpLogs({
      limit: Number.isNaN(limit) ? 100 : limit,
      offset: Number.isNaN(offset) ? 0 : offset,
      method: req.query.method ? String(req.query.method) : undefined,
      tool: req.query.tool ? String(req.query.tool) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
      tzOffset: Number.isNaN(tzOffset) ? 0 : tzOffset,
    });

    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to retrieve MCP logs', details: error.message });
  }
});

/**
 * GET /api/mcp-logs/stats
 * Retrieve aggregated MCP call counts by day (last 7 days) or by hour (single day).
 */
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const mode = req.query.mode === 'hours' ? 'hours' : 'days';
    const days = req.query.days ? parseInt(String(req.query.days), 10) : undefined;
    const date = req.query.date ? String(req.query.date) : undefined;
    const tzOffset = req.query.tzOffset !== undefined ? parseInt(String(req.query.tzOffset), 10) : 0;

    const stats = await getMcpLogStats({
      mode,
      days: days && !Number.isNaN(days) ? days : undefined,
      date,
      tzOffset: Number.isNaN(tzOffset) ? 0 : tzOffset,
    });

    res.json(stats);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to retrieve MCP log statistics', details: error.message });
  }
});

export default router;

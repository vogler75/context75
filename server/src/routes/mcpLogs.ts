import { Router, Request, Response } from 'express';
import {
  getMcpLogs,
  getMcpLogsGeoPoints,
  getMcpLogsGroupedByClient,
  getMcpLogStats,
} from '../db/mcpLogs';

const router = Router();

const parseCommonFilterParams = (req: Request) => {
  const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
  const offset = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;
  const tzOffset = req.query.tzOffset !== undefined ? parseInt(String(req.query.tzOffset), 10) : 0;
  const hourRaw = req.query.hour !== undefined && req.query.hour !== '' ? parseInt(String(req.query.hour), 10) : undefined;
  const daysRaw = req.query.days !== undefined && req.query.days !== '' ? parseInt(String(req.query.days), 10) : undefined;

  return {
    limit: Number.isNaN(limit) ? 50 : limit,
    offset: Number.isNaN(offset) ? 0 : offset,
    method: req.query.method ? String(req.query.method) : undefined,
    tool: req.query.tool ? String(req.query.tool) : undefined,
    status: req.query.status ? String(req.query.status) : undefined,
    search: req.query.search ? String(req.query.search) : undefined,
    date: req.query.date ? String(req.query.date) : undefined,
    hour: hourRaw !== undefined && !Number.isNaN(hourRaw) ? hourRaw : undefined,
    days: daysRaw !== undefined && !Number.isNaN(daysRaw) ? daysRaw : undefined,
    tzOffset: Number.isNaN(tzOffset) ? 0 : tzOffset,
  };
};

/**
 * GET /api/mcp-logs
 * Query paginated MCP access logs with optional filters (including date & hour).
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const result = await getMcpLogs(parseCommonFilterParams(req));
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to retrieve MCP logs', details: error.message });
  }
});

/**
 * GET /api/mcp-logs/clients
 * Query paginated MCP calls grouped by client for the selected time range & filters.
 */
router.get('/clients', async (req: Request, res: Response) => {
  try {
    const result = await getMcpLogsGroupedByClient(parseCommonFilterParams(req));
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to retrieve grouped MCP clients', details: error.message });
  }
});

/**
 * GET /api/mcp-logs/geo
 * Retrieve aggregated geographic bubble points for the MCP access map.
 */
router.get('/geo', async (req: Request, res: Response) => {
  try {
    const result = await getMcpLogsGeoPoints(parseCommonFilterParams(req));
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to retrieve MCP geographic stats', details: error.message });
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

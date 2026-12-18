import * as db from './index';
import { ClientMetadata, compactClientMetadata } from '../utils/clientInfo';

export interface McpLogInput {
  timestamp?: number;
  method: string;
  toolName?: string | null;
  params?: unknown;
  transport?: 'http' | 'stdio' | string;
  sessionId?: string | null;
  clientIp?: string | null;
  clientName?: string | null;
  clientVersion?: string | null;
  userAgent?: string | null;
  clientTimezone?: string | null;
  clientMeta?: ClientMetadata | Record<string, unknown> | null;
  status: 'ok' | 'error';
  errorMessage?: string | null;
  durationMs: number;
}

export interface McpLogEntry {
  id: number;
  timestamp: number;
  method: string;
  toolName: string | null;
  params: string | null;
  transport: string;
  sessionId: string | null;
  clientIp: string | null;
  clientName: string | null;
  clientVersion: string | null;
  userAgent: string | null;
  clientTimezone: string | null;
  clientMeta: Record<string, unknown> | null;
  status: 'ok' | 'error';
  errorMessage: string | null;
  durationMs: number;
}

export interface McpLogQueryOptions {
  limit?: number;
  offset?: number;
  method?: string;
  tool?: string;
  status?: string;
  search?: string;
  date?: string; // YYYY-MM-DD in client local time
  tzOffset?: number; // JS getTimezoneOffset() in minutes
}

export interface McpLogStatsOptions {
  mode?: 'days' | 'hours';
  days?: number;
  date?: string; // YYYY-MM-DD in client local time
  tzOffset?: number; // JS getTimezoneOffset() in minutes
}

export interface McpLogBucket {
  key: string;
  label: string;
  count: number;
  errorCount: number;
}

export interface McpLogStatsResult {
  mode: 'days' | 'hours';
  date: string;
  days: number;
  retentionDays: number;
  buckets: McpLogBucket[];
  summary: {
    totalCalls: number;
    errorCalls: number;
    avgDurationMs: number;
    topTool: string | null;
  };
}

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_PARAMS_LENGTH = 4000;
const MAX_ERROR_LENGTH = 2000;

let initialized = false;
let cleanupInterval: NodeJS.Timeout | null = null;

export const getMcpLogRetentionDays = (): number => {
  const parsed = parseInt(process.env.MCP_LOG_RETENTION_DAYS || '7', 10);
  if (Number.isNaN(parsed) || parsed < 1) return 7;
  return parsed;
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

const formatUtcDateYmd = (d: Date): string =>
  `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;

const parseDateYmd = (dateStr: string): { year: number; month: number; day: number } | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
};

const getLocalDayRangeUtcMs = (dateStr: string, tzOffsetMinutes: number): { startMs: number; endMs: number } | null => {
  const parsed = parseDateYmd(dateStr);
  if (!parsed) return null;
  const startMs = Date.UTC(parsed.year, parsed.month - 1, parsed.day, 0, 0, 0, 0) + tzOffsetMinutes * MS_PER_MINUTE;
  return { startMs, endMs: startMs + MS_PER_DAY };
};

const sanitizeTzOffset = (tzOffset?: number): number => {
  if (typeof tzOffset !== 'number' || !Number.isFinite(tzOffset)) return 0;
  return Math.max(-840, Math.min(840, Math.trunc(tzOffset)));
};

const serializeParams = (params: unknown): string | null => {
  if (params === undefined || params === null) return null;
  try {
    const raw = typeof params === 'string' ? params : JSON.stringify(params);
    if (!raw || raw === '{}') return null;
    if (raw.length > MAX_PARAMS_LENGTH) {
      return raw.slice(0, MAX_PARAMS_LENGTH) + '… (truncated)';
    }
    return raw;
  } catch {
    return '[unserializable params]';
  }
};

export const initMcpLogDb = async (): Promise<void> => {
  if (initialized) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS mcp_logs (
      id BIGSERIAL PRIMARY KEY,
      timestamp BIGINT NOT NULL,
      method VARCHAR(100) NOT NULL,
      tool_name VARCHAR(255),
      params TEXT,
      transport VARCHAR(20) NOT NULL DEFAULT 'http',
      session_id VARCHAR(128),
      client_ip VARCHAR(64),
      client_name VARCHAR(255),
      client_version VARCHAR(100),
      user_agent TEXT,
      client_timezone VARCHAR(100),
      client_meta JSONB,
      status VARCHAR(20) NOT NULL DEFAULT 'ok',
      error_message TEXT,
      duration_ms INT NOT NULL DEFAULT 0
    );
  `);

  // Migration fallback for existing mcp_logs tables
  await db.query(`ALTER TABLE mcp_logs ADD COLUMN IF NOT EXISTS client_name VARCHAR(255);`);
  await db.query(`ALTER TABLE mcp_logs ADD COLUMN IF NOT EXISTS client_version VARCHAR(100);`);
  await db.query(`ALTER TABLE mcp_logs ADD COLUMN IF NOT EXISTS user_agent TEXT;`);
  await db.query(`ALTER TABLE mcp_logs ADD COLUMN IF NOT EXISTS client_timezone VARCHAR(100);`);
  await db.query(`ALTER TABLE mcp_logs ADD COLUMN IF NOT EXISTS client_meta JSONB;`);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_mcp_logs_timestamp ON mcp_logs(timestamp DESC);
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_mcp_logs_method_tool ON mcp_logs(method, tool_name);
  `);

  initialized = true;

  // Initial cleanup of expired log entries
  const deleted = await cleanupOldMcpLogs();
  if (deleted > 0) {
    console.error(`[MCP-LOG] Cleaned up ${deleted} expired log entries (retention: ${getMcpLogRetentionDays()} days).`);
  }

  // Schedule periodic hourly cleanup
  if (!cleanupInterval) {
    cleanupInterval = setInterval(async () => {
      try {
        const removed = await cleanupOldMcpLogs();
        if (removed > 0) {
          console.error(`[MCP-LOG] Periodic cleanup removed ${removed} expired log entries.`);
        }
      } catch (err) {
        console.error('[MCP-LOG] Periodic cleanup failed:', err);
      }
    }, 60 * 60 * 1000);
    cleanupInterval.unref();
  }
};

export const cleanupOldMcpLogs = async (retentionDays: number = getMcpLogRetentionDays()): Promise<number> => {
  const cutoff = Date.now() - retentionDays * MS_PER_DAY;
  const result = await db.query('DELETE FROM mcp_logs WHERE timestamp < $1', [cutoff]);
  return result.rowCount || 0;
};

export const logMcpCall = async (entry: McpLogInput): Promise<void> => {
  try {
    const errorMessage = entry.errorMessage
      ? String(entry.errorMessage).slice(0, MAX_ERROR_LENGTH)
      : null;

    const compactedMeta = compactClientMetadata(entry.clientMeta as ClientMetadata | null);

    await db.query(
      `
      INSERT INTO mcp_logs (
        timestamp, method, tool_name, params, transport,
        session_id, client_ip, client_name, client_version,
        user_agent, client_timezone, client_meta,
        status, error_message, duration_ms
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      `,
      [
        entry.timestamp ?? Date.now(),
        entry.method,
        entry.toolName ?? null,
        serializeParams(entry.params),
        entry.transport || 'http',
        entry.sessionId ?? null,
        entry.clientIp ?? null,
        entry.clientName ?? null,
        entry.clientVersion ?? null,
        entry.userAgent ?? null,
        entry.clientTimezone ?? null,
        compactedMeta ? JSON.stringify(compactedMeta) : null,
        entry.status,
        errorMessage,
        Math.max(0, Math.round(entry.durationMs || 0)),
      ]
    );
  } catch (err) {
    console.error('[MCP-LOG] Failed to record MCP call:', err);
  }
};

export const getMcpLogs = async (options: McpLogQueryOptions = {}): Promise<{
  logs: McpLogEntry[];
  total: number;
  limit: number;
  offset: number;
  retentionDays: number;
}> => {
  const limit = Math.max(1, Math.min(500, options.limit ?? 100));
  const offset = Math.max(0, options.offset ?? 0);
  const tzOffset = sanitizeTzOffset(options.tzOffset);

  const conditions: string[] = [];
  const params: any[] = [];
  const addParam = (val: any): string => {
    params.push(val);
    return `$${params.length}`;
  };

  if (options.method) {
    conditions.push(`method = ${addParam(options.method)}`);
  }

  if (options.tool) {
    conditions.push(`tool_name = ${addParam(options.tool)}`);
  }

  if (options.status === 'ok' || options.status === 'error') {
    conditions.push(`status = ${addParam(options.status)}`);
  }

  if (options.search && options.search.trim() !== '') {
    const p = addParam(`%${options.search.trim()}%`);
    conditions.push(
      `(method ILIKE ${p} OR tool_name ILIKE ${p} OR params ILIKE ${p} OR error_message ILIKE ${p} OR client_ip ILIKE ${p} OR client_name ILIKE ${p} OR user_agent ILIKE ${p} OR client_timezone ILIKE ${p})`
    );
  }

  if (options.date) {
    const range = getLocalDayRangeUtcMs(options.date, tzOffset);
    if (range) {
      const pStart = addParam(range.startMs);
      const pEnd = addParam(range.endMs);
      conditions.push(`timestamp >= ${pStart} AND timestamp < ${pEnd}`);
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const totalRes = await db.query(
    `SELECT COUNT(*)::int as count FROM mcp_logs ${whereClause}`,
    params
  );

  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const rowsRes = await db.query(
    `
    SELECT
      id,
      timestamp,
      method,
      tool_name as "toolName",
      params,
      transport,
      session_id as "sessionId",
      client_ip as "clientIp",
      client_name as "clientName",
      client_version as "clientVersion",
      user_agent as "userAgent",
      client_timezone as "clientTimezone",
      client_meta as "clientMeta",
      status,
      error_message as "errorMessage",
      duration_ms as "durationMs"
    FROM mcp_logs
    ${whereClause}
    ORDER BY timestamp DESC, id DESC
    LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    [...params, limit, offset]
  );

  const logs: McpLogEntry[] = rowsRes.rows.map((row) => ({
    id: Number(row.id),
    timestamp: Number(row.timestamp),
    method: row.method,
    toolName: row.toolName,
    params: row.params,
    transport: row.transport,
    sessionId: row.sessionId,
    clientIp: row.clientIp,
    clientName: row.clientName ?? null,
    clientVersion: row.clientVersion ?? null,
    userAgent: row.userAgent ?? null,
    clientTimezone: row.clientTimezone ?? null,
    clientMeta: row.clientMeta ?? null,
    status: row.status,
    errorMessage: row.errorMessage,
    durationMs: Number(row.durationMs) || 0,
  }));

  return {
    logs,
    total: Number(totalRes.rows[0]?.count || 0),
    limit,
    offset,
    retentionDays: getMcpLogRetentionDays(),
  };
};

export const getMcpLogStats = async (options: McpLogStatsOptions = {}): Promise<McpLogStatsResult> => {
  const mode: 'days' | 'hours' = options.mode === 'hours' ? 'hours' : 'days';
  const retentionDays = getMcpLogRetentionDays();
  const days = Math.max(1, Math.min(30, options.days ?? Math.min(7, retentionDays)));
  const tzOffset = sanitizeTzOffset(options.tzOffset);

  const nowLocal = new Date(Date.now() - tzOffset * MS_PER_MINUTE);
  const todayYmd = formatUtcDateYmd(nowLocal);
  const targetDate = options.date && parseDateYmd(options.date) ? options.date : todayYmd;

  let startMs: number;
  let endMs: number;
  const buckets: McpLogBucket[] = [];
  const bucketMap = new Map<string, McpLogBucket>();

  if (mode === 'hours') {
    const range = getLocalDayRangeUtcMs(targetDate, tzOffset)!;
    startMs = range.startMs;
    endMs = range.endMs;

    for (let h = 0; h < 24; h++) {
      const key = pad2(h);
      const bucket: McpLogBucket = {
        key,
        label: `${key}:00`,
        count: 0,
        errorCount: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  } else {
    const todayStartLocalUtc = Date.UTC(
      nowLocal.getUTCFullYear(),
      nowLocal.getUTCMonth(),
      nowLocal.getUTCDate(),
      0, 0, 0, 0
    );
    const firstDayLocalUtc = todayStartLocalUtc - (days - 1) * MS_PER_DAY;
    startMs = firstDayLocalUtc + tzOffset * MS_PER_MINUTE;
    endMs = todayStartLocalUtc + MS_PER_DAY + tzOffset * MS_PER_MINUTE;

    for (let i = 0; i < days; i++) {
      const d = new Date(firstDayLocalUtc + i * MS_PER_DAY);
      const key = formatUtcDateYmd(d);
      const label = `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.`;
      const bucket: McpLogBucket = {
        key,
        label,
        count: 0,
        errorCount: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  }

  const rowsRes = await db.query(
    `
    SELECT timestamp, method, tool_name as "toolName", status, duration_ms as "durationMs"
    FROM mcp_logs
    WHERE timestamp >= $1 AND timestamp < $2
    `,
    [startMs, endMs]
  );

  let totalCalls = 0;
  let errorCalls = 0;
  let totalDuration = 0;
  const toolCounts = new Map<string, number>();

  for (const row of rowsRes.rows) {
    const ts = Number(row.timestamp);
    totalCalls++;
    if (row.status === 'error') errorCalls++;
    totalDuration += Number(row.durationMs) || 0;

    const toolKey = row.toolName || row.method;
    toolCounts.set(toolKey, (toolCounts.get(toolKey) || 0) + 1);

    const localDt = new Date(ts - tzOffset * MS_PER_MINUTE);
    const bucketKey = mode === 'hours' ? pad2(localDt.getUTCHours()) : formatUtcDateYmd(localDt);
    const bucket = bucketMap.get(bucketKey);
    if (bucket) {
      bucket.count++;
      if (row.status === 'error') bucket.errorCount++;
    }
  }

  let topTool: string | null = null;
  let topToolCount = 0;
  for (const [name, count] of toolCounts.entries()) {
    if (count > topToolCount) {
      topTool = name;
      topToolCount = count;
    }
  }

  return {
    mode,
    date: targetDate,
    days,
    retentionDays,
    buckets,
    summary: {
      totalCalls,
      errorCalls,
      avgDurationMs: totalCalls > 0 ? Math.round(totalDuration / totalCalls) : 0,
      topTool,
    },
  };
};

export const getMcpCallCountLastDays = async (days: number = 7): Promise<number> => {
  const cutoff = Date.now() - days * MS_PER_DAY;
  const res = await db.query(
    'SELECT COUNT(*)::int as count FROM mcp_logs WHERE timestamp >= $1',
    [cutoff]
  );
  return Number(res.rows[0]?.count || 0);
};

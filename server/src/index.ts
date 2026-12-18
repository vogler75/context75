import './config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

// Standard command-line flag check for running MCP in stdio mode (e.g. for Claude Desktop)
if (process.argv.includes('--stdio')) {
  // Silence stdout logs to prevent corrupting stdio JSON-RPC streams
  console.log = () => {};
  
  const startMcpStdio = async () => {
    const { initDb } = await import('./db/index');
    const { initMcpLogDb } = await import('./db/mcpLogs');
    const { startStdioMcp } = await import('./mcp/index');
    const { getEmbedder } = await import('./services/embedder');
    try {
      await initDb();
      await initMcpLogDb();
      await getEmbedder(); // Pre-warm the ONNX embedder model
      await startStdioMcp();
    } catch (err) {
      console.error("Critical failure initializing database for Stdio MCP server:", err);
      process.exit(1);
    }
  };
  startMcpStdio();
} else {
  // Normal Web/REST mode
  const startApp = async () => {
    const { initDb } = await import('./db/index');
    const { initMcpLogDb } = await import('./db/mcpLogs');
    const { initUserDb } = await import('./db/users');
    const { createMcpServer } = await import('./mcp/index');
    const { apiAuthMiddleware } = await import('./middleware/auth');
    const { extractHttpClientMetadata } = await import('./utils/clientInfo');
    
    // Import routers
    const authRouter = (await import('./routes/auth')).default;
    const publicRouter = (await import('./routes/public')).default;
    const usersRouter = (await import('./routes/users')).default;
    const collectionsRouter = (await import('./routes/collections')).default;
    const documentsRouter = (await import('./routes/documents')).default;
    const searchRouter = (await import('./routes/search')).default;
    const systemRouter = (await import('./routes/system')).default;
    const mcpLogsRouter = (await import('./routes/mcpLogs')).default;

    const app = express();
    const PORT = process.env.PORT || 8010;
    app.set('trust proxy', true);

    // Ensure upload directory exists
    const uploadDir = path.join(__dirname, '../uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    // Middleware
    app.use(cors());
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

    // Serve raw uploads only to authenticated admins
    app.use('/uploads', apiAuthMiddleware, express.static(uploadDir));

    // Serve Public Landing Page, User Account Portal & Admin Dashboard GUI
    const publicDir = path.join(__dirname, '../public');
    app.get(['/admin', '/admin/'], (req: express.Request, res: express.Response) => {
      res.sendFile(path.join(publicDir, 'admin.html'));
    });
    app.get(['/account', '/account/'], (req: express.Request, res: express.Response) => {
      res.sendFile(path.join(publicDir, 'account.html'));
    });
    app.use(express.static(publicDir));

    // Authentication Middleware for REST & MCP API
    app.use('/api', apiAuthMiddleware);

    // Register REST routers
    app.use('/api/auth', authRouter);
    app.use('/api/public', publicRouter);
    app.use('/api/users', usersRouter);
    app.use('/api/collections', collectionsRouter);
    app.use('/api', documentsRouter);
    app.use('/api/search', searchRouter);
    app.use('/api/mcp-logs', mcpLogsRouter);
    app.use('/api', systemRouter);

    // Register MCP Streamable HTTP endpoints
    interface McpSession {
      transport: StreamableHTTPServerTransport;
      server: any;
      context: {
        transport: 'http';
        sessionId?: string | null;
        clientIp?: string | null;
        clientMeta?: ReturnType<typeof extractHttpClientMetadata> | null;
        isSuperuser?: boolean;
        user?: { id: string; username: string; role: string } | null;
      };
    }
    const mcpSessions = new Map<string, McpSession>();

    const mergeInitializeMeta = (
      base: ReturnType<typeof extractHttpClientMetadata>,
      body: any,
      existing?: ReturnType<typeof extractHttpClientMetadata> | null
    ) => {
      const merged: ReturnType<typeof extractHttpClientMetadata> = {
        ...(existing || {}),
        ...Object.fromEntries(
          Object.entries(base).filter(([, v]) => v !== null && v !== undefined && v !== '')
        ),
      };

      const messages = Array.isArray(body) ? body : [body];
      for (const msg of messages) {
        if (msg && typeof msg === 'object' && msg.method === 'initialize' && msg.params) {
          if (msg.params.clientInfo?.name) {
            merged.clientName = String(msg.params.clientInfo.name);
          }
          if (msg.params.clientInfo?.version) {
            merged.clientVersion = String(msg.params.clientInfo.version);
          }
          if (msg.params.protocolVersion) {
            merged.mcpProtocolVersion = String(msg.params.protocolVersion);
          }
          if (msg.params.capabilities && typeof msg.params.capabilities === 'object') {
            merged.clientCapabilities = msg.params.capabilities;
          }
        }
      }

      return merged;
    };

    const handleMcpRequest = async (req: express.Request, res: express.Response) => {
      const authReq = req as any;
      const sessionId = req.headers['mcp-session-id'] as string;
      const reqClientMeta = extractHttpClientMetadata(req);
      const clientIp = reqClientMeta.clientIp ?? null;
      const isSuperuser = Boolean(authReq.isMcpSuperuser);
      const authUser = authReq.user
        ? { id: authReq.user.id, username: authReq.user.username, role: authReq.user.role }
        : null;
      let transport: StreamableHTTPServerTransport | undefined;

      if (sessionId) {
        const session = mcpSessions.get(sessionId);
        if (!session) {
          res.status(404).json({
            jsonrpc: '2.0',
            error: {
              code: -32001,
              message: 'Session not found'
            },
            id: null
          });
          return;
        }
        session.context.clientIp = clientIp ?? session.context.clientIp;
        session.context.clientMeta = mergeInitializeMeta(reqClientMeta, req.body, session.context.clientMeta);
        session.context.isSuperuser = isSuperuser;
        session.context.user = authUser;
        transport = session.transport;
      } else {
        // Create a new server instance for this session connection
        const initialClientMeta = mergeInitializeMeta(reqClientMeta, req.body, null);
        const sessionContext: McpSession['context'] = {
          transport: 'http',
          sessionId: null,
          clientIp,
          clientMeta: initialClientMeta,
          isSuperuser,
          user: authUser,
        };
        const sessionServer = createMcpServer(sessionContext);

        // Create a new transport session for initialization
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          onsessioninitialized: (id) => {
            sessionContext.sessionId = id;
            if (transport) {
              mcpSessions.set(id, { transport, server: sessionServer, context: sessionContext });
            }
          },
          onsessionclosed: (id) => {
            mcpSessions.delete(id);
            sessionServer.close().catch((closeError: any) => {
              console.error("Failed to close session server:", closeError);
            });
          }
        });

        try {
          await sessionServer.connect(transport);
        } catch (connectError: any) {
          console.error("Failed to connect transport to session MCP server:", connectError);
          res.status(500).send("Internal Server Error");
          return;
        }
      }

      try {
        await transport.handleRequest(req, res, req.body);
      } catch (err) {
        console.error("Error handling MCP Streamable HTTP request:", err);
        if (!res.headersSent) {
          res.status(500).send("Internal Server Error");
        }
      }
    };

    app.all('/api/mcp', handleMcpRequest);

    // Global Error Handler
    app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
      console.error("Unhandled server error:", err);
      res.status(500).json({
        error: "Internal Server Error",
        message: err.message || "An unexpected error occurred on the server."
      });
    });

    // Wildcard Route
    app.use('*', (req: express.Request, res: express.Response) => {
      res.status(404).json({ error: `Cannot ${req.method} ${req.originalUrl}` });
    });

    try {
      // 1. Verify and initialize Database
      await initDb();
      await initMcpLogDb();
      await initUserDb();

      // Pre-warm the local embedding model
      const { getEmbedder } = await import('./services/embedder');
      await getEmbedder();

      // 2. Start Listening on all interfaces (0.0.0.0)
      app.listen(Number(PORT), '0.0.0.0', () => {
        console.log(`
===========================================================
  DOCUMENTATION SEARCH PLATFORM - ACTIVE WITH INTEGRATED MCP
===========================================================
  REST Server is running on: http://localhost:${PORT}
  MCP Endpoint is open on: http://localhost:${PORT}/api/mcp
  
  Available Endpoints:
  
  [SYSTEM & STATISTICS]
  - GET  http://localhost:${PORT}/api/health
  - GET  http://localhost:${PORT}/api/stats
  
  [COLLECTIONS]
  - GET  http://localhost:${PORT}/api/collections
  - GET  http://localhost:${PORT}/api/collections/:id
  - POST http://localhost:${PORT}/api/collections (JSON body)
  - PUT  http://localhost:${PORT}/api/collections/:id (JSON body)
  - DELETE http://localhost:${PORT}/api/collections/:id
  
  [DOCUMENTS]
  - GET  http://localhost:${PORT}/api/collections/:collectionId/documents
  - GET  http://localhost:${PORT}/api/documents/:id
  - GET  http://localhost:${PORT}/api/documents/:id/chunks (Chunk details)
  - POST http://localhost:${PORT}/api/collections/:collectionId/upload (File multipart)
  - DELETE http://localhost:${PORT}/api/documents/:id
  
  [SEMANTIC SEARCH]
  - POST http://localhost:${PORT}/api/search (JSON body)
  
  [MCP (MODEL CONTEXT PROTOCOL)]
  - Streamable HTTP Endpoint: http://localhost:${PORT}/api/mcp
  - Standard command-line launch: node dist/index.js --stdio
===========================================================
        `);
      });
    } catch (error) {
      console.error("Critical startup failure: Failed to connect or initialize PostgreSQL database context75.", error);
      process.exit(1);
    }
  };

  startApp();
}

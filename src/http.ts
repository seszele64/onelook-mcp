#!/usr/bin/env node
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";
import { pathToFileURL } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { OneLookClient } from "./client.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./index.js";

const MAX_BODY_BYTES = 4 * 1024 * 1024;

const MCP_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

export interface HttpServerOptions {
  port?: number;
  host?: string;
  client?: OneLookClient;
}

export interface RunningHttpServer {
  server: HttpServer;
  port: number;
  url: string;
  close(): Promise<void>;
}

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error("Request body too large");
    }
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return undefined;
  return JSON.parse(text);
}

function parsePort(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const port = Number(value);
  if (Number.isInteger(port) && port >= 0 && port <= 65535) return port;
  return undefined;
}

export async function startHttpServer(
  options: HttpServerOptions = {},
): Promise<RunningHttpServer> {
  const port = options.port ?? parsePort(process.env.PORT) ?? 3000;
  const host = options.host ?? process.env.HOST ?? "0.0.0.0";
  const client =
    options.client ?? new OneLookClient({ baseUrl: process.env.ONELOOK_API_BASE_URL });

  const httpServer = createHttpServer(async (req, res) => {
    const method = req.method ?? "GET";
    let pathname = "/";
    try {
      pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      sendJson(res, 400, { error: "Invalid URL." });
      return;
    }

    if (pathname === "/health" && method === "GET") {
      sendJson(res, 200, { status: "ok", name: SERVER_NAME, version: SERVER_VERSION });
      return;
    }

    if (pathname === "/" && method === "GET") {
      sendJson(res, 200, {
        name: SERVER_NAME,
        version: SERVER_VERSION,
        transport: "streamable-http",
        endpoint: "/mcp",
        health: "/health",
      });
      return;
    }

    if (pathname !== "/mcp") {
      sendJson(res, 404, { error: "Not found." });
      return;
    }

    if (method === "OPTIONS") {
      res.writeHead(204, MCP_HEADERS);
      res.end();
      return;
    }

    if (method !== "POST") {
      sendJson(
        res,
        405,
        {
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed. Use POST /mcp." },
          id: null,
        },
        { ...MCP_HEADERS, Allow: "POST, OPTIONS" },
      );
      return;
    }

    let body: unknown;
    try {
      body = await readBody(req);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(
        res,
        400,
        {
          jsonrpc: "2.0",
          error: { code: -32700, message: `Parse error: ${message}` },
          id: null,
        },
        MCP_HEADERS,
      );
      return;
    }

    const server = createServer(client);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) {
        sendJson(
          res,
          500,
          {
            jsonrpc: "2.0",
            error: { code: -32603, message: "Internal server error." },
            id: null,
          },
          MCP_HEADERS,
        );
      } else {
        res.end();
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    httpServer.once("error", onError);
    httpServer.listen(port, host, () => {
      httpServer.off("error", onError);
      resolve();
    });
  });

  const address = httpServer.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const displayHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;

  return {
    server: httpServer,
    port: actualPort,
    url: `http://${displayHost}:${actualPort}/mcp`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        httpServer.close((error) => {
          if (error) reject(error);
          else resolve();
        });
        httpServer.closeAllConnections?.();
      }),
  };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  startHttpServer()
    .then((running) => {
      console.error(`${SERVER_NAME} v${SERVER_VERSION} listening on ${running.url}`);
      const shutdown = () => {
        running
          .close()
          .catch(() => undefined)
          .finally(() => process.exit(0));
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((error) => {
      console.error("Fatal error:", error);
      process.exit(1);
    });
}

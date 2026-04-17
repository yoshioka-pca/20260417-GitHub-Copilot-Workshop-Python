import http from "node:http";
import express from "express";
import cors from "cors";
import { WebSocketServer, WebSocket } from "ws";
import { CopilotClient, approveAll } from "@github/copilot-sdk";

const PORT = Number(process.env.PORT ?? 3001);

async function main() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  const client = new CopilotClient();
  await client.start();
  console.log("[copilot] client started");

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws: WebSocket) => {
    console.log("[ws] client connected");

    type Session = Awaited<ReturnType<typeof client.createSession>>;
    let session: Session | null = null;
    let sessionPromise: Promise<Session> | null = null;

    const safeSend = (payload: unknown) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const ensureSession = async () => {
      if (session) return session;
      if (!sessionPromise) {
        sessionPromise = (async () => {
          const s = await client.createSession({
            model: "gpt-5",
            onPermissionRequest: approveAll,
          });

          s.on("assistant.message_delta", (event: any) => {
            safeSend({ type: "delta", content: event?.data?.deltaContent });
          });

          s.on("assistant.message", (event: any) => {
            safeSend({ type: "message", content: event?.data?.content });
          });

          s.on("session.idle", () => {
            safeSend({ type: "done" });
          });

          return s;
        })();
      }
      session = await sessionPromise;
      return session;
    };

    ws.on("message", async (raw) => {
      let parsed: any;
      try {
        parsed = JSON.parse(raw.toString());
      } catch (err) {
        safeSend({ type: "error", message: "invalid JSON" });
        return;
      }

      if (parsed?.type !== "prompt" || typeof parsed.prompt !== "string") {
        safeSend({ type: "error", message: "unsupported message" });
        return;
      }

      const prompt: string = parsed.prompt;

      try {
        const s = await ensureSession();
        safeSend({ type: "user", content: prompt });
        safeSend({ type: "start" });
        await s!.send({ prompt });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("[ws] session send error:", err);
        safeSend({ type: "error", message });
      }
    });

    ws.on("close", async () => {
      console.log("[ws] client disconnected");
      try {
        if (session) {
          await session.disconnect();
        }
      } catch (err) {
        console.error("[ws] session disconnect error:", err);
      }
    });

    ws.on("error", (err) => {
      console.error("[ws] socket error:", err);
    });
  });

  server.listen(PORT, () => {
    console.log(`[http] listening on http://localhost:${PORT}`);
    console.log(`[ws]   listening on ws://localhost:${PORT}/ws`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[server] received ${signal}, shutting down...`);
    try {
      await client.stop();
    } catch (err) {
      console.error("[server] error stopping client:", err);
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[server] fatal error:", err);
  process.exit(1);
});

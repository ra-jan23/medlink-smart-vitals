// ---------------------------------------------------------------------------
// MedLink IPMS — Realtime hub (microservice #2, port 3102)
// Fans pipeline events out to connected clinician dashboards via socket.io.
// Two kinds of clients:
//   • browsers  — connect through the gateway:  io('/?XTransformPort=3102')
//   • Next.js API (internal emitter) — connects with auth.internalKey and
//     emits `broadcast` envelopes which are relayed to every client.
// ---------------------------------------------------------------------------
import { createServer } from "http";
import { Server } from "socket.io";

import { requireEnv } from "../shared-env";

const PORT = 3102;
const INTERNAL_EMIT_KEY = requireEnv("INTERNAL_EMIT_KEY");

const httpServer = createServer();
const io = new Server(httpServer, {
  // DO NOT change the path — the gateway forwards via XTransformPort
  path: "/",
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingTimeout: 60000,
  pingInterval: 25000,
});

// short replay buffer so dashboards that (re)connect catch up
const REPLAY_MAX = 120;
const replay: { event: string; payload: unknown; at: number }[] = [];

io.on("connection", (socket) => {
  const internal = socket.handshake.auth?.internalKey === INTERNAL_EMIT_KEY;

  if (internal) {
    console.log("[realtime] internal emitter connected");
    socket.on("broadcast", (envelope: { event: string; payload: unknown }) => {
      if (!envelope || typeof envelope.event !== "string") return;
      replay.push({ event: envelope.event, payload: envelope.payload, at: Date.now() });
      if (replay.length > REPLAY_MAX) replay.shift();
      io.emit(envelope.event, envelope.payload);
    });
    return;
  }

  console.log(`[realtime] dashboard client connected: ${socket.id}`);
  socket.emit("replay", replay.slice(-60).filter((e) => Date.now() - e.at < 120_000));
  socket.emit("hub", { ok: true, clients: io.engine.clientsCount, at: new Date().toISOString() });

  socket.on("ping-hub", (cb) => {
    if (typeof cb === "function") cb({ pong: true, at: Date.now() });
  });

  socket.on("disconnect", () => {
    console.log(`[realtime] dashboard client disconnected: ${socket.id}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Realtime hub listening on port ${PORT}`);
});

process.on("SIGTERM", () => { httpServer.close(() => process.exit(0)); });
process.on("SIGINT", () => { httpServer.close(() => process.exit(0)); });

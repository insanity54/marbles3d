import { Database } from "bun:sqlite";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { getDb } from "./db";
import {
  resolveYouTubeInput,
  parseAvatarUrl,
} from "./lib/youtube";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  parseAttestationObject,
  parseAuthenticatorData,
  cosePublicKeyToJwk,
  verifyAssertionSignature,
  sha256Bytes,
} from "./lib/webauthn";

// Read a variable from the local .env file (last occurrence wins).
// Lets a key added to .env take effect even when a stale value is exported in the shell.
function readDotEnvVar(name: string): string | undefined {
  try {
    const text = readFileSync("./.env", "utf8");
    let value: string | undefined;
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      if (trimmed.slice(0, eq).trim() !== name) continue;
      value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    }
    return value || undefined;
  } catch {
    return undefined;
  }
}

function getYouTubeApiKey(): string {
  return readDotEnvVar("YOUTUBE_API_KEY") || process.env.YOUTUBE_API_KEY || Bun.env.YOUTUBE_API_KEY || "";
}

function envValue(name: string): string {
  return readDotEnvVar(name) || process.env[name] || Bun.env[name] || "";
}

function getS3Config() {
  return {
    endpoint: envValue("S3_ENDPOINT") || envValue("AWS_ENDPOINT") || envValue("S3_BUCKET_ENDPOINT"),
    bucket: envValue("S3_BUCKET") || envValue("S3_BUCKET_NAME") || envValue("AWS_BUCKET") || envValue("AWS_S3_BUCKET"),
    accessKeyId: envValue("S3_ACCESS_KEY_ID") || envValue("AWS_ACCESS_KEY_ID"),
    secretAccessKey: envValue("S3_SECRET_ACCESS_KEY") || envValue("AWS_SECRET_ACCESS_KEY") || envValue("AWS_SECRET_KEY"),
    region: envValue("S3_REGION") || envValue("AWS_REGION") || envValue("S3_BUCKET_REGION") || "us-east-1",
    publicUrl: envValue("S3_PUBLIC_URL") || envValue("AWS_FRIENDLY_URL") || envValue("AWS_S3_PUBLIC_URL"),
  };
}

function getS3Client() {
  const cfg = getS3Config();
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
    throw new Error("S3 storage is not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION");
  }
  return new Bun.S3Client({
    endpoint: cfg.endpoint,
    bucket: cfg.bucket,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    region: cfg.region,
  });
}

function skyboxContentType(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "png": return "image/png";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "gif": return "image/gif";
    case "avif": return "image/avif";
    default: return "application/octet-stream";
  }
}

const DB_PATH = "./data/marbles.db";
const BACKUP_PATH = "./data/marbles.db.backup";
const AVATAR_CACHE_DIR = "./data/avatars";
const avatarInflight = new Map<string, Promise<{ body: ArrayBuffer; contentType: string }>>();

let db: Database;

async function initDB() {
  await mkdir("./data", { recursive: true });
  await mkdir(AVATAR_CACHE_DIR, { recursive: true });
  
  if (existsSync(DB_PATH)) {
    const file = Bun.file(DB_PATH);
    await Bun.write(BACKUP_PATH, file);
  }
  
  db = new Database(DB_PATH);
  
  db.run(`CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    youtube_id TEXT,
    username TEXT,
    avatar_url TEXT,
    comment_text TEXT,
    source_url TEXT
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    winner_id INTEGER,
    status TEXT
  )`);
}

await initDB();
getDb();

const SESSION_COOKIE = "marbles_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const processStartedAt = Date.now();
const runtimeMetrics = {
  levelCreates: 0,
  levelForks: 0,
  levelSaves: 0,
  authRegistrations: 0,
  authLogins: 0,
  skyboxUploads: 0,
  playerFetches: 0,
};

type AuthUser = { id: number; name: string; webauthn_user_id?: string | null };
type AuthFlow = {
  kind: "register" | "login";
  challenge: string;
  expiresAt: number;
  origin: string;
  rpID: string;
  userId?: number;
  userHandle?: string;
  pendingName?: string;
};

const authFlows = new Map<string, AuthFlow>();

function pruneAuthFlows() {
  const now = Date.now();
  for (const [id, flow] of authFlows) {
    if (flow.expiresAt <= now) authFlows.delete(id);
  }
}

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const header = req.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function getSessionUser(req: Request): AuthUser | null {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const row = getDb().query(`
    SELECT u.id, u.name, u.webauthn_user_id
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(hashSessionToken(token), Date.now()) as AuthUser | null;
  return row || null;
}

function isSecureRequest(req: Request): boolean {
  const proto = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  if (proto) return proto === "https";
  try { return new URL(req.url).protocol === "https:"; } catch { return false; }
}

function buildSessionCookie(token: string, req: Request, maxAgeSec = Math.floor(SESSION_TTL_MS / 1000)): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

function createSession(userId: number, req: Request): { token: string; cookie: string } {
  const db = getDb();
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  db.run("DELETE FROM sessions WHERE expires_at <= ?", [now]);
  db.run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", [
    hashSessionToken(token),
    userId,
    now + SESSION_TTL_MS,
  ]);
  return { token, cookie: buildSessionCookie(token, req) };
}

function jsonWithCookie(data: unknown, cookie: string, status = 200): Response {
  const res = Response.json(data, { status });
  res.headers.append("Set-Cookie", cookie);
  return res;
}

function getWebAuthnContext(req: Request) {
  let url: URL;
  try { url = new URL(req.url); } catch { url = new URL("http://localhost:3000"); }
  const hostHeader = (req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host).split(",")[0].trim();
  const host = hostHeader || url.host;
  const hostname = host.split(":")[0];
  const protoHeader = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  const proto = protoHeader || url.protocol.replace(":", "");
  const configuredOrigin = envValue("WEBAUTHN_ORIGIN") || envValue("PUBLIC_ORIGIN");
  let origin = configuredOrigin || "";
  const originHeader = req.headers.get("origin");
  if (!origin && originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.host === host || parsed.hostname === hostname) origin = parsed.origin;
    } catch {}
  }
  if (!origin) origin = `${proto}://${host}`;
  origin = origin.replace(/\/+$/, "");
  const rpID = envValue("WEBAUTHN_RP_ID") || hostname;
  return { origin, rpID, rpName: "Marbles 3D" };
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  try { return timingSafeEqual(a, b); } catch { return false; }
}

function parseTransports(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(v => String(v)).filter(Boolean);
  if (typeof raw === "string" && raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(v => String(v)).filter(Boolean);
    } catch {}
  }
  return [];
}

function parseClientData(bytes: Uint8Array): any {
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid client data");
  return parsed;
}

async function loadAvatar(url: URL, cachePath: string, metaPath: string) {
  const pending = avatarInflight.get(cachePath);
  if (pending) return pending;
  const task = (async () => {
    const cached = Bun.file(cachePath);
    if (await cached.exists()) {
      const meta = Bun.file(metaPath);
      const contentType = await meta.exists() ? (await meta.text()).trim() : "image/jpeg";
      return { body: await cached.arrayBuffer(), contentType };
    }
    const res = await fetch(url.toString());
    if (!res.ok) throw new Error(`avatar request failed: ${res.status}`);
    const contentType = res.headers.get("content-type") || "image/jpeg";
    if (!contentType.startsWith("image/")) throw new Error("unexpected avatar content type");
    const body = await res.arrayBuffer();
    await Bun.write(cachePath, body);
    await Bun.write(metaPath, contentType);
    return { body, contentType };
  })();
  avatarInflight.set(cachePath, task);
  try {
    return await task;
  } finally {
    avatarInflight.delete(cachePath);
  }
}

function renderMetrics(): string {
  const db = getDb();
  const count = (sql: string, params: any[] = []) => Number((db.query(sql).get(...params) as any)?.c || 0);
  const levelsTotal = count("SELECT COUNT(*) as c FROM levels");
  const levelsWithCreator = count("SELECT COUNT(*) as c FROM levels WHERE user_id IS NOT NULL");
  const editorsTotal = count(`
    SELECT COUNT(*) as c FROM (
      SELECT user_id AS uid FROM levels WHERE user_id IS NOT NULL
      UNION
      SELECT updated_by AS uid FROM levels WHERE updated_by IS NOT NULL
    )
  `);
  const usersTotal = count("SELECT COUNT(*) as c FROM users");
  const passkeysTotal = count("SELECT COUNT(*) as c FROM passkeys");
  const activeSessions = count("SELECT COUNT(*) as c FROM sessions WHERE expires_at > ?", [Date.now()]);
  const levelSaves = count("SELECT COALESCE(SUM(save_count), 0) as c FROM levels");
  const playersTotal = count("SELECT COUNT(*) as c FROM players");
  const playersWithComments = count("SELECT COUNT(*) as c FROM players WHERE comment_text IS NOT NULL AND TRIM(comment_text) != ''");
  const gamesTotal = count("SELECT COUNT(*) as c FROM games");
  const mem = process.memoryUsage();
  const lines: string[] = [];
  const add = (name: string, help: string, type: string, value: number | string) => {
    lines.push(`# HELP ${name} ${help}`);
    lines.push(`# TYPE ${name} ${type}`);
    lines.push(`${name} ${value}`);
  };
  add("marbles_up", "Whether the Marbles 3D application is running.", "gauge", 1);
  add("marbles_levels_total", "Total number of levels.", "gauge", levelsTotal);
  add("marbles_levels_with_creator_total", "Levels with a registered creator.", "gauge", levelsWithCreator);
  add("marbles_levels_legacy_total", "Levels without a registered creator.", "gauge", Math.max(0, levelsTotal - levelsWithCreator));
  add("marbles_editors_total", "Distinct registered users who created or edited a level.", "gauge", editorsTotal);
  add("marbles_users_total", "Total registered passkey users.", "gauge", usersTotal);
  add("marbles_passkeys_total", "Total registered passkeys.", "gauge", passkeysTotal);
  add("marbles_active_sessions_total", "Active authenticated sessions.", "gauge", activeSessions);
  add("marbles_level_saves_total", "Total number of level saves.", "counter", levelSaves);
  add("marbles_players_total", "Total saved players.", "gauge", playersTotal);
  add("marbles_players_with_comments_total", "Saved players with a comment.", "gauge", playersWithComments);
  add("marbles_games_total", "Total recorded games.", "gauge", gamesTotal);
  lines.push("# HELP marbles_runtime_events_total Runtime event counters since process start.");
  lines.push("# TYPE marbles_runtime_events_total counter");
  lines.push(`marbles_runtime_events_total{event="level_create"} ${runtimeMetrics.levelCreates}`);
  lines.push(`marbles_runtime_events_total{event="level_fork"} ${runtimeMetrics.levelForks}`);
  lines.push(`marbles_runtime_events_total{event="level_save"} ${runtimeMetrics.levelSaves}`);
  lines.push(`marbles_runtime_events_total{event="auth_register"} ${runtimeMetrics.authRegistrations}`);
  lines.push(`marbles_runtime_events_total{event="auth_login"} ${runtimeMetrics.authLogins}`);
  lines.push(`marbles_runtime_events_total{event="skybox_upload"} ${runtimeMetrics.skyboxUploads}`);
  lines.push(`marbles_runtime_events_total{event="player_fetch"} ${runtimeMetrics.playerFetches}`);
  add("process_resident_memory_bytes", "Resident memory size in bytes.", "gauge", mem.rss);
  add("process_heap_used_bytes", "V8 heap used in bytes.", "gauge", mem.heapUsed);
  add("process_uptime_seconds", "Process uptime in seconds.", "gauge", process.uptime().toFixed(3));
  add("process_start_time_seconds", "Process start time in Unix seconds.", "gauge", (processStartedAt / 1000).toFixed(3));
  lines.push("# HELP marbles_info Build information.");
  lines.push("# TYPE marbles_info gauge");
  lines.push(`marbles_info{version="${APP_VERSION}"} 1`);
  return lines.join("\n") + "\n";
}

const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
    return String(pkg.version || "0.0.0");
  } catch {
    return "0.0.0";
  }
})();

function renderHtmlFile(path: string): Response {
  let html = readFileSync(path, "utf8");
  html = html.replaceAll("__APP_VERSION__", APP_VERSION);
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

const server = Bun.serve({
  port: Number(envValue("PORT") || process.env.PORT || 3000),
  routes: {
    "/": {
      GET: async (req) => {
        return renderHtmlFile("./public/index.html");
      },
    },
    "/settings": {
      GET: async (req) => {
        return renderHtmlFile("./public/config.html");
      },
    },
    "/auth": {
      GET: async (req) => {
        return renderHtmlFile("./public/auth.html");
      },
    },
    "/setup": {
      GET: async (req) => {
        return renderHtmlFile("./public/setup.html");
      },
    },
    "/metrics": {
      GET: async (req) => {
        return new Response(renderMetrics(), {
          headers: { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" },
        });
      },
    },
    "/level": {
      GET: async (req) => {
        return Response.redirect("/level/1", 302);
      },
    },
    "/level/:level": {
      GET: async (req) => {
        return renderHtmlFile("./public/game.html");
      },
    },
    "/levels": {
      GET: async (req) => {
        return renderHtmlFile("./public/levels.html");
      },
    },
    "/players": {
      GET: async (req) => {
        return renderHtmlFile("./public/players.html");
      },
    },
    "/api/players": {
      POST: async (req) => {
        try {
          runtimeMetrics.playerFetches++;
          const body = await req.json() as { urls: string[] };
          const urls = body.urls || [];
          const apiKey = getYouTubeApiKey();

          let allPlayers: any[] = [];
          for (const url of urls) {
            try {
              const found = await resolveYouTubeInput(url, apiKey);
              allPlayers.push(...found);
            } catch (e) {
              console.error("Failed to fetch for url", url, e);
            }
          }

          // Deduplicate identical entries (same author and same comment text),
          // preserving multiple distinct comments by the same author.
          const seen = new Set();
          const uniquePlayers = allPlayers.filter(p => {
            const key = `${p.youtube_id ? `id:${p.youtube_id}` : `name:${p.username}`}:${p.comment_text || p.message || ""}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });

          return Response.json({ players: uniquePlayers });
        } catch (e) {
          return Response.json({ error: "Failed to fetch players" }, { status: 500 });
        }
      },
      GET: async (req) => {
        runtimeMetrics.playerFetches++;
        // SSE stream: resolves each URL and pushes progress events
        const url = new URL(req.url);
        const urls = url.searchParams.getAll("urls").filter(Boolean);
        const apiKey = getYouTubeApiKey();

        const encode = (event: string, data: unknown) =>
          `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            (async () => {
              try {
                let allPlayers: any[] = [];
                const dedupe = () => {
                  const seen = new Set();
                  return allPlayers.filter(p => {
                    const key = `${p.youtube_id ? `id:${p.youtube_id}` : `name:${p.username}`}:${p.comment_text || p.message || ""}`;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                  });
                };
                for (let i = 0; i < urls.length; i++) {
                  const u = urls[i];
                  let found: any[] = [];
                  let error: string | null = null;
                  try {
                    found = await resolveYouTubeInput(u, apiKey);
                    allPlayers.push(...found);
                  } catch (e: any) {
                    error = e?.message || String(e);
                    console.error("Failed to fetch for url", u, e);
                  }
                  controller.enqueue(encoder.encode(encode("player", {
                    url: u,
                    index: i + 1,
                    total: urls.length,
                    found,
                    players: dedupe(),
                    error,
                  })));
                }
                controller.enqueue(encoder.encode(encode("done", {
                  players: dedupe(),
                  total: urls.length,
                })));
                controller.close();
              } catch (e) {
                console.error("SSE stream error", e);
                controller.enqueue(encoder.encode(encode("stream-error", { message: String(e) })));
                controller.close();
              }
            })();
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
          },
        });
      },
    },
    "/api/auth/me": {
      GET: async (req) => {
        const user = getSessionUser(req);
        return Response.json({
          authenticated: !!user,
          user: user ? { id: user.id, name: user.name } : null,
        });
      },
    },
    "/api/auth/name": {
      POST: async (req) => {
        const user = getSessionUser(req);
        if (!user) return Response.json({ error: "Sign in with a passkey first" }, { status: 401 });
        try {
          const body = await req.json() as { name?: string };
          const name = String(body.name || "").trim();
          if (!name) return Response.json({ error: "Name is required" }, { status: 400 });
          if (name.length > 60) return Response.json({ error: "Name must be 60 characters or fewer" }, { status: 400 });
          getDb().run("UPDATE users SET name = ? WHERE id = ?", [name, user.id]);
          return Response.json({ success: true, user: { id: user.id, name } });
        } catch (e) {
          return Response.json({ error: "Failed to save name" }, { status: 400 });
        }
      },
    },
    "/api/auth/register/begin": {
      POST: async (req) => {
        pruneAuthFlows();
        const ctx = getWebAuthnContext(req);
        const db = getDb();
        const user = getSessionUser(req);
        let body: { name?: string } = {};
        try { body = await req.json() as { name?: string }; } catch {}
        const requestedName = String(body?.name || "").trim();
        if (!user) {
          if (!requestedName) return Response.json({ error: "Display name is required" }, { status: 400 });
          if (requestedName.length > 60) return Response.json({ error: "Name must be 60 characters or fewer" }, { status: 400 });
        }
        let userId: number | undefined;
        let userHandle: string;
        let credentialName: string;
        let pendingName: string | undefined;
        let excludeCredentials: any[] = [];
        if (user) {
          userId = user.id;
          const existing = db.query("SELECT webauthn_user_id FROM users WHERE id = ?").get(user.id) as { webauthn_user_id: string | null } | null;
          userHandle = existing?.webauthn_user_id || bytesToBase64Url(randomBytes(16));
          if (!existing?.webauthn_user_id) {
            db.run("UPDATE users SET webauthn_user_id = ? WHERE id = ?", [userHandle, user.id]);
          }
          credentialName = user.name || `player-${user.id}`;
          const creds = db.query("SELECT credential_id, transports FROM passkeys WHERE user_id = ?").all(user.id) as { credential_id: string; transports: string | null }[];
          excludeCredentials = creds.map(c => ({
            id: c.credential_id,
            type: "public-key",
            transports: parseTransports(c.transports),
          }));
        } else {
          pendingName = requestedName;
          userHandle = bytesToBase64Url(randomBytes(16));
          credentialName = requestedName;
        }
        const challenge = bytesToBase64Url(randomBytes(32));
        const flowId = randomBytes(18).toString("base64url");
        authFlows.set(flowId, {
          kind: "register",
          challenge,
          expiresAt: Date.now() + CHALLENGE_TTL_MS,
          origin: ctx.origin,
          rpID: ctx.rpID,
          userId,
          userHandle,
          pendingName,
        });
        return Response.json({
          flowId,
          options: {
            challenge,
            rp: { name: ctx.rpName, id: ctx.rpID },
            user: { id: userHandle, name: credentialName, displayName: credentialName },
            pubKeyCredParams: [
              { type: "public-key", alg: -7 },
              { type: "public-key", alg: -257 },
            ],
            timeout: 60000,
            attestation: "none",
            authenticatorSelection: {
              residentKey: "preferred",
              userVerification: "preferred",
            },
            excludeCredentials,
          },
        });
      },
    },
    "/api/auth/register/finish": {
      POST: async (req) => {
        try {
          const body = await req.json() as any;
          const flow = authFlows.get(String(body?.flowId || ""));
          if (!flow || flow.kind !== "register" || flow.expiresAt <= Date.now()) {
            return Response.json({ error: "Registration challenge expired; try again" }, { status: 400 });
          }
          authFlows.delete(String(body.flowId));
          const clientDataBytes = base64UrlToBytes(body?.response?.clientDataJSON || "");
          const clientData = parseClientData(clientDataBytes);
          if (clientData.type !== "webauthn.create") throw new Error("Unexpected client data type");
          if (clientData.challenge !== flow.challenge) throw new Error("Challenge mismatch");
          if (clientData.origin !== flow.origin) throw new Error("Origin mismatch");
          const att = parseAttestationObject(base64UrlToBytes(body?.response?.attestationObject || ""));
          const auth = parseAuthenticatorData(att.authData);
          const expectedRpIdHash = sha256Bytes(new TextEncoder().encode(flow.rpID));
          if (!bytesEqual(auth.rpIdHash, expectedRpIdHash)) throw new Error("RP ID mismatch");
          if ((auth.flags & 0x01) === 0) throw new Error("User presence required");
          if (!auth.credentialId || !auth.credentialPublicKey) throw new Error("Missing credential data");
          const credId = bytesToBase64Url(auth.credentialId);
          if (body?.rawId && body.rawId !== credId) throw new Error("Credential ID mismatch");
          const { jwk, alg } = cosePublicKeyToJwk(auth.credentialPublicKey);
          const db = getDb();
          const existingCred = db.query("SELECT id FROM passkeys WHERE credential_id = ?").get(credId);
          if (existingCred) return Response.json({ error: "This passkey is already registered" }, { status: 409 });
          let userId = flow.userId;
          if (!userId) {
            const displayName = String(flow.pendingName || "").trim();
            if (!displayName) throw new Error("Display name is required");
            const inserted = db.run("INSERT INTO users (name, webauthn_user_id) VALUES (?, ?)", [
              displayName,
              flow.userHandle || bytesToBase64Url(randomBytes(16)),
            ]);
            userId = Number(inserted.lastInsertRowid);
          } else {
            const row = db.query("SELECT id, webauthn_user_id FROM users WHERE id = ?").get(userId) as { id: number; webauthn_user_id: string | null } | null;
            if (!row) return Response.json({ error: "User not found" }, { status: 404 });
            if (!row.webauthn_user_id && flow.userHandle) {
              db.run("UPDATE users SET webauthn_user_id = ? WHERE id = ?", [flow.userHandle, userId]);
            }
          }
          const transports = parseTransports(body?.transports ?? body?.response?.transports);
          db.run("INSERT INTO passkeys (user_id, credential_id, public_key, alg, counter, transports) VALUES (?, ?, ?, ?, ?, ?)", [
            userId,
            credId,
            JSON.stringify(jwk),
            alg,
            auth.signCount || 0,
            JSON.stringify(transports),
          ]);
          runtimeMetrics.authRegistrations++;
          const user = db.query("SELECT id, name FROM users WHERE id = ?").get(userId) as { id: number; name: string };
          const session = createSession(user.id, req);
          return jsonWithCookie({ verified: true, user }, session.cookie);
        } catch (e: any) {
          console.error("Passkey registration failed", e);
          return Response.json({ error: e?.message || "Passkey registration failed" }, { status: 400 });
        }
      },
    },
    "/api/auth/login/begin": {
      POST: async (req) => {
        pruneAuthFlows();
        const ctx = getWebAuthnContext(req);
        const challenge = bytesToBase64Url(randomBytes(32));
        const flowId = randomBytes(18).toString("base64url");
        authFlows.set(flowId, {
          kind: "login",
          challenge,
          expiresAt: Date.now() + CHALLENGE_TTL_MS,
          origin: ctx.origin,
          rpID: ctx.rpID,
        });
        return Response.json({
          flowId,
          options: {
            challenge,
            rpId: ctx.rpID,
            timeout: 60000,
            userVerification: "preferred",
            allowCredentials: [],
          },
        });
      },
    },
    "/api/auth/login/finish": {
      POST: async (req) => {
        try {
          const body = await req.json() as any;
          const flow = authFlows.get(String(body?.flowId || ""));
          if (!flow || flow.kind !== "login" || flow.expiresAt <= Date.now()) {
            return Response.json({ error: "Sign-in challenge expired; try again" }, { status: 400 });
          }
          authFlows.delete(String(body.flowId));
          const clientDataBytes = base64UrlToBytes(body?.response?.clientDataJSON || "");
          const clientData = parseClientData(clientDataBytes);
          if (clientData.type !== "webauthn.get") throw new Error("Unexpected client data type");
          if (clientData.challenge !== flow.challenge) throw new Error("Challenge mismatch");
          if (clientData.origin !== flow.origin) throw new Error("Origin mismatch");
          const db = getDb();
          const credId = String(body?.rawId || body?.id || "");
          const byRaw = db.query(`
            SELECT p.*, u.name AS user_name
            FROM passkeys p JOIN users u ON u.id = p.user_id
            WHERE p.credential_id = ?
          `).get(credId) as any;
          let cred = byRaw;
          if (!cred && body?.id && body.id !== credId) {
            cred = db.query(`
              SELECT p.*, u.name AS user_name
              FROM passkeys p JOIN users u ON u.id = p.user_id
              WHERE p.credential_id = ?
            `).get(String(body.id)) as any;
          }
          if (!cred) return Response.json({ error: "Passkey not recognized" }, { status: 401 });
          const authDataBytes = base64UrlToBytes(body?.response?.authenticatorData || "");
          const auth = parseAuthenticatorData(authDataBytes);
          const expectedRpIdHash = sha256Bytes(new TextEncoder().encode(flow.rpID));
          if (!bytesEqual(auth.rpIdHash, expectedRpIdHash)) throw new Error("RP ID mismatch");
          if ((auth.flags & 0x01) === 0) throw new Error("User presence required");
          const clientHash = sha256Bytes(clientDataBytes);
          const signedData = new Uint8Array(authDataBytes.length + clientHash.length);
          signedData.set(authDataBytes, 0);
          signedData.set(clientHash, authDataBytes.length);
          const signature = base64UrlToBytes(body?.response?.signature || "");
          const jwk = JSON.parse(cred.public_key);
          if (!verifyAssertionSignature(Number(cred.alg), jwk, signedData, signature)) {
            return Response.json({ error: "Passkey signature verification failed" }, { status: 401 });
          }
          const oldCounter = Number(cred.counter) || 0;
          if (oldCounter > 0 && auth.signCount > 0 && auth.signCount <= oldCounter) {
            return Response.json({ error: "Passkey counter check failed" }, { status: 401 });
          }
          if (auth.signCount > 0) {
            db.run("UPDATE passkeys SET counter = ? WHERE id = ?", [auth.signCount, cred.id]);
          }
          runtimeMetrics.authLogins++;
          const user = { id: Number(cred.user_id), name: String(cred.user_name || "") };
          const session = createSession(user.id, req);
          return jsonWithCookie({ verified: true, user }, session.cookie);
        } catch (e: any) {
          console.error("Passkey sign-in failed", e);
          return Response.json({ error: e?.message || "Passkey sign-in failed" }, { status: 401 });
        }
      },
    },
    "/api/auth/logout": {
      POST: async (req) => {
        const token = parseCookies(req)[SESSION_COOKIE];
        if (token) {
          getDb().run("DELETE FROM sessions WHERE token_hash = ?", [hashSessionToken(token)]);
        }
        return jsonWithCookie({ success: true }, buildSessionCookie("", req, 0));
      },
    },
    "/api/skybox": {
      POST: async (req) => {
        try {
          const form = await req.formData();
          const file = form.get("file");
          if (!file || typeof file === "string") {
            return Response.json({ error: "Missing file field" }, { status: 400 });
          }
          if (!file.type || !file.type.startsWith("image/")) {
            return Response.json({ error: "File must be an image" }, { status: 400 });
          }
          const MAX_SIZE = 25 * 1024 * 1024;
          if (file.size > MAX_SIZE) {
            return Response.json({ error: "Image is too large (max 25MB)" }, { status: 413 });
          }
          const data = new Uint8Array(await file.arrayBuffer());
          const extByType: Record<string, string> = {
            "image/png": "png",
            "image/jpeg": "jpg",
            "image/webp": "webp",
            "image/gif": "gif",
            "image/avif": "avif",
          };
          const ext = extByType[file.type] || "img";
          const key = `skyboxes/${randomUUID()}.${ext}`;
          const cfg = getS3Config();
          const s3 = getS3Client();
          await s3.write(key, data, { type: file.type });
          const url = cfg.publicUrl
            ? `${cfg.publicUrl.replace(/\/+$/, "")}/${key}`
            : `/api/skybox?key=${encodeURIComponent(key)}`;
          runtimeMetrics.skyboxUploads++;
          return Response.json({ url, key });
        } catch (e: any) {
          console.error("Skybox upload failed", e);
          return Response.json({ error: e?.message || "Skybox upload failed" }, { status: 500 });
        }
      },
      GET: async (req) => {
        try {
          const key = new URL(req.url).searchParams.get("key") || "";
          if (!key.startsWith("skyboxes/") || key.includes("..")) {
            return new Response("Invalid skybox key", { status: 400 });
          }
          const s3 = getS3Client();
          const body = await s3.file(key).arrayBuffer();
          return new Response(body, {
            headers: {
              "Content-Type": skyboxContentType(key),
              "Cache-Control": "public, max-age=31536000, immutable",
            },
          });
        } catch (e: any) {
          console.error("Skybox fetch failed", e);
          return new Response("Skybox unavailable", { status: 502 });
        }
      },
    },
    "/api/avatar": {
      GET: async (req) => {
        try {
          const rawUrl = new URL(req.url).searchParams.get("url");
          const url = parseAvatarUrl(rawUrl);
          if (!url) return new Response("Invalid avatar URL", { status: 400 });
          const hash = createHash("sha256").update(url.toString()).digest("hex");
          const cachePath = `${AVATAR_CACHE_DIR}/${hash}`;
          const { body, contentType } = await loadAvatar(url, cachePath, `${cachePath}.type`);
          return new Response(body, {
            headers: {
              "Content-Type": contentType,
              "Cache-Control": "public, max-age=604800",
            },
          });
        } catch (e) {
          console.error("Failed to load avatar", e);
          return new Response("Avatar unavailable", { status: 502 });
        }
      },
    },
    "/api/config": {
      GET: async (req) => {
        const hasKey = !!getYouTubeApiKey();
        return Response.json({ hasApiKey: hasKey });
      },
      POST: async (req) => {
        try {
          const body = await req.json();
          return Response.json({ success: true });
        } catch (e) {
          return Response.json({ error: "Failed to save config" }, { status: 500 });
        }
      },
    },
    "/api/levels": {
      GET: async (req) => {
        const levels = getDb().query(`
          SELECT l.id, l.name, l.created_at, COALESCE(u.name, '') AS creator_name
          FROM levels l
          LEFT JOIN users u ON u.id = l.user_id
          ORDER BY l.id ASC
        `).all() as { id: number; name: string; created_at: string; creator_name: string }[];
        return Response.json({
          levels: levels.map(l => ({
            id: l.id,
            name: l.name,
            createdAt: l.created_at,
            creatorName: l.creator_name || "Marbles 3D",
          })),
        });
      },
      POST: async (req) => {
        const user = getSessionUser(req);
        if (!user) {
          return Response.json({ error: "Sign in with a passkey to create levels" }, { status: 401 });
        }
        try {
          const db = getDb();
          const inserted = db.run("INSERT INTO levels (name, config, user_id) VALUES (?, ?, ?)", [
            "",
            JSON.stringify({}),
            user.id,
          ]);
          const id = Number(inserted.lastInsertRowid);
          const name = `Level ${id}`;
          db.run("UPDATE levels SET name = ?, config = ? WHERE id = ?", [name, JSON.stringify({ level: id }), id]);
          runtimeMetrics.levelCreates++;
          return Response.json({ level: { id, name, creatorName: user.name || `Player ${user.id}` } });
        } catch (e) {
          return Response.json({ error: "Failed to create level" }, { status: 500 });
        }
      },
    },
    "/api/level/:id/fork": {
      POST: async (req) => {
        const user = getSessionUser(req);
        if (!user) {
          return Response.json({ error: "Sign in with a passkey to fork levels" }, { status: 401 });
        }
        try {
          const sourceId = Number(req.params.id);
          const db = getDb();
          const source = db.query("SELECT id, config FROM levels WHERE id = ?").get(sourceId) as { id: number; config: string } | null;
          if (!source) return Response.json({ error: "Not found" }, { status: 404 });
          let cfg: any = {};
          try { cfg = JSON.parse(source.config || "{}"); } catch { cfg = {}; }
          if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) cfg = {};
          const inserted = db.run("INSERT INTO levels (name, config, user_id) VALUES (?, ?, ?)", [
            "",
            JSON.stringify(cfg),
            user.id,
          ]);
          const id = Number(inserted.lastInsertRowid);
          cfg = { ...cfg, level: id };
          const name = `Level ${id}`;
          db.run("UPDATE levels SET name = ?, config = ? WHERE id = ?", [name, JSON.stringify(cfg), id]);
          runtimeMetrics.levelForks++;
          runtimeMetrics.levelCreates++;
          return Response.json({
            level: {
              id,
              name,
              creatorName: user.name || `Player ${user.id}`,
              forkedFrom: sourceId,
            },
          });
        } catch (e) {
          return Response.json({ error: "Failed to fork level" }, { status: 500 });
        }
      },
    },
    "/api/level/:id": {
      GET: async (req) => {
        const id = Number(req.params.id);
        const row = getDb().query(`
          SELECT l.id, l.name, l.config, l.user_id, u.name AS creator_name
          FROM levels l
          LEFT JOIN users u ON u.id = l.user_id
          WHERE l.id = ?
        `).get(id) as { id: number; name: string; config: string; user_id: number | null; creator_name: string | null } | null;
        if (!row) return Response.json({ error: "Not found" }, { status: 404 });
        const user = getSessionUser(req);
        const canEdit = !!user && row.user_id != null && Number(row.user_id) === Number(user.id);
        let config = {};
        try { config = JSON.parse(row.config || "{}"); } catch {}
        return Response.json({
          level: {
            id: row.id,
            name: row.name,
            config,
            creatorName: row.creator_name || "Marbles 3D",
            canEdit,
          },
        });
      },
      POST: async (req) => {
        const user = getSessionUser(req);
        if (!user) {
          return Response.json({ error: "Sign in with a passkey to edit levels" }, { status: 401 });
        }
        try {
          const id = Number(req.params.id);
          const db = getDb();
          const row = db.query("SELECT id, user_id FROM levels WHERE id = ?").get(id) as { id: number; user_id: number | null } | null;
          if (!row) return Response.json({ error: "Not found" }, { status: 404 });
          if (row.user_id == null || Number(row.user_id) !== Number(user.id)) {
            return Response.json({ error: "You can only edit your own levels; fork this level to make an editable copy" }, { status: 403 });
          }
          const body = await req.json() as { config: any };
          db.run("UPDATE levels SET config = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP, save_count = COALESCE(save_count, 0) + 1 WHERE id = ?", [
            JSON.stringify(body.config || {}),
            user.id,
            id,
          ]);
          runtimeMetrics.levelSaves++;
          return Response.json({ success: true });
        } catch (e) {
          return Response.json({ error: "Failed to save level" }, { status: 500 });
        }
      },
    },
    "/api/settings": {
      GET: async (req) => {
        const rows = getDb().query("SELECT key, value FROM settings").all() as { key: string; value: string }[];
        const settings: Record<string, string> = {};
        rows.forEach(r => { settings[r.key] = r.value; });
        return Response.json({ settings });
      },
      POST: async (req) => {
        try {
          const body = await req.json() as { settings: Record<string, string> };
          for (const key in body.settings) {
            getDb().run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, String(body.settings[key])]);
          }
          return Response.json({ success: true });
        } catch (e) {
          return Response.json({ error: "Failed to save settings" }, { status: 500 });
        }
      },
    },
  },
  async fetch(req) {
    const url = new URL(req.url);
    try {
      if (url.pathname.endsWith(".js") || url.pathname.endsWith(".css") || url.pathname.endsWith(".png") || url.pathname.endsWith(".jpg") || url.pathname.endsWith(".mp3") || url.pathname.endsWith(".ico") || url.pathname.endsWith(".ttf") || url.pathname.endsWith(".woff2")) {
        const file = Bun.file("./public" + url.pathname);
        if (await file.exists()) {
          return new Response(file);
        }
      }
    } catch (e) {}
    return new Response("Not Found", { status: 404 });
  },
});

console.log(`Server running at http://localhost:${server.port}`);

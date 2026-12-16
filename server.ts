import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { getDb, initDB } from "./db";
import {
  resolveYouTubeInput,
  parseAvatarUrl,
} from "./lib/youtube";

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

const server = Bun.serve({
  port: 3000,
  routes: {
    "/": {
      GET: async (req) => {
        return new Response(Bun.file("./public/index.html"));
      },
    },
    "/settings": {
      GET: async (req) => {
        return new Response(Bun.file("./public/config.html"));
      },
    },
    "/level": {
      GET: async (req) => {
        return Response.redirect("/level/1", 302);
      },
    },
    "/level/:level": {
      GET: async (req) => {
        return new Response(Bun.file("./public/game.html"));
      },
    },
    "/levels": {
      GET: async (req) => {
        return new Response(Bun.file("./public/levels.html"));
      },
    },
    "/players": {
      GET: async (req) => {
        return new Response(Bun.file("./public/players.html"));
      },
    },
    "/api/players": {
      POST: async (req) => {
        try {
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
        const levels = getDb().query("SELECT id, name FROM levels").all();
        return Response.json({ levels });
      },
      POST: async (req) => {
        try {
          const row = getDb().query("SELECT MAX(id) as maxId FROM levels").get() as { maxId: number | null };
          const id = (row.maxId || 0) + 1;
          const name = `Level ${id}`;
          getDb().run("INSERT INTO levels (id, name, config) VALUES (?, ?, ?)", [id, name, JSON.stringify({ level: id })]);
          return Response.json({ level: { id, name } });
        } catch (e) {
          return Response.json({ error: "Failed to create level" }, { status: 500 });
        }
      },
    },
    "/api/level/:id": {
      GET: async (req) => {
        const id = Number(req.params.id);
        const row = getDb().query("SELECT id, name, config FROM levels WHERE id = ?").get(id) as { id: number; name: string; config: string } | null;
        if (!row) return Response.json({ error: "Not found" }, { status: 404 });
        let config = {};
        try { config = JSON.parse(row.config || "{}"); } catch {}
        return Response.json({ level: { id: row.id, name: row.name, config } });
      },
      POST: async (req) => {
        try {
          const id = Number(req.params.id);
          const body = await req.json() as { config: any };
          getDb().run("UPDATE levels SET config = ? WHERE id = ?", [JSON.stringify(body.config || {}), id]);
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

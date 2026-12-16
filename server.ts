import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { getDb, initDB } from "./db";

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

function cleanCommentText(raw: string): string {
  return (raw || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

function parseUrl(raw: string): URL | null {
  const s = (raw || "").trim();
  if (!s) return null;
  try { return new URL(s); } catch {}
  try { return new URL("https://" + s.replace(/^\/+/, "")); } catch {}
  return null;
}

function extractChannelHandle(u: URL): string | null {
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts[0] && parts[0].startsWith("@")) return parts[0].slice(1);
  return null;
}

function extractVideoId(u: URL): string | null {
  const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
  if (host === "youtu.be") return u.pathname.split("/").filter(Boolean)[0] || null;
  if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const v = u.searchParams.get("v");
    if (v) return v;
    const parts = u.pathname.split("/").filter(Boolean);
    if (["shorts", "embed", "live", "v"].includes(parts[0])) return parts[1] || null;
  }
  return null;
}

function parseAvatarUrl(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    if (
      host === "yt3.googleusercontent.com" ||
      host.endsWith(".googleusercontent.com") ||
      host.endsWith(".ggpht.com") ||
      host.endsWith(".ytimg.com")
    ) {
      return url;
    }
  } catch {}
  return null;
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
          const apiKey = process.env.YOUTUBE_API_KEY || Bun.env.YOUTUBE_API_KEY;
          
          const players: any[] = [];
          
          for (const url of urls) {
            try {
              const parsed = parseUrl(url);
              const handle = parsed ? extractChannelHandle(parsed) : null;
              const videoId = parsed ? extractVideoId(parsed) : null;

              if (handle) {
                const res = await fetch(`https://www.googleapis.com/youtube/v3/channels?part=snippet&forHandle=${handle}&key=${apiKey}`);
                const data = await res.json();
                if (data.items && data.items.length > 0) {
                  const ch = data.items[0];
                  players.push({
                    username: ch.snippet.title,
                    avatar_url: ch.snippet.thumbnails?.default?.url || ch.snippet.thumbnails?.medium?.url,
                    comment_text: "",
                    message: "",
                    source_url: url,
                    youtube_id: ch.id
                  });
                }
              } else if (videoId) {
                // Only commenters become players. The video's channel owner is
                // not added automatically; they appear only if they commented.
                try {
                  const cRes = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${videoId}&maxResults=100&textFormat=plainText&key=${apiKey}`);
                  const cData = await cRes.json();
                  if (cData.items) {
                    for (const item of cData.items) {
                      const c = item.snippet.topLevelComment.snippet;
                      const message = cleanCommentText(c.textDisplay);
                      players.push({
                        username: c.authorDisplayName,
                        avatar_url: c.authorProfileImageUrl,
                        comment_text: c.textDisplay,
                        message,
                        source_url: url,
                        youtube_id: c.authorChannelId?.value
                      });
                    }
                  }
                } catch {}
              }
            } catch (e) {
              console.error("Failed to fetch for url", url, e);
            }
          }
          
          // Deduplicate by youtube_id (preferred) then username
          const seen = new Set();
          const uniquePlayers = players.filter(p => {
            const key = p.youtube_id ? `id:${p.youtube_id}` : `name:${p.username}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          
          return Response.json({ players: uniquePlayers });
        } catch (e) {
          return Response.json({ error: "Failed to fetch players" }, { status: 500 });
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
        return Response.json({ hasApiKey: false });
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

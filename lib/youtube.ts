// Pure YouTube input parsing helpers. Extracted from server.ts so they can be unit-tested.

export type ChannelHandleRef = { type: "handle"; handle: string };
export type ChannelIdRef = { type: "channelId"; channelId: string };
export type VideoRef = { type: "video"; videoId: string };
export type ParsedYouTubeInput = ChannelHandleRef | ChannelIdRef | VideoRef | null;

export function cleanCommentText(raw: string): string {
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

// A YouTube channel ID looks like "UC" followed by 22 URL-safe chars.
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

export function parseUrl(raw: string): URL | null {
  const s = (raw || "").trim();
  if (!s) return null;
  // Handle @username shorthand for YouTube channels
  if (s.startsWith("@")) {
    try { return new URL("https://www.youtube.com/" + s); } catch {}
  }
  try { return new URL(s); } catch {}
  try { return new URL("https://" + s.replace(/^\/+/, "")); } catch {}
  return null;
}

export function extractChannelHandle(u: URL): string | null {
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts[0] && parts[0].startsWith("@")) return parts[0].slice(1);
  return null;
}

export function extractChannelId(u: URL): string | null {
  const parts = u.pathname.split("/").filter(Boolean);
  // https://www.youtube.com/channel/UCxxxxxxxxxxxxxxxxxxxxxx
  if (parts[0] === "channel" && parts[1] && CHANNEL_ID_RE.test(parts[1])) {
    return parts[1];
  }
  return null;
}

export function extractVideoId(u: URL): string | null {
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

/**
 * Classify a user-supplied YouTube reference.
 * Accepts:
 *  - "@handle"
 *  - "https://www.youtube.com/@handle"
 *  - "https://www.youtube.com/channel/UC..."
 *  - bare channel id "UCxxxxxxxxxxxxxxxxxxxxxx"
 *  - video URLs (watch?v=, youtu.be/..., /shorts/..., /embed/..., /live/...)
 */
export function parseYouTubeInput(raw: string): ParsedYouTubeInput {
  const s = (raw || "").trim();
  if (!s) return null;

  // Bare channel ID
  if (CHANNEL_ID_RE.test(s)) {
    return { type: "channelId", channelId: s };
  }

  const u = parseUrl(s);
  if (!u) return null;

  const handle = extractChannelHandle(u);
  if (handle) return { type: "handle", handle };

  const channelId = extractChannelId(u);
  if (channelId) return { type: "channelId", channelId };

  const videoId = extractVideoId(u);
  if (videoId) return { type: "video", videoId };

  return null;
}

export function parseAvatarUrl(raw: string | null): URL | null {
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

export interface PlayerRecord {
  username: string;
  avatar_url: string | undefined;
  comment_text: string;
  message: string;
  source_url: string;
  youtube_id: string | undefined;
}

const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

export function decodeHtmlEntities(s: string): string {
  return (s || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

export function cleanDisplayName(raw: string): string {
  return decodeHtmlEntities(String(raw || "")).trim().replace(/^@+/, "").trim();
}

// Resolve comment authors that YouTube reports only as "@handle" to their
// channel display name using the public channel page.
async function resolveDisplayNamesForPlayers(
  players: PlayerRecord[],
  fetchImpl: typeof fetch
): Promise<PlayerRecord[]> {
  const cache = new Map<string, string>();
  for (const player of players) {
    const current = String(player.username || "");
    if (!current.startsWith("@")) continue;
    const key = player.youtube_id || current.toLowerCase();
    let resolved = cache.get(key);
    if (!resolved) {
      try {
        const url = player.youtube_id
          ? `https://www.youtube.com/channel/${encodeURIComponent(player.youtube_id)}`
          : `https://www.youtube.com/@${encodeURIComponent(current.replace(/^@+/, ""))}`;
        const res = await fetchImpl(url, {
          headers: {
            "User-Agent": BROWSER_UA,
            "Accept-Language": "en-US,en;q=0.9",
          },
        });
        if (res.ok) {
          const html = await res.text();
          const parsed = parseChannelPage(html, "");
          if (parsed && parsed.username) resolved = parsed.username;
        }
      } catch {}
      if (!resolved) resolved = cleanDisplayName(current);
      cache.set(key, resolved);
    }
    player.username = resolved;
  }
  return players;
}

// Parse a public YouTube channel page into a player record.
// Used as a fallback when the YouTube Data API key is missing/invalid/quota-limited.
export function parseChannelPage(html: string, sourceUrl: string, fallbackChannelId?: string): PlayerRecord | null {
  if (!html) return null;
  const titleMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:title["']/i) ||
    html.match(/<title>([^<]*?)(?:\s*-\s*YouTube)?<\/title>/i);
  const imageMatch =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:image["']/i);
  const idMatch =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']https:\/\/www\.youtube\.com\/channel\/([^"'/?]+)["']/i) ||
    html.match(/<meta[^>]+itemprop=["']channelId["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/);

  const username = titleMatch ? cleanDisplayName(titleMatch[1]) : "";
  if (!username) return null;
  const avatarUrl = imageMatch ? decodeHtmlEntities(imageMatch[1]).trim() : undefined;
  const channelId = idMatch ? idMatch[1] : fallbackChannelId;
  return {
    username,
    avatar_url: avatarUrl,
    comment_text: "",
    message: "",
    source_url: sourceUrl,
    youtube_id: channelId,
  };
}

async function resolveChannelViaPage(
  parsed: ChannelHandleRef | ChannelIdRef,
  sourceUrl: string,
  fetchImpl: typeof fetch
): Promise<PlayerRecord[]> {
  const pageUrl = parsed.type === "handle"
    ? `https://www.youtube.com/@${encodeURIComponent(parsed.handle)}`
    : `https://www.youtube.com/channel/${encodeURIComponent(parsed.channelId)}`;
  const res = await fetchImpl(pageUrl, {
    headers: {
      "User-Agent": BROWSER_UA,
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  if (!res.ok) return [];
  const html = await res.text();
  const fallbackId = parsed.type === "channelId" ? parsed.channelId : undefined;
  const player = parseChannelPage(html, sourceUrl, fallbackId);
  return player ? [player] : [];
}

function findContinuationToken(root: unknown, predicate?: (token: string) => boolean): string | null {
  let found: string | null = null;
  const walk = (o: any) => {
    if (found || !o || typeof o !== "object") return;
    const token = o.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (typeof token === "string" && (!predicate || predicate(token))) {
      found = token;
      return;
    }
    for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(root);
  return found;
}

// Extract the first balanced JSON object following `marker` (e.g. "ytInitialData").
export function extractJsonObjectAfter(source: string, marker: string): string | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf("{", idx + marker.length);
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

export function decodeContinuationToken(token: string): string {
  try {
    const raw = decodeURIComponent(token);
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return globalThis.atob(padded);
  } catch {
    return "";
  }
}

// Extract comment author/content records from an innertube `next` response.
// Returns { players, nextToken }.
export function parseInnertubeComments(
  payload: any,
  sourceUrl: string
): { players: PlayerRecord[]; nextToken: string | null } {
  const players: PlayerRecord[] = [];
  const mutations = payload?.frameworkUpdates?.entityBatchUpdate?.mutations || [];
  for (const mutation of mutations) {
    const ce = mutation?.payload?.commentEntityPayload;
    if (!ce) continue;
    const username = ce.author?.displayName || "";
    if (!username) continue;
    const content = ce.properties?.content?.content || "";
    players.push({
      username,
      avatar_url: ce.author?.avatarThumbnailUrl || undefined,
      comment_text: content,
      message: cleanCommentText(content),
      source_url: sourceUrl,
      youtube_id: ce.author?.channelId || undefined,
    });
  }
  return { players, nextToken: findContinuationToken(payload) };
}

const MAX_COMMENT_PAGES = 10;
const MAX_COMMENTS = 100;

// Fallback for video comments when the Data API key is missing/invalid:
// uses YouTube's public innertube endpoint with the web client key embedded in the watch page.
async function resolveVideoCommentsViaPage(
  videoId: string,
  sourceUrl: string,
  fetchImpl: typeof fetch
): Promise<PlayerRecord[]> {
  const headers = {
    "User-Agent": BROWSER_UA,
    "Accept-Language": "en-US,en;q=0.9",
  };

  // Fetch the watch page; occasionally YouTube serves a variant without comment
  // continuation data, so retry a couple of times before giving up.
  let apiKey = "";
  let clientVersion = "";
  let token: string | null = null;
  let lastReason = "";
  for (let attempt = 0; attempt < 3 && !token; attempt++) {
    const watchRes = await fetchImpl(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en&gl=US`, {
      headers: {
        ...headers,
        // Skip EU consent interstitial when present.
        "Cookie": "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg",
      },
    });
    if (!watchRes.ok) {
      lastReason = `YouTube watch page HTTP ${watchRes.status}`;
      continue;
    }
    const html = await watchRes.text();

    apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || "";
    clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || "";
    const initialJson = extractJsonObjectAfter(html, "ytInitialData");
    if (!apiKey || !clientVersion || !initialJson) {
      const consent = /consent\.youtube\.com|Before you continue to YouTube/i.test(html);
      lastReason = consent ? "YouTube consent page blocked watch page" : "YouTube watch page missing initial data";
      continue;
    }

    let initialData: any;
    try {
      initialData = JSON.parse(initialJson);
    } catch {
      lastReason = "YouTube watch page had invalid ytInitialData";
      continue;
    }

    token =
      findContinuationToken(initialData, t => decodeContinuationToken(t).includes("comments-section")) ||
      findContinuationToken(initialData);
    if (!token) {
      lastReason = "YouTube watch page missing comment continuation token";
    }
  }

  if (!token) {
    // No continuation token after retries: comments may be disabled, or page variant failed.
    if (lastReason) console.error(`[youtube] ${videoId}: ${lastReason}`);
    return [];
  }

  const players: PlayerRecord[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < MAX_COMMENT_PAGES && token && players.length < MAX_COMMENTS; page++) {
    const nextRes = await fetchImpl(`https://www.youtube.com/youtubei/v1/next?key=${apiKey}&prettyPrint=false`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        context: { client: { clientName: "WEB", clientVersion, hl: "en", gl: "US" } },
        continuation: token,
      }),
    });
    if (!nextRes.ok) throw new Error(`YouTube innertube HTTP ${nextRes.status}`);
    const data = await nextRes.json() as any;
    const parsed = parseInnertubeComments(data, sourceUrl);
    for (const player of parsed.players) {
      const key = `${player.youtube_id || player.username}:${player.comment_text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      players.push(player);
      if (players.length >= MAX_COMMENTS) break;
    }
    token = parsed.nextToken;
  }
  return resolveDisplayNamesForPlayers(players, fetchImpl);
}

// Resolve a single user-supplied YouTube reference (handle, channel id, or video) to player objects.
// `fetchImpl` is injectable so unit tests can substitute a fake YouTube API.
export async function resolveYouTubeInput(
  url: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<PlayerRecord[]> {
  const parsed = parseYouTubeInput(url);
  const players: PlayerRecord[] = [];
  if (!parsed) return players;

  if (parsed.type === "handle" || parsed.type === "channelId") {
    let apiError: Error | null = null;
    if (apiKey) {
      try {
        const query = parsed.type === "handle"
          ? `forHandle=${encodeURIComponent(parsed.handle)}`
          : `id=${encodeURIComponent(parsed.channelId)}`;
        const res = await fetchImpl(`https://www.googleapis.com/youtube/v3/channels?part=snippet&${query}&key=${apiKey}`);
        const data = await res.json() as any;
        if (data.error) {
          apiError = new Error(data.error.message || "YouTube API error");
        } else if (data.items && data.items.length > 0) {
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
      } catch (e: any) {
        apiError = e instanceof Error ? e : new Error(String(e));
      }
    }

    if (players.length > 0) return resolveDisplayNamesForPlayers(players, fetchImpl);

    // Fallback: public YouTube channel page (works without an API key)
    try {
      const scraped = await resolveChannelViaPage(parsed, url, fetchImpl);
      if (scraped.length > 0) return resolveDisplayNamesForPlayers(scraped, fetchImpl);
    } catch {
      // fall through to API error below if we had one
    }

    if (apiError) throw apiError;
    return players;
  } else if (parsed.type === "video") {
    let apiError: Error | null = null;
    if (apiKey) {
      try {
        const cRes = await fetchImpl(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${parsed.videoId}&maxResults=100&textFormat=plainText&key=${apiKey}`);
        const cData = await cRes.json() as any;
        if (cData.error) {
          apiError = new Error(cData.error.message || "YouTube API error");
        } else {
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
          return resolveDisplayNamesForPlayers(players, fetchImpl);
        }
      } catch (e: any) {
        apiError = e instanceof Error ? e : new Error(String(e));
      }
    }

    // Fallback: public innertube comments endpoint (works without an API key)
    let fallbackError: Error | null = null;
    try {
      const scraped = await resolveVideoCommentsViaPage(parsed.videoId, url, fetchImpl);
      if (scraped.length > 0) return resolveDisplayNamesForPlayers(scraped, fetchImpl);
    } catch (e: any) {
      fallbackError = e instanceof Error ? e : new Error(String(e));
    }

    if (apiError) throw apiError;
    if (fallbackError) throw fallbackError;
  }
  return players;
}

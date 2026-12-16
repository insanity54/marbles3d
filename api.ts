export async function handleApi(req: Request, url: URL) {
  const path = url.pathname;
  
  if (path === "/api/players" && req.method === "POST") {
    try {
      const body = await req.json();
      const urls = body.urls || [];
      
      // Mock implementation - in real scenario would call YouTube API
      const players = urls.map((url: string, i: number) => ({
        id: i,
        username: `Player${i + 1}`,
        avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${i}`,
        comment_text: "",
        source_url: url
      }));
      
      // Deduplicate by username
      const uniquePlayers = Array.from(
        new Map(players.map(p => [p.username, p])).values()
      );
      
      return Response.json({ players: uniquePlayers });
    } catch (e) {
      return Response.json({ error: "Failed to fetch players" }, { status: 500 });
    }
  }
  
  if (path === "/api/config" && req.method === "GET") {
    return Response.json({ hasApiKey: false });
  }
  
  if (path === "/api/config" && req.method === "POST") {
    try {
      const body = await req.json();
      return Response.json({ success: true });
    } catch (e) {
      return Response.json({ error: "Failed to save config" }, { status: 500 });
    }
  }
  
  return Response.json({ error: "Not Found" }, { status: 404 });
}

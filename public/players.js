// /players page client logic.
// Pure helpers are exported for unit tests; DOM wiring only runs in a browser.

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
}

export function avatarSrc(url) {
    const raw = String(url || '');
    if (!raw || raw.startsWith('/api/avatar?')) return raw;
    return '/api/avatar?url=' + encodeURIComponent(raw);
}

export function handlesText(players) {
    return (players || []).map(player => {
        const name = String(player.username || '').trim();
        if (!name) return '';
        return name.startsWith('@') ? name : '@' + name;
    }).filter(Boolean).join(' ');
}

export function playerKey(player) {
    const id = player.youtube_id ? `id:${player.youtube_id}` : `name:${player.username}`;
    const comment = player.comment_text || player.message || '';
    return comment ? `${id}:${comment}` : id;
}

export function dedupePlayers(players) {
    const seen = new Set();
    return (players || []).filter(p => {
        const key = playerKey(p);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

export function buildPlayersQuery(urls) {
    return (urls || []).map(u => `urls=${encodeURIComponent(u)}`).join('&');
}

export function parseLines(text) {
    return String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
}

export function mergePlayerEvent(previous, payload) {
    // Server's `players` field is cumulative and deduped; fall back to merging.
    const incoming = Array.isArray(payload.players)
        ? payload.players
        : [...(previous || []), ...(payload.found || [])];
    return dedupePlayers(incoming);
}

export function describePlayerEvent(payload) {
    const progress = payload.total ? `${payload.index}/${payload.total} ` : '';
    if (payload.error) {
        return `${progress}${payload.url} -- error: ${payload.error}`;
    }
    const count = Array.isArray(payload.found) ? payload.found.length : 0;
    return `${progress}${payload.url} -- ${count} player(s) found`;
}

export function parseSseChunk(buffer) {
    // Parses complete SSE blocks ("event: x\ndata: {...}\n\n") from a buffer.
    // Returns { events: [{event, data}], rest }.
    const events = [];
    let rest = buffer;
    let idx;
    while ((idx = rest.indexOf('\n\n')) !== -1) {
        const block = rest.slice(0, idx);
        rest = rest.slice(idx + 2);
        let event = 'message';
        let dataText = '';
        for (const line of block.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) dataText += line.slice(5).trim();
        }
        let data = null;
        if (dataText) {
            try { data = JSON.parse(dataText); } catch { data = null; }
        }
        events.push({ event, data });
    }
    return { events, rest };
}

export function initPlayersPage() {
    const list = document.getElementById('playerList');
    if (!list) return;

    function renderPlayers(players) {
        list.innerHTML = '';
        const handlesEl = document.getElementById('playerHandles');
        if (handlesEl) handlesEl.value = handlesText(players);
        (players || []).forEach(player => {
            const message = player.message || player.comment_text || '';
            const col = document.createElement('div');
            col.className = 'col-md-3';
            col.innerHTML = `
                <div class="card">
                    <img src="${escapeHtml(avatarSrc(player.avatar_url))}" class="card-img-top rounded-circle p-2">
                    <div class="card-body text-center">
                        <p class="card-text">${escapeHtml(player.username)}</p>
                        ${message ? `<p class="card-text small text-muted mb-0">${escapeHtml(message)}</p>` : ''}
                    </div>
                </div>
            `;
            list.appendChild(col);
        });
    }

    const stored = localStorage.getItem('players');
    if (stored) {
        try { renderPlayers(JSON.parse(stored)); } catch (e) {}
    }

    document.getElementById('fetchPlayers').addEventListener('click', () => {
        const urls = parseLines(document.getElementById('playerUrls').value);
        if (urls.length === 0) {
            alert('Please enter at least one URL');
            return;
        }

        const btn = document.getElementById('fetchPlayers');
        const spinner = document.getElementById('fetchSpinner');
        const status = document.getElementById('fetchStatus');
        const urlStatus = document.getElementById('urlStatus');
        btn.disabled = true;
        spinner.classList.remove('d-none');
        status.textContent = `Fetching 0/${urls.length}…`;
        urlStatus.textContent = '';

        const source = new EventSource(`/api/players?${buildPlayersQuery(urls)}`);
        let allPlayers = [];

        source.addEventListener('player', (event) => {
            let payload;
            try { payload = JSON.parse(event.data); } catch { return; }
            allPlayers = mergePlayerEvent(allPlayers, payload);
            renderPlayers(allPlayers);
            if (payload.total) status.textContent = `Fetching ${payload.index}/${payload.total}…`;
            if (urlStatus) urlStatus.textContent = describePlayerEvent(payload);
            try { localStorage.setItem('players', JSON.stringify(allPlayers)); } catch {}
        });

        source.addEventListener('done', (event) => {
            let payload = {};
            try { payload = JSON.parse(event.data); } catch {}
            allPlayers = Array.isArray(payload.players) ? dedupePlayers(payload.players) : allPlayers;
            renderPlayers(allPlayers);
            try { localStorage.setItem('players', JSON.stringify(allPlayers)); } catch {}
            btn.disabled = false;
            spinner.classList.add('d-none');
            status.textContent = `Done -- ${allPlayers.length} player(s)`;
            if (urlStatus) urlStatus.textContent = '';
            source.close();
        });

        source.addEventListener('stream-error', (event) => {
            let payload = {};
            try { payload = JSON.parse(event.data); } catch {}
            btn.disabled = false;
            spinner.classList.add('d-none');
            status.textContent = 'Error';
            if (urlStatus) urlStatus.textContent = payload.message || 'Stream error';
            source.close();
        });

        source.onerror = () => {
            // Fires on connection failure; when done was already received source is closed.
            if (btn.disabled) {
                btn.disabled = false;
                spinner.classList.add('d-none');
                status.textContent = 'Error';
                if (urlStatus) urlStatus.textContent = 'Connection failed';
            }
            source.close();
        };
    });

    document.getElementById('clearPlayers').addEventListener('click', () => {
        localStorage.removeItem('players');
        renderPlayers([]);
    });

    const handlesField = document.getElementById('playerHandles');
    if (handlesField) handlesField.addEventListener('focus', () => handlesField.select());
}

if (typeof document !== 'undefined') {
    initPlayersPage();
}

import { getAuthState } from "/auth.js";

const grid = document.getElementById("levelsGrid");
const authMessage = document.getElementById("authMessage");
const signedInMessage = document.getElementById("signedInMessage");
const newLevelBtn = document.getElementById("newLevelBtn");

function completedLevelIds() {
    try {
        const parsed = JSON.parse(localStorage.getItem("completedLevels") || "[]");
        return new Set((Array.isArray(parsed) ? parsed : []).map(Number));
    } catch (e) {
        return new Set();
    }
}

function renderLevels(levels) {
    const completed = completedLevelIds();
    const fragment = document.createDocumentFragment();
    (levels || []).forEach(level => {
        const btn = document.createElement("a");
        const isCompleted = completed.has(Number(level.id));
        btn.className = "level-tile" + (isCompleted ? " completed" : "");
        btn.href = "/level/" + encodeURIComponent(level.id);
        btn.textContent = String(level.id);
        btn.title = `Level ${level.id} -- ${level.creatorName || "Unknown"}${isCompleted ? " (completed)" : ""}`;
        btn.dataset.levelId = String(level.id);
        fragment.appendChild(btn);
    });
    grid.replaceChildren(fragment);
}

async function loadLevels() {
    try {
        const res = await fetch("/api/levels");
        const data = await res.json();
        renderLevels(data.levels || []);
    } catch (e) {
        grid.textContent = "Failed to load levels";
    }
}

async function loadAuthState() {
    try {
        const state = await getAuthState();
        if (state.authenticated && state.user) {
            authMessage.style.display = "none";
            newLevelBtn.style.display = "inline-block";
            const label = state.user.name || `Player ${state.user.id}`;
            signedInMessage.textContent = `Signed in as ${label}`;
        } else {
            authMessage.style.display = "";
            newLevelBtn.style.display = "none";
            signedInMessage.textContent = "";
        }
    } catch (e) {
        authMessage.style.display = "";
        newLevelBtn.style.display = "none";
    }
}

newLevelBtn.addEventListener("click", async () => {
    newLevelBtn.disabled = true;
    try {
        const res = await fetch("/api/levels", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
            window.location.href = "/settings#auth";
            return;
        }
        if (!res.ok || !data.level) throw new Error(data.error || "Failed to create level");
        window.location.href = "/level/" + data.level.id;
    } catch (e) {
        alert(e.message || "Failed to create level");
        newLevelBtn.disabled = false;
    }
});

Promise.all([loadLevels(), loadAuthState()]);

import { getAuthState, signInWithPasskey, saveDisplayName, logout } from "/auth.js";

const authStateEl = document.getElementById("authState");
const authStatusEl = document.getElementById("authStatus");
const signInBtn = document.getElementById("passkeySignInBtn");
const signOutBtn = document.getElementById("signOutBtn");
const displayNameInput = document.getElementById("displayName");
const saveNameBtn = document.getElementById("saveNameBtn");
const nameHint = document.getElementById("nameHint");
const nameStatus = document.getElementById("nameStatus");

let currentUser = null;

function renderAuthState(state) {
    currentUser = state && state.authenticated ? state.user : null;
    if (currentUser) {
        const label = currentUser.name || `Player ${currentUser.id}`;
        authStateEl.textContent = `Signed in as ${label}.`;
        signInBtn.style.display = "none";
        signOutBtn.style.display = "inline-block";
        displayNameInput.disabled = false;
        saveNameBtn.disabled = false;
        displayNameInput.value = currentUser.name || "";
        nameHint.textContent = "This name appears as the creator on your levels.";
    } else {
        authStateEl.textContent = "Not signed in. Sign in with a passkey or create one first.";
        signInBtn.style.display = "inline-block";
        signOutBtn.style.display = "none";
        displayNameInput.disabled = true;
        saveNameBtn.disabled = true;
        displayNameInput.value = "";
        nameHint.textContent = "Sign in with a passkey to set your name.";
    }
}

async function refreshAuthState() {
    try {
        const state = await getAuthState();
        renderAuthState(state);
    } catch (e) {
        authStateEl.textContent = "Could not check sign-in state.";
    }
}

signInBtn.addEventListener("click", async () => {
    signInBtn.disabled = true;
    authStatusEl.className = "small mt-2 text-info";
    authStatusEl.textContent = "Waiting for passkey prompt...";
    try {
        const result = await signInWithPasskey();
        authStatusEl.className = "small mt-2 text-success";
        authStatusEl.textContent = "Signed in.";
        renderAuthState({ authenticated: true, user: result.user });
    } catch (error) {
        authStatusEl.className = "small mt-2 text-danger";
        authStatusEl.textContent = error.message || "Passkey sign-in failed";
    } finally {
        signInBtn.disabled = false;
    }
});

signOutBtn.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    try {
        await logout();
        authStatusEl.className = "small mt-2 text-success";
        authStatusEl.textContent = "Signed out.";
        renderAuthState({ authenticated: false, user: null });
    } catch (error) {
        authStatusEl.className = "small mt-2 text-danger";
        authStatusEl.textContent = error.message || "Sign out failed";
    } finally {
        signOutBtn.disabled = false;
    }
});

saveNameBtn.addEventListener("click", async () => {
    const name = displayNameInput.value.trim();
    if (!name) {
        nameStatus.className = "small mt-1 text-danger";
        nameStatus.textContent = "Enter a name first.";
        return;
    }
    saveNameBtn.disabled = true;
    nameStatus.className = "small mt-1 text-info";
    nameStatus.textContent = "Saving...";
    try {
        const result = await saveDisplayName(name);
        if (currentUser && result.user) {
            currentUser = result.user;
            displayNameInput.value = result.user.name;
            authStateEl.textContent = `Signed in as ${result.user.name}.`;
        }
        nameStatus.className = "small mt-1 text-success";
        nameStatus.textContent = "Name saved.";
    } catch (error) {
        nameStatus.className = "small mt-1 text-danger";
        nameStatus.textContent = error.message || "Failed to save name";
    } finally {
        saveNameBtn.disabled = !currentUser;
    }
});

const volumeInput = document.getElementById("volume");
const volumeValue = document.getElementById("volumeValue");
const savedVolume = localStorage.getItem("volume");
if (savedVolume != null) {
    volumeInput.value = savedVolume;
    volumeValue.textContent = savedVolume;
}
volumeInput.addEventListener("input", () => {
    volumeValue.textContent = volumeInput.value;
});
document.getElementById("saveSettings").addEventListener("click", async () => {
    const volume = volumeInput.value;
    localStorage.setItem("volume", String(volume));
    try {
        await fetch("/api/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ volume: Number(volume) }),
        });
    } catch (e) {}
    alert("Volume saved");
});

refreshAuthState();
if (window.location.hash === "#auth") {
    const authSection = document.getElementById("auth");
    if (authSection) authSection.scrollIntoView();
}

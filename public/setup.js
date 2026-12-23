import { getAuthState, registerPasskey } from "/auth.js";

const statusEl = document.getElementById("setupStatus");
const authStateEl = document.getElementById("setupAuthState");
const button = document.getElementById("createPasskeyBtn");
const successLinks = document.getElementById("setupSuccessLinks");
const nameGroup = document.getElementById("setupNameGroup");
const nameInput = document.getElementById("setupDisplayName");
let signedIn = false;

async function refreshAuthState() {
    try {
        const state = await getAuthState();
        signedIn = !!(state.authenticated && state.user);
        if (signedIn && state.user) {
            const label = state.user.name || `Player ${state.user.id}`;
            authStateEl.textContent = `Signed in as ${label}. You can add another passkey to this account.`;
            button.textContent = "Add a passkey to my account";
            nameGroup.style.display = "none";
        } else {
            authStateEl.textContent = "Not signed in. Creating a passkey will create a new account.";
            button.textContent = "Create passkey";
            nameGroup.style.display = "";
        }
    } catch (e) {
        authStateEl.textContent = "Could not check sign-in state.";
    }
}

button.addEventListener("click", async () => {
    const displayName = nameInput ? nameInput.value.trim() : "";
    if (!signedIn) {
        if (!displayName) {
            statusEl.className = "small mt-3 text-danger";
            statusEl.textContent = "Enter a display name first.";
            if (nameInput) nameInput.focus();
            return;
        }
        if (displayName.length > 60) {
            statusEl.className = "small mt-3 text-danger";
            statusEl.textContent = "Name must be 60 characters or fewer.";
            return;
        }
    }
    button.disabled = true;
    statusEl.className = "small mt-3 text-info";
    statusEl.textContent = "Waiting for passkey prompt...";
    successLinks.classList.add("d-none");
    try {
        const result = await registerPasskey(signedIn ? "" : displayName);
        const user = result.user || {};
        const label = user.name || (user.id ? `Player ${user.id}` : "account");
        statusEl.className = "small mt-3 text-success";
        statusEl.textContent = `Passkey created. Signed in as ${label}.`;
        successLinks.classList.remove("d-none");
        await refreshAuthState();
    } catch (error) {
        statusEl.className = "small mt-3 text-danger";
        statusEl.textContent = error.message || "Passkey setup failed";
    } finally {
        button.disabled = false;
    }
});

refreshAuthState();

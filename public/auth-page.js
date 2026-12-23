import { getAuthState, signInWithPasskey, logout } from "/auth.js";

const authStateEl = document.getElementById("authState");
const authStatusEl = document.getElementById("authStatus");
const signInBtn = document.getElementById("signInBtn");
const signOutBtn = document.getElementById("signOutBtn");
const setupLink = document.getElementById("setupLink");
const signedInLinks = document.getElementById("signedInLinks");

function renderAuthState(state) {
    const user = state && state.authenticated ? state.user : null;
    if (user) {
        const label = user.name || `Player ${user.id}`;
        authStateEl.textContent = `Signed in as ${label}.`;
        signInBtn.style.display = "none";
        signOutBtn.style.display = "inline-block";
        setupLink.style.display = "none";
        signedInLinks.classList.remove("d-none");
    } else {
        authStateEl.textContent = "Not signed in. Sign in with a passkey or create a new account.";
        signInBtn.style.display = "inline-block";
        signOutBtn.style.display = "none";
        setupLink.style.display = "inline-block";
        signedInLinks.classList.add("d-none");
    }
}

async function refreshAuthState() {
    try {
        renderAuthState(await getAuthState());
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

refreshAuthState();

import { getAuthState, saveDisplayName } from "/auth.js";

const displayNameInput = document.getElementById("displayName");
const saveNameBtn = document.getElementById("saveNameBtn");
const nameHint = document.getElementById("nameHint");
const nameStatus = document.getElementById("nameStatus");

let currentUser = null;

function renderAuthState(state) {
    currentUser = state && state.authenticated ? state.user : null;
    if (currentUser) {
        displayNameInput.disabled = false;
        saveNameBtn.disabled = false;
        displayNameInput.value = currentUser.name || "";
        nameHint.textContent = "This name appears as the creator on your levels.";
    } else {
        displayNameInput.disabled = true;
        saveNameBtn.disabled = true;
        displayNameInput.value = "";
        nameHint.innerHTML = 'Sign in with a passkey from the <a href="/auth">Account page</a> to set your name.';
    }
}

async function refreshAuthState() {
    try {
        renderAuthState(await getAuthState());
    } catch (e) {
        nameHint.textContent = "Could not check sign-in state.";
    }
}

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

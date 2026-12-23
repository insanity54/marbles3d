// Shared passkey client helpers for /setup, /settings and /levels.

export function base64UrlToBuffer(value) {
    const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

export function bufferToBase64Url(buffer) {
    if (!buffer) return "";
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function prepareCreationOptions(options) {
    return {
        ...options,
        challenge: base64UrlToBuffer(options.challenge),
        user: {
            ...options.user,
            id: base64UrlToBuffer(options.user.id),
        },
        excludeCredentials: (options.excludeCredentials || []).map(cred => ({
            ...cred,
            id: base64UrlToBuffer(cred.id),
        })),
    };
}

export function prepareRequestOptions(options) {
    return {
        ...options,
        challenge: base64UrlToBuffer(options.challenge),
        allowCredentials: (options.allowCredentials || []).map(cred => ({
            ...cred,
            id: base64UrlToBuffer(cred.id),
        })),
    };
}

export function registrationPayload(flowId, credential) {
    const response = credential.response;
    const transports = typeof response.getTransports === "function" ? response.getTransports() : [];
    return {
        flowId,
        id: credential.id,
        rawId: bufferToBase64Url(credential.rawId),
        type: credential.type,
        transports,
        response: {
            clientDataJSON: bufferToBase64Url(response.clientDataJSON),
            attestationObject: bufferToBase64Url(response.attestationObject),
            transports,
        },
    };
}

export function assertionPayload(flowId, credential) {
    const response = credential.response;
    const transports = typeof response.getTransports === "function" ? response.getTransports() : [];
    return {
        flowId,
        id: credential.id,
        rawId: bufferToBase64Url(credential.rawId),
        type: credential.type,
        transports,
        response: {
            clientDataJSON: bufferToBase64Url(response.clientDataJSON),
            authenticatorData: bufferToBase64Url(response.authenticatorData),
            signature: bufferToBase64Url(response.signature),
            userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : null,
        },
    };
}

export function credentialErrorMessage(error) {
    const name = error && error.name;
    if (name === "NotAllowedError") return "Passkey request was cancelled or timed out";
    if (name === "SecurityError") return "Passkeys require HTTPS or localhost";
    if (name === "InvalidStateError") return "This passkey is already registered";
    return (error && error.message) || "Passkey request failed";
}

async function requestJson(url, options) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
}

export async function getAuthState() {
    return requestJson("/api/auth/me", { cache: "no-store" });
}

export async function registerPasskey(displayName = "") {
    if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials) {
        throw new Error("Passkeys are not supported in this browser");
    }
    const begin = await requestJson("/api/auth/register/begin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: displayName }),
    });
    let credential;
    try {
        credential = await navigator.credentials.create({
            publicKey: prepareCreationOptions(begin.options),
        });
    } catch (error) {
        throw new Error(credentialErrorMessage(error));
    }
    if (!credential) throw new Error("Passkey creation was cancelled");
    return requestJson("/api/auth/register/finish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(registrationPayload(begin.flowId, credential)),
    });
}

export async function signInWithPasskey() {
    if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials) {
        throw new Error("Passkeys are not supported in this browser");
    }
    const begin = await requestJson("/api/auth/login/begin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
    });
    let credential;
    try {
        credential = await navigator.credentials.get({
            publicKey: prepareRequestOptions(begin.options),
        });
    } catch (error) {
        throw new Error(credentialErrorMessage(error));
    }
    if (!credential) throw new Error("Passkey sign-in was cancelled");
    return requestJson("/api/auth/login/finish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(assertionPayload(begin.flowId, credential)),
    });
}

export async function saveDisplayName(name) {
    return requestJson("/api/auth/name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
    });
}

export async function logout() {
    return requestJson("/api/auth/logout", { method: "POST" });
}

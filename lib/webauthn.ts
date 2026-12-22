import { createPublicKey, verify as cryptoVerify, createHash, constants as cryptoConstants } from "node:crypto";

export type CborValue = number | string | boolean | null | Uint8Array | CborValue[] | Map<CborValue, CborValue>;

export function base64UrlToBytes(value: string): Uint8Array {
    const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function sha256Bytes(bytes: Uint8Array): Uint8Array {
    return new Uint8Array(createHash("sha256").update(bytes).digest());
}

function readBigEndian(data: Uint8Array, pos: number, len: number): number {
    let value = 0;
    for (let i = 0; i < len; i++) value = value * 256 + data[pos + i];
    return value;
}

function decodeCborItem(data: Uint8Array, start: number): { value: CborValue; offset: number } {
    let pos = start;
    if (pos >= data.length) throw new Error("Unexpected end of CBOR data");
    const initial = data[pos++];
    const major = initial >> 5;
    const ai = initial & 31;
    let length = 0;
    let indefinite = false;
    if (ai < 24) {
        length = ai;
    } else if (ai === 24) {
        if (pos + 1 > data.length) throw new Error("Truncated CBOR length");
        length = data[pos++];
    } else if (ai === 25) {
        if (pos + 2 > data.length) throw new Error("Truncated CBOR length");
        length = readBigEndian(data, pos, 2);
        pos += 2;
    } else if (ai === 26) {
        if (pos + 4 > data.length) throw new Error("Truncated CBOR length");
        length = readBigEndian(data, pos, 4);
        pos += 4;
    } else if (ai === 27) {
        if (pos + 8 > data.length) throw new Error("Truncated CBOR length");
        const dv = new DataView(data.buffer, data.byteOffset + pos, 8);
        length = Number(dv.getBigUint64(0, false));
        pos += 8;
    } else if (ai === 31) {
        indefinite = true;
    } else {
        throw new Error("Invalid CBOR additional info");
    }

    if (major === 0) return { value: length, offset: pos };
    if (major === 1) return { value: -1 - length, offset: pos };

    if (major === 2) {
        if (indefinite) {
            const chunks: Uint8Array[] = [];
            while (pos < data.length && data[pos] !== 0xff) {
                const item = decodeCborItem(data, pos);
                if (!(item.value instanceof Uint8Array)) throw new Error("Invalid CBOR byte string chunk");
                chunks.push(item.value);
                pos = item.offset;
            }
            if (pos >= data.length) throw new Error("Unterminated CBOR byte string");
            pos++;
            const total = chunks.reduce((sum, c) => sum + c.length, 0);
            const out = new Uint8Array(total);
            let off = 0;
            for (const c of chunks) { out.set(c, off); off += c.length; }
            return { value: out, offset: pos };
        }
        if (pos + length > data.length) throw new Error("Truncated CBOR byte string");
        return { value: data.slice(pos, pos + length), offset: pos + length };
    }

    if (major === 3) {
        const decoder = new TextDecoder();
        if (indefinite) {
            let text = "";
            while (pos < data.length && data[pos] !== 0xff) {
                const item = decodeCborItem(data, pos);
                if (typeof item.value !== "string") throw new Error("Invalid CBOR text string chunk");
                text += item.value;
                pos = item.offset;
            }
            if (pos >= data.length) throw new Error("Unterminated CBOR text string");
            pos++;
            return { value: text, offset: pos };
        }
        if (pos + length > data.length) throw new Error("Truncated CBOR text string");
        return { value: decoder.decode(data.slice(pos, pos + length)), offset: pos + length };
    }

    if (major === 4) {
        const arr: CborValue[] = [];
        if (indefinite) {
            while (pos < data.length && data[pos] !== 0xff) {
                const item = decodeCborItem(data, pos);
                arr.push(item.value);
                pos = item.offset;
            }
            if (pos >= data.length) throw new Error("Unterminated CBOR array");
            pos++;
            return { value: arr, offset: pos };
        }
        for (let i = 0; i < length; i++) {
            const item = decodeCborItem(data, pos);
            arr.push(item.value);
            pos = item.offset;
        }
        return { value: arr, offset: pos };
    }

    if (major === 5) {
        const map = new Map<CborValue, CborValue>();
        const pair = () => {
            const key = decodeCborItem(data, pos);
            pos = key.offset;
            const val = decodeCborItem(data, pos);
            pos = val.offset;
            map.set(key.value, val.value);
        };
        if (indefinite) {
            while (pos < data.length && data[pos] !== 0xff) pair();
            if (pos >= data.length) throw new Error("Unterminated CBOR map");
            pos++;
            return { value: map, offset: pos };
        }
        for (let i = 0; i < length; i++) pair();
        return { value: map, offset: pos };
    }

    if (major === 6) {
        const inner = decodeCborItem(data, pos);
        return { value: inner.value, offset: inner.offset };
    }

    // major 7: simple values and floats
    if (ai === 20) return { value: false, offset: pos };
    if (ai === 21) return { value: true, offset: pos };
    if (ai === 22 || ai === 23) return { value: null, offset: pos };
    if (ai === 26) {
        if (pos + 4 > data.length) throw new Error("Truncated CBOR float");
        const dv = new DataView(data.buffer, data.byteOffset + pos, 4);
        return { value: dv.getFloat32(0, false), offset: pos + 4 };
    }
    if (ai === 27) {
        if (pos + 8 > data.length) throw new Error("Truncated CBOR double");
        const dv = new DataView(data.buffer, data.byteOffset + pos, 8);
        return { value: dv.getFloat64(0, false), offset: pos + 8 };
    }
    return { value: null, offset: pos };
}

export function decodeCbor(data: Uint8Array, offset = 0): { value: CborValue; offset: number } {
    return decodeCborItem(data, offset);
}

export function parseAttestationObject(bytes: Uint8Array) {
    const decoded = decodeCbor(bytes);
    if (!(decoded.value instanceof Map)) throw new Error("Invalid attestation object");
    const fmt = decoded.value.get("fmt");
    const authData = decoded.value.get("authData");
    if (!(authData instanceof Uint8Array)) throw new Error("Missing authData in attestation object");
    return {
        fmt: typeof fmt === "string" ? fmt : "none",
        authData,
        attStmt: decoded.value.get("attStmt"),
    };
}

export function parseAuthenticatorData(bytes: Uint8Array) {
    if (bytes.length < 37) throw new Error("Authenticator data too short");
    const rpIdHash = bytes.slice(0, 32);
    const flags = bytes[32];
    const signCount = readBigEndian(bytes, 33, 4);
    let offset = 37;
    let credentialId: Uint8Array | null = null;
    let credentialPublicKey: CborValue | null = null;
    if (flags & 0x40) {
        if (offset + 18 > bytes.length) throw new Error("Truncated attested credential data");
        offset += 16; // AAGUID
        const idLen = readBigEndian(bytes, offset, 2);
        offset += 2;
        if (offset + idLen > bytes.length) throw new Error("Truncated credential id");
        credentialId = bytes.slice(offset, offset + idLen);
        offset += idLen;
        if (offset >= bytes.length) throw new Error("Missing credential public key");
        const key = decodeCbor(bytes, offset);
        credentialPublicKey = key.value;
        offset = key.offset;
    }
    return { rpIdHash, flags, signCount, credentialId, credentialPublicKey, offset };
}

export function cosePublicKeyToJwk(cose: CborValue): { alg: number; jwk: Record<string, string> } {
    if (!(cose instanceof Map)) throw new Error("Invalid COSE public key");
    const kty = Number(cose.get(1));
    const alg = Number(cose.get(3));
    if (kty === 2) {
        const crv = Number(cose.get(-1));
        const x = cose.get(-2);
        const y = cose.get(-3);
        if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array)) throw new Error("Invalid EC public key");
        const crvName = crv === 1 ? "P-256" : crv === 2 ? "P-384" : crv === 3 ? "P-521" : "";
        if (!crvName) throw new Error("Unsupported EC curve");
        return {
            alg,
            jwk: {
                kty: "EC",
                crv: crvName,
                x: bytesToBase64Url(x),
                y: bytesToBase64Url(y),
            },
        };
    }
    if (kty === 3) {
        const n = cose.get(-1);
        const e = cose.get(-2);
        if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) throw new Error("Invalid RSA public key");
        return {
            alg,
            jwk: {
                kty: "RSA",
                n: bytesToBase64Url(n),
                e: bytesToBase64Url(e),
            },
        };
    }
    throw new Error("Unsupported credential public key type");
}

export function verifyAssertionSignature(alg: number, jwk: Record<string, string>, data: Uint8Array, signature: Uint8Array): boolean {
    try {
        const key = createPublicKey({ key: jwk as any, format: "jwk" });
        const esHashes: Record<number, string> = { [-7]: "sha256", [-35]: "sha384", [-36]: "sha512" };
        if (esHashes[alg]) {
            return cryptoVerify(esHashes[alg], data, { key, dsaEncoding: "der" }, signature);
        }
        const rsaHashes: Record<number, string> = { [-257]: "sha256", [-258]: "sha384", [-259]: "sha512" };
        if (rsaHashes[alg]) {
            return cryptoVerify(rsaHashes[alg], data, key, signature);
        }
        if (alg === -37) {
            return cryptoVerify("sha256", data, {
                key,
                padding: cryptoConstants.RSA_PKCS1_PSS_PADDING,
                saltLength: cryptoConstants.RSA_PSS_SALTLEN_DIGEST,
            }, signature);
        }
        return false;
    } catch {
        return false;
    }
}

import * as THREE from 'three';
import * as CANNON from 'cannon-es';

let scene, camera, renderer;
let world;
let players = [];
let marbles = []; // { mesh, body, userData }
let nameSprites = new Map();
let showPlayerNames = localStorage.getItem('showPlayerNames') === '1';
let showLines = localStorage.getItem('showLines') === '1';
let raceStarted = false;
let raceFinished = false;
let finishTime = 0;
let finishedPlayers = [];
let chutePoints = [];
let frames = [];
let chuteBody = null;
let enemies = [];
let chatQueue = [];
let activeChat = null;
let chatShownAt = 0;
const CHAT_BUBBLE_MS = 3000;
const FALL_BELOW_FINISH = 200;
const ITEM_META = {
    orbiter: { emoji: '🪐', label: 'Orbiter', color: 0xff4d4d, bg: '#a61b1b' },
    reciprocator: { emoji: '⚙️', label: 'Reciprocator', color: 0xffa94d, bg: '#a85b00' },
    zigzag: { emoji: '⚡', label: 'Zig-Zag', color: 0xda77f2, bg: '#7a2d9e' },
    icecube: { emoji: '🧊', label: 'Ice Cube', color: 0x8fe8ff, bg: '#1c7894' },
    bouncer: { emoji: '🏀', label: 'Bouncer', color: 0x7cff5a, bg: '#2c7a2c' },
    boost: { emoji: '🚀', label: 'Boost', color: 0xffd43b, bg: '#8a6100' },
    magnetrail: { emoji: '🧲', label: 'Magnet Rail', color: 0x4dabf7, bg: '#115a9e' },
    spikes: { emoji: '🦔', label: 'Spikes', color: 0xe03131, bg: '#8f1a1a' }
};
const OBSTACLE_TYPES = ['orbiter', 'reciprocator', 'zigzag', 'icecube', 'bouncer'];
const POWERUP_TYPES = ['boost', 'magnetrail', 'spikes'];
const ENEMY_TYPES = [...OBSTACLE_TYPES, ...POWERUP_TYPES];
const LETHAL_OBSTACLE_TYPES = ['orbiter', 'reciprocator', 'zigzag'];
const ITEM_LABELS = Object.fromEntries(ENEMY_TYPES.map(t => [t, ITEM_META[t].label]));
const STATUS_DURATIONS = {
    boost: 3000,
    magnetrail: 5000,
    spikes: 30000,
    icecube: 3000,
    bouncer: 3000
};
const MAX_RENDER_SCALE = Math.min(window.devicePixelRatio || 1, 1.5);
const MIN_RENDER_SCALE = 0.75;
let renderScale = MAX_RENDER_SCALE;
let currentFps = 60;

const ENVIRONMENT_PRESETS = [
    {
        id: 'earth-day', emoji: '🌍', name: 'Earth Day', style: 'earth',
        fog: { color: 0xb8e2ff, near: 650, far: 3600 },
        ambient: { color: 0xffffff, intensity: 0.5 },
        hemi: { sky: 0x9fd8ff, ground: 0x3f6b35, intensity: 0.28 },
        sun: { color: 0xfff4dc, intensity: 0.9, pos: [80, 200, 80] }
    },
    {
        id: 'golden-sunset', emoji: '🌅', name: 'Golden Sunset', style: 'sunset',
        fog: { color: 0xff9e6b, near: 550, far: 3000 },
        ambient: { color: 0xffc7a3, intensity: 0.38 },
        hemi: { sky: 0xff9b5e, ground: 0x38203e, intensity: 0.42 },
        sun: { color: 0xff8848, intensity: 1.15, pos: [-120, 70, -100] }
    },
    {
        id: 'starry-night', emoji: '🌌', name: 'Starry Night', style: 'night',
        fog: { color: 0x0d1938, near: 600, far: 3200 },
        ambient: { color: 0x7189cf, intensity: 0.26 },
        hemi: { sky: 0x1a2a5e, ground: 0x0a1026, intensity: 0.32 },
        sun: { color: 0xc4d8ff, intensity: 0.62, pos: [-90, 190, 110] }
    },
    {
        id: 'frozen-tundra', emoji: '❄️', name: 'Frozen Tundra', style: 'tundra',
        fog: { color: 0xdff6ff, near: 480, far: 2300 },
        ambient: { color: 0xe6f7ff, intensity: 0.52 },
        hemi: { sky: 0xc4efff, ground: 0xf4fbff, intensity: 0.46 },
        sun: { color: 0xffffff, intensity: 0.78, pos: [60, 190, 100] }
    },
    {
        id: 'desert-dunes', emoji: '🏜️', name: 'Desert Dunes', style: 'desert',
        fog: { color: 0xf2c487, near: 520, far: 2600 },
        ambient: { color: 0xffdfb5, intensity: 0.46 },
        hemi: { sky: 0xffd49a, ground: 0xa56835, intensity: 0.42 },
        sun: { color: 0xffcf78, intensity: 1.12, pos: [140, 190, 60] }
    },
    {
        id: 'volcanic-wasteland', emoji: '🌋', name: 'Volcanic Wasteland', style: 'volcanic',
        fog: { color: 0x351513, near: 320, far: 1750 },
        ambient: { color: 0x80423a, intensity: 0.36 },
        hemi: { sky: 0x471713, ground: 0xff5a2a, intensity: 0.48 },
        sun: { color: 0xff6b35, intensity: 1.22, pos: [-80, 120, 100] }
    },
    {
        id: 'ocean-world', emoji: '🌊', name: 'Ocean World', style: 'ocean',
        fog: { color: 0xa8ecf0, near: 560, far: 2800 },
        ambient: { color: 0xc9fbff, intensity: 0.46 },
        hemi: { sky: 0x7fe3ef, ground: 0x0b5e74, intensity: 0.5 },
        sun: { color: 0xffffff, intensity: 0.92, pos: [100, 210, 80] }
    },
    {
        id: 'storm-world', emoji: '🌩️', name: 'Storm World', style: 'storm',
        fog: { color: 0x4b5a68, near: 240, far: 1500 },
        ambient: { color: 0x8ea0b3, intensity: 0.34 },
        hemi: { sky: 0x4b5a68, ground: 0x1d2830, intensity: 0.36 },
        sun: { color: 0xb8d4ff, intensity: 0.72, pos: [50, 170, 80] }
    },
    {
        id: 'gas-giant', emoji: '🪐', name: 'Gas Giant', style: 'gasgiant',
        fog: { color: 0xdfb57a, near: 620, far: 3200 },
        ambient: { color: 0xffe2b0, intensity: 0.46 },
        hemi: { sky: 0xffcf8a, ground: 0x9c6b3a, intensity: 0.42 },
        sun: { color: 0xfff0c8, intensity: 0.96, pos: [110, 160, 60] }
    },
    {
        id: 'ice-world', emoji: '🧊', name: 'Ice World', style: 'iceworld',
        fog: { color: 0xcff4ff, near: 460, far: 2400 },
        ambient: { color: 0xd9f7ff, intensity: 0.55 },
        hemi: { sky: 0xa8e8ff, ground: 0x4aa6c9, intensity: 0.54 },
        sun: { color: 0xe8fbff, intensity: 1.04, pos: [-70, 190, 90] }
    },
    {
        id: 'lava-world', emoji: '🔥', name: 'Lava World', style: 'lava',
        fog: { color: 0x2a0a08, near: 280, far: 1600 },
        ambient: { color: 0x8a2a1a, intensity: 0.34 },
        hemi: { sky: 0x3a0a08, ground: 0xff7a1a, intensity: 0.6 },
        sun: { color: 0xff8c42, intensity: 1.35, pos: [60, 120, -50] }
    },
    {
        id: 'jungle-moon', emoji: '🌿', name: 'Jungle Moon', style: 'jungle',
        fog: { color: 0x9fdcb4, near: 420, far: 2200 },
        ambient: { color: 0xc9ffd9, intensity: 0.4 },
        hemi: { sky: 0x7fe0a8, ground: 0x2f5a2a, intensity: 0.46 },
        sun: { color: 0xfff2a8, intensity: 0.86, pos: [-100, 180, 40] }
    },
    {
        id: 'alien-flora', emoji: '🌸', name: 'Alien Flora', style: 'alien',
        fog: { color: 0x7a4b9e, near: 460, far: 2400 },
        ambient: { color: 0xd7a8ff, intensity: 0.4 },
        hemi: { sky: 0xff7ad9, ground: 0x2c5e8a, intensity: 0.5 },
        sun: { color: 0x7af2ff, intensity: 0.82, pos: [90, 170, 90] }
    },
    {
        id: 'toxic-world', emoji: '☣️', name: 'Toxic World', style: 'toxic',
        fog: { color: 0xb6d94a, near: 320, far: 1900 },
        ambient: { color: 0xe6ff9a, intensity: 0.46 },
        hemi: { sky: 0xc6ff5a, ground: 0x4a6e1a, intensity: 0.5 },
        sun: { color: 0xd4ff66, intensity: 0.96, pos: [110, 170, -60] }
    },
    {
        id: 'event-horizon', emoji: '🕳️', name: 'Event Horizon', style: 'void',
        fog: { color: 0x0c0618, near: 680, far: 3600 },
        ambient: { color: 0x6b4ea8, intensity: 0.25 },
        hemi: { sky: 0x2b1454, ground: 0x07030f, intensity: 0.3 },
        sun: { color: 0xc08cff, intensity: 0.62, pos: [-90, 140, -110] }
    },
    {
        id: 'crystal-exoplanet', emoji: '💎', name: 'Crystal Exoplanet', style: 'crystal',
        fog: { color: 0xbfe9ff, near: 500, far: 2500 },
        ambient: { color: 0xe6d8ff, intensity: 0.46 },
        hemi: { sky: 0x8affea, ground: 0xff7ae6, intensity: 0.5 },
        sun: { color: 0xffffff, intensity: 0.96, pos: [100, 200, 70] }
    }
];

let envAmbientLight = null;
let envHemiLight = null;
let envDirLight = null;
let currentEnvironmentPresetId = null;
const environmentTextureCache = new Map();

function avatarSrc(url) {
    const raw = String(url || '');
    if (!raw || raw.startsWith('/api/avatar?')) return raw;
    return '/api/avatar?url=' + encodeURIComponent(raw);
}

// Read level from URL
const levelMatch = window.location.pathname.match(/\/level\/(\d+)/);
const LEVEL = levelMatch ? parseInt(levelMatch[1]) : 1;

// Level configs
const LEVEL_CONFIG = {
    1: { lengthScale: 1.0, radius: 18, color: 0x6B46C1, emissive: 0x2a0a4a, descentDeg: 9 },
    2: { lengthScale: 0.1666666667, radius: 18, color: 0x228B22, emissive: 0x0a3a0a, descentDeg: 9 },
    3: { lengthScale: 1.0, radius: 18, color: 0x1E90FF, emissive: 0x0a2a4a, descentDeg: 50 },
    4: { lengthScale: 1.0, radius: 18, color: 0xFFFDD0, emissive: 0x4a3a2a, descentDeg: 9 }
};
let levelConfig = LEVEL_CONFIG[LEVEL] || LEVEL_CONFIG[1];
let LCFG = levelConfig;
let levelCreatorName = '';
let canEditLevel = false;
let PATH_STEPS = Math.max(80, Math.round(840 * LCFG.lengthScale));
const RADIAL_STEPS = 16;
let R_OUTER = LCFG.radius * (20/18) + 6;
let R_INNER = LCFG.radius * (16/18);
const MARBLE_R = 1.5;
let chutes = [];

function colorToHex(value) {
    if (typeof value === 'string' && value.startsWith('#')) return value;
    if (typeof value === 'number') return '#' + value.toString(16).padStart(6, '0');
    return '#6b46c1';
}

function makeDefaultChute(def) {
    const L = def.lengthScale;
    const turns = Math.max(1, 12 * L);
    const amp = 15 + 45 * L;
    const horiz = 1050 * L;
    const n = 24;
    const points = [];
    for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = Math.sin(t * Math.PI * turns) * (amp * (0.3 + 0.7 * t));
        const z = -t * horiz;
        points.push({ x, y: null, z, handleIn: null, handleOut: null, width: null, slope: null, roll: null });
    }
    return {
        id: 'chute-1',
        color: colorToHex(def.color),
        defaultWidth: def.radius,
        defaultSlope: def.descentDeg || 9,
        startY: 180,
        points
    };
}

function normalizeChute(chute, index, def) {
    const c = chute || {};
    c.id = c.id || ('chute-' + (index + 1));
    c.color = colorToHex(c.color != null ? c.color : def.color);
    c.defaultWidth = Number(c.defaultWidth != null ? c.defaultWidth : def.radius);
    c.defaultSlope = Number(c.defaultSlope != null ? c.defaultSlope : (def.descentDeg || 9));
    c.startY = Number(c.startY != null ? c.startY : 180);
    c.points = Array.isArray(c.points) ? c.points : [];
    c.points.forEach(p => {
        p.x = Number(p.x) || 0;
        p.z = Number(p.z) || 0;
        p.y = p.y == null || p.y === '' ? null : Number(p.y);
        p.handleIn = p.handleIn ? {
            x: Number(p.handleIn.x) || 0,
            z: Number(p.handleIn.z) || 0,
            ...(p.handleIn.y != null && p.handleIn.y !== '' && Number.isFinite(Number(p.handleIn.y)) ? { y: Number(p.handleIn.y) } : {})
        } : null;
        p.handleOut = p.handleOut ? {
            x: Number(p.handleOut.x) || 0,
            z: Number(p.handleOut.z) || 0,
            ...(p.handleOut.y != null && p.handleOut.y !== '' && Number.isFinite(Number(p.handleOut.y)) ? { y: Number(p.handleOut.y) } : {})
        } : null;
        p.width = p.width == null || p.width === '' ? null : Number(p.width);
        p.slope = p.slope == null || p.slope === '' ? null : Number(p.slope);
        p.roll = p.roll == null || p.roll === '' ? null : Number(p.roll);
    });
    if (c.points.length === 0) c.points = [{ x: 0, y: null, z: 0, handleIn: null, handleOut: null, width: null, slope: null, roll: null }];
    return c;
}

function stableEnemyLateral(type, fraction, index) {
    const s = `${type}:${Number(fraction || 0).toFixed(5)}:${index}`;
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return Math.round(((h / 4294967295) * 2 - 1) * 1000) / 1000;
}

function normalizeEnemyConfig(list) {
    if (!Array.isArray(list)) return [];
    return list.map((e, index) => {
        const type = e && ENEMY_TYPES.includes(e.type) ? e.type : 'orbiter';
        let fraction = Number(e && e.fraction);
        if (!isFinite(fraction)) fraction = 0.5;
        fraction = Math.min(0.99, Math.max(0.01, fraction));
        const rawLateral = e && e.lateral != null && e.lateral !== '' ? Number(e.lateral) : NaN;
        const lateral = Number.isFinite(rawLateral)
            ? Math.max(-1, Math.min(1, rawLateral))
            : stableEnemyLateral(type, fraction, index);
        return { type, fraction, lateral };
    });
}

function isPowerupType(type) {
    return POWERUP_TYPES.includes(type);
}

function itemLabel(type) {
    return ITEM_LABELS[type] || type;
}

function makeDefaultEnemies() {
    const types = [...LETHAL_OBSTACLE_TYPES].sort(() => Math.random() - 0.5);
    return types.map(type => ({
        type,
        fraction: 0.1 + Math.random() * 0.75,
        lateral: Math.round((Math.random() * 2 - 1) * 1000) / 1000
    }));
}

function normalizeCameraPath(list) {
    if (!Array.isArray(list)) return [];
    return list.map(p => {
        const src = p && typeof p === 'object' ? p : {};
        const out = {
            x: Number(src.x) || 0,
            y: Number(src.y) || 0,
            z: Number(src.z) || 0,
            framing: src.framing === 'manual' ? 'manual' : 'auto'
        };
        if (src.look && typeof src.look === 'object') {
            out.look = {
                x: Number(src.look.x) || 0,
                y: Number(src.look.y) || 0,
                z: Number(src.look.z) || 0
            };
        }
        if (src.fov != null && src.fov !== '') {
            const f = Number(src.fov);
            if (Number.isFinite(f)) out.fov = Math.max(5, Math.min(170, f));
        }
        const hold = Number(src.hold);
        out.hold = Number.isFinite(hold) && hold > 0 ? hold : 0;
        return out;
    });
}

function buildCameraPathFromChutes(chutes) {
    const path = [];
    (chutes || []).forEach(chute => {
        if (!chute) return;
        let rawPts = chute.points;
        if (!rawPts || rawPts.length === 0) rawPts = makeDefaultChute(chute).points;
        const pts = resolveChuteControlPoints(chute, rawPts);
        pts.forEach(p => {
            path.push({ x: p.x, y: p.y + 100, z: p.z, framing: 'auto', hold: 0 });
        });
    });
    return path;
}

function ensureLevelConfig(cfg) {
    const def = LEVEL_CONFIG[LEVEL] || LEVEL_CONFIG[1];
    const merged = { ...def, ...(cfg && typeof cfg === 'object' ? cfg : {}) };
    if (!Array.isArray(merged.chutes) || merged.chutes.length === 0) {
        merged.chutes = [makeDefaultChute(def)];
    }
    merged.chutes = merged.chutes.map((c, i) => normalizeChute(c, i, def));
    if (!Array.isArray(merged.enemies)) merged.enemies = LEVEL === 4 ? makeDefaultEnemies() : [];
    else merged.enemies = normalizeEnemyConfig(merged.enemies);
    if (!merged.finishCamera) merged.finishCamera = { pos: { x: 0, y: 200, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    if (!merged.preStartCamera) merged.preStartCamera = { pos: { x: 0, y: 220, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    merged.cameraPath = normalizeCameraPath(merged.cameraPath);
    if (merged.cameraPath.length === 0) {
        merged.cameraPath = buildCameraPathFromChutes(merged.chutes);
    }
    const speed = Number(merged.cameraPathSpeed);
    merged.cameraPathSpeed = isFinite(speed) && speed > 0 ? speed : 45;
    merged.cameraSpeedMode = merged.cameraSpeedMode === 'fixed' ? 'fixed' : 'dynamic';
    merged.cameraFavorLeader = merged.cameraFavorLeader !== false;
    if (!merged.environment || typeof merged.environment !== 'object') merged.environment = {};
    if (typeof merged.environment.skyboxUrl !== 'string') merged.environment.skyboxUrl = '';
    if (typeof merged.environment.preset !== 'string' || !ENVIRONMENT_PRESETS.some(p => p.id === merged.environment.preset)) {
        merged.environment.preset = ENVIRONMENT_PRESETS[0].id;
    }
    return merged;
}

function applyLevelConfig(cfg) {
    levelConfig = ensureLevelConfig(cfg);
    LCFG = levelConfig;
    PATH_STEPS = Math.max(80, Math.round(840 * LCFG.lengthScale));
    R_OUTER = LCFG.radius * (20/18) + 6;
    R_INNER = LCFG.radius * (16/18);
    rebuildCameraPath();
    if (scene) {
        applyEnvironment(levelConfig.environment && levelConfig.environment.preset);
        applySkybox((levelConfig.environment && levelConfig.environment.skyboxUrl) || '');
        if (editorEnabled) syncEnvironmentUI();
    }
}

let skyboxTexture = null;
let skyboxLoadSeq = 0;
let skyboxRequestedUrl = '';
let skyboxLoading = false;
const skyboxLoader = new THREE.TextureLoader();
skyboxLoader.setCrossOrigin('anonymous');

function envWithAlpha(hex, alpha) {
    const raw = String(hex || '#ffffff').replace('#', '');
    const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw.padEnd(6, 'f');
    const n = parseInt(full.slice(0, 6), 16);
    if (!Number.isFinite(n)) return `rgba(255,255,255,${alpha})`;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function createEnvironmentRng(seedText) {
    let h = 2166136261;
    const s = String(seedText || 'env');
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return function () {
        h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
        return h / 4294967296;
    };
}

function envVerticalGradient(ctx, w, h, stops) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    stops.forEach(([pos, color]) => g.addColorStop(pos, color));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
}

function envGlow(ctx, x, y, r, color, alpha) {
    ctx.save();
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, envWithAlpha(color, alpha));
    g.addColorStop(0.35, envWithAlpha(color, alpha * 0.55));
    g.addColorStop(1, envWithAlpha(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function envDisc(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
}

function envClouds(ctx, w, h, rng, opts) {
    const o = opts || {};
    const count = o.count != null ? o.count : 18;
    const y0 = o.y0 != null ? o.y0 : h * 0.1;
    const y1 = o.y1 != null ? o.y1 : h * 0.46;
    const color = o.color || '#ffffff';
    const alpha = o.alpha != null ? o.alpha : 0.45;
    const minR = o.minR != null ? o.minR : 35;
    const maxR = o.maxR != null ? o.maxR : 125;
    for (let i = 0; i < count; i++) {
        const x = rng() * w;
        const y = y0 + rng() * (y1 - y0);
        const r = minR + rng() * (maxR - minR);
        ctx.save();
        ctx.globalAlpha = alpha * (0.4 + rng() * 0.6);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, envWithAlpha(color, 0.95));
        g.addColorStop(0.55, envWithAlpha(color, 0.55));
        g.addColorStop(1, envWithAlpha(color, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * (0.35 + rng() * 0.2), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

function envStars(ctx, w, h, rng, count, yMax, color) {
    const c = color || '#ffffff';
    const maxY = h * (yMax != null ? yMax : 0.62);
    for (let i = 0; i < count; i++) {
        const x = rng() * w;
        const y = rng() * maxY;
        const big = rng() < 0.07;
        const r = big ? 1.6 + rng() * 1.2 : 0.45 + rng() * 0.85;
        ctx.fillStyle = envWithAlpha(c, 0.35 + rng() * 0.65);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        if (big) envGlow(ctx, x, y, r * 5, c, 0.35);
    }
}

function envMountains(ctx, w, h, baseY, rng, color, peakH, stepMin, stepMax) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    let x = 0;
    let y = baseY - rng() * peakH * 0.4;
    ctx.lineTo(0, y);
    while (x < w) {
        const step = stepMin + rng() * (stepMax - stepMin);
        x = Math.min(w, x + step);
        y = baseY - rng() * peakH;
        ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
}

function envDunes(ctx, w, h, rng, baseY, color, amp, waves, phase) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 12) {
        const t = x / w;
        const y = baseY + Math.sin(t * Math.PI * 2 * waves + phase) * amp + Math.sin(t * Math.PI * 2 * (waves * 2.7) + phase * 2) * amp * 0.25;
        ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
}

function envCracks(ctx, w, h, rng, count, color, glowColor) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i++) {
        let x = rng() * w;
        let y = h * 0.52 + rng() * h * 0.42;
        const pts = [[x, y]];
        for (let j = 0; j < 6; j++) {
            x += (rng() - 0.5) * 95;
            y += (rng() - 0.25) * 55;
            y = Math.max(h * 0.5, Math.min(h - 4, y));
            pts.push([x, y]);
        }
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
        ctx.strokeStyle = envWithAlpha(glowColor, 0.32);
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.stroke();
    }
    ctx.restore();
}

function envRain(ctx, w, h, rng, count, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    for (let i = 0; i < count; i++) {
        const x = rng() * w;
        const y = rng() * h * 0.85;
        const len = 18 + rng() * 34;
        ctx.globalAlpha = 0.15 + rng() * 0.35;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.22, y + len);
        ctx.stroke();
    }
    ctx.restore();
}

function envLightning(ctx, x, y0, y1, rng, color) {
    const pts = [[x, y0]];
    let cx = x;
    let cy = y0;
    while (cy < y1) {
        cy += 16 + rng() * 22;
        cx += (rng() - 0.5) * 42;
        pts.push([cx, Math.min(y1, cy)]);
    }
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const pass of [{ w: 12, c: envWithAlpha(color, 0.22) }, { w: 5, c: envWithAlpha(color, 0.55) }, { w: 1.8, c: '#ffffff' }]) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.strokeStyle = pass.c;
        ctx.lineWidth = pass.w;
        ctx.stroke();
    }
    ctx.restore();
}

function envAurora(ctx, w, h, rng, colors) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
        const c = colors[i % colors.length];
        const x0 = rng() * w;
        const y0 = h * (0.08 + rng() * 0.16);
        const x1 = x0 + (rng() - 0.5) * 520;
        const y1 = y0 + (rng() - 0.5) * 100;
        const x2 = x0 + (rng() - 0.5) * 700;
        const y2 = h * (0.25 + rng() * 0.22);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x1, y1, x2, y1, x2 + 220, y2);
        ctx.strokeStyle = envWithAlpha(c, 0.08 + rng() * 0.06);
        ctx.lineWidth = 26 + rng() * 34;
        ctx.stroke();
        ctx.strokeStyle = envWithAlpha(c, 0.12);
        ctx.lineWidth = 8 + rng() * 10;
        ctx.stroke();
    }
    ctx.restore();
}

function envCrystals(ctx, w, h, rng, baseY, colors, count, minH, maxH) {
    for (let i = 0; i < count; i++) {
        const x = rng() * w;
        const hgt = minH + rng() * (maxH - minH);
        const width = 8 + rng() * 30;
        const lean = (rng() - 0.5) * 60;
        const color = colors[Math.floor(rng() * colors.length)];
        ctx.fillStyle = envWithAlpha(color, 0.5 + rng() * 0.35);
        ctx.beginPath();
        ctx.moveTo(x - width / 2, baseY);
        ctx.lineTo(x + lean, baseY - hgt);
        ctx.lineTo(x + width / 2, baseY);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = envWithAlpha('#ffffff', 0.28);
        ctx.lineWidth = 1;
        ctx.stroke();
    }
}

function envBubbles(ctx, w, h, rng, count, color) {
    for (let i = 0; i < count; i++) {
        const x = rng() * w;
        const y = h * (0.25 + rng() * 0.65);
        const r = 4 + rng() * 20;
        ctx.strokeStyle = envWithAlpha(color, 0.25 + rng() * 0.45);
        ctx.lineWidth = 1 + rng() * 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
    }
}

function envCloudStreaks(ctx, w, h, rng, count, color, alpha) {
    ctx.save();
    for (let i = 0; i < count; i++) {
        const x = rng() * w;
        const y = h * (0.08 + rng() * 0.38);
        const len = 70 + rng() * 260;
        ctx.strokeStyle = envWithAlpha(color, alpha * (0.4 + rng() * 0.6));
        ctx.lineWidth = 2 + rng() * 5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x + len * 0.3, y - 12, x + len * 0.7, y + 14, x + len, y - 2);
        ctx.stroke();
    }
    ctx.restore();
}

function drawEnvironmentSky(ctx, w, h, preset, rng) {
    const style = preset.style || 'earth';
    if (style === 'earth') {
        envVerticalGradient(ctx, w, h, [[0, '#1b58ad'], [0.24, '#4a95de'], [0.44, '#b3e0f7'], [0.5, '#e6f6ff'], [0.505, '#5b9d55'], [0.66, '#357542'], [1, '#0f331e']]);
        envGlow(ctx, w * 0.72, h * 0.18, 150, '#fff7cf', 0.85);
        envDisc(ctx, w * 0.72, h * 0.18, 24, '#fffbe8');
        envClouds(ctx, w, h, rng, { count: 28, y0: h * 0.1, y1: h * 0.47, color: '#ffffff', alpha: 0.5, minR: 32, maxR: 130 });
        envMountains(ctx, w, h, h * 0.53, rng, '#2b693a', 44, 50, 130);
        envMountains(ctx, w, h, h * 0.58, rng, '#1c4a2b', 34, 65, 150);
        // Scattered cloud shadows over the land.
        ctx.save();
        ctx.globalAlpha = 0.16;
        for (let i = 0; i < 18; i++) {
            const x = rng() * w;
            const y = h * (0.58 + rng() * 0.36);
            const r = 40 + rng() * 100;
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, 'rgba(229,248,255,0.9)');
            g.addColorStop(1, 'rgba(229,248,255,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(x, y, r, r * 0.35, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        return;
    }
    if (style === 'sunset') {
        envVerticalGradient(ctx, w, h, [[0, '#160b35'], [0.22, '#4c1c5d'], [0.4, '#b43a5d'], [0.49, '#ff7a43'], [0.53, '#ffd074'], [0.56, '#38203e'], [1, '#100818']]);
        envGlow(ctx, w * 0.5, h * 0.5, 190, '#ffd27a', 0.9);
        envDisc(ctx, w * 0.5, h * 0.5, 34, '#ffe6a3');
        envCloudStreaks(ctx, w, h, rng, 22, '#ffb07a', 0.4);
        envCloudStreaks(ctx, w, h, rng, 14, '#3a1a4a', 0.45);
        envMountains(ctx, w, h, h * 0.57, rng, '#271432', 62, 55, 145);
        envMountains(ctx, w, h, h * 0.62, rng, '#160b22', 48, 80, 180);
        return;
    }
    if (style === 'night') {
        envVerticalGradient(ctx, w, h, [[0, '#02030c'], [0.3, '#07122e'], [0.5, '#142752'], [0.55, '#0b1938'], [1, '#040913']]);
        ctx.save();
        ctx.translate(w * 0.52, h * 0.26);
        ctx.rotate(-0.42);
        const band = ctx.createLinearGradient(0, -90, 0, 90);
        band.addColorStop(0, 'rgba(150,170,255,0)');
        band.addColorStop(0.5, 'rgba(180,200,255,0.10)');
        band.addColorStop(1, 'rgba(150,170,255,0)');
        ctx.fillStyle = band;
        ctx.fillRect(-w, -90, w * 2, 180);
        ctx.restore();
        envStars(ctx, w, h, rng, 340, 0.68, '#ffffff');
        envStars(ctx, w, h, rng, 60, 0.6, '#bcd4ff');
        envGlow(ctx, w * 0.24, h * 0.2, 105, '#cfe4ff', 0.6);
        envDisc(ctx, w * 0.24, h * 0.2, 24, '#e6efff');
        ctx.fillStyle = 'rgba(160,180,220,0.16)';
        ctx.beginPath(); ctx.arc(w * 0.235, h * 0.19, 8, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(w * 0.25, h * 0.215, 5, 0, Math.PI * 2); ctx.fill();
        envMountains(ctx, w, h, h * 0.56, rng, '#0a1226', 60, 50, 140);
        envMountains(ctx, w, h, h * 0.62, rng, '#050a15', 45, 85, 180);
        return;
    }
    if (style === 'tundra') {
        envVerticalGradient(ctx, w, h, [[0, '#5fa9d8'], [0.28, '#a6d8ee'], [0.46, '#e9f9ff'], [0.5, '#ffffff'], [0.6, '#d7eef7'], [1, '#8bb8cd']]);
        envGlow(ctx, w * 0.68, h * 0.22, 190, '#ffffff', 0.55);
        envDisc(ctx, w * 0.68, h * 0.22, 30, '#ffffff');
        envClouds(ctx, w, h, rng, { count: 18, y0: h * 0.08, y1: h * 0.44, color: '#ffffff', alpha: 0.42, minR: 45, maxR: 140 });
        for (let i = 0; i < 240; i++) {
            const x = rng() * w;
            const y = rng() * h * 0.66;
            const r = 0.6 + rng() * 1.6;
            ctx.fillStyle = envWithAlpha('#ffffff', 0.35 + rng() * 0.55);
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
        envMountains(ctx, w, h, h * 0.54, rng, '#b8e1f0', 115, 42, 105);
        envMountains(ctx, w, h, h * 0.59, rng, '#effaff', 75, 55, 125);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
            const y = h * (0.68 + i * 0.038);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.bezierCurveTo(w * 0.25, y - 10, w * 0.55, y + 10, w, y - 4);
            ctx.stroke();
        }
        ctx.restore();
        return;
    }
    if (style === 'desert') {
        envVerticalGradient(ctx, w, h, [[0, '#3d7fbe'], [0.26, '#84b9d8'], [0.44, '#e8d4a8'], [0.5, '#f6ddb0'], [0.56, '#d69b56'], [0.78, '#b17338'], [1, '#74451f']]);
        envGlow(ctx, w * 0.7, h * 0.2, 170, '#fff0bd', 0.8);
        envDisc(ctx, w * 0.7, h * 0.2, 30, '#fff6d8');
        envCloudStreaks(ctx, w, h, rng, 12, '#f2deb8', 0.28);
        envDunes(ctx, w, h, rng, h * 0.56, '#dfa763', 18, 3.2, 0.8);
        envDunes(ctx, w, h, rng, h * 0.66, '#c88b4b', 26, 2.4, 2.1);
        envDunes(ctx, w, h, rng, h * 0.79, '#a76a35', 34, 1.8, 4.2);
        envDunes(ctx, w, h, rng, h * 0.93, '#855027', 28, 1.3, 1.1);
        return;
    }
    if (style === 'volcanic') {
        envVerticalGradient(ctx, w, h, [[0, '#0f0708'], [0.26, '#2b0d0c'], [0.43, '#651b12'], [0.5, '#d4471b'], [0.55, '#3a0d09'], [0.78, '#1e0706'], [1, '#0c0303']]);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        envGlow(ctx, w * 0.42, h * 0.53, 230, '#ff6a22', 0.45);
        envGlow(ctx, w * 0.82, h * 0.55, 160, '#ff4a18', 0.35);
        ctx.restore();
        envClouds(ctx, w, h, rng, { count: 32, y0: h * 0.02, y1: h * 0.46, color: '#1d1516', alpha: 0.75, minR: 55, maxR: 175 });
        envClouds(ctx, w, h, rng, { count: 14, y0: h * 0.14, y1: h * 0.44, color: '#6b2316', alpha: 0.35, minR: 45, maxR: 140 });
        envMountains(ctx, w, h, h * 0.58, rng, '#120607', 125, 32, 80);
        envMountains(ctx, w, h, h * 0.66, rng, '#080304', 90, 42, 100);
        envCracks(ctx, w, h, rng, 22, '#ff8a3d', '#ff4a14');
        for (let i = 0; i < 130; i++) {
            const x = rng() * w;
            const y = h * (0.2 + rng() * 0.68);
            ctx.fillStyle = envWithAlpha('#ff9a45', 0.4 + rng() * 0.5);
            ctx.beginPath(); ctx.arc(x, y, 0.8 + rng() * 2.4, 0, Math.PI * 2); ctx.fill();
        }
        return;
    }
    if (style === 'ocean') {
        envVerticalGradient(ctx, w, h, [[0, '#0b4b86'], [0.24, '#2c8cc5'], [0.44, '#9de7f2'], [0.5, '#dafaff'], [0.525, '#3aa8c2'], [0.7, '#16728e'], [1, '#083d56']]);
        envGlow(ctx, w * 0.26, h * 0.18, 160, '#ffffff', 0.75);
        envDisc(ctx, w * 0.26, h * 0.18, 27, '#fffef0');
        envClouds(ctx, w, h, rng, { count: 26, y0: h * 0.08, y1: h * 0.44, color: '#ffffff', alpha: 0.48, minR: 30, maxR: 120 });
        ctx.save();
        for (let i = 0; i < 20; i++) {
            const y = h * (0.56 + i * 0.022);
            ctx.strokeStyle = envWithAlpha('#c6f7ff', 0.08 + rng() * 0.22);
            ctx.lineWidth = 1.5 + rng() * 2.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.bezierCurveTo(w * 0.25, y - 12, w * 0.5, y + 12, w * 0.75, y - 5);
            ctx.bezierCurveTo(w * 0.86, y - 9, w * 0.94, y + 5, w, y);
            ctx.stroke();
        }
        ctx.restore();
        return;
    }
    if (style === 'storm') {
        envVerticalGradient(ctx, w, h, [[0, '#151c24'], [0.28, '#2d3b47'], [0.48, '#4d606f'], [0.52, '#26323d'], [0.72, '#17222b'], [1, '#0a1016']]);
        envClouds(ctx, w, h, rng, { count: 46, y0: h * 0.0, y1: h * 0.47, color: '#1b252f', alpha: 0.75, minR: 55, maxR: 190 });
        envClouds(ctx, w, h, rng, { count: 26, y0: h * 0.08, y1: h * 0.43, color: '#7b91a3', alpha: 0.32, minR: 48, maxR: 155 });
        envLightning(ctx, w * 0.72, h * 0.12, h * 0.56, rng, '#a9d6ff');
        envLightning(ctx, w * 0.27, h * 0.19, h * 0.5, rng, '#9cc9ff');
        envMountains(ctx, w, h, h * 0.57, rng, '#111a22', 85, 35, 95);
        envRain(ctx, w, h, rng, 260, '#c0d8e8');
        return;
    }
    if (style === 'gasgiant') {
        ctx.fillStyle = '#b97f4a';
        ctx.fillRect(0, 0, w, h);
        const bandColors = ['#e8c082', '#b6733d', '#f1d59d', '#8a532e', '#d99a58', '#c98a4e', '#f5dfb2', '#9d6137'];
        const bands = 26;
        for (let i = 0; i < bands; i++) {
            const y0 = (i / bands) * h;
            const bh = h / bands + 4;
            const color = bandColors[i % bandColors.length];
            const phase = rng() * Math.PI * 2;
            const amp = 5 + rng() * 12;
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.65 + rng() * 0.3;
            ctx.beginPath();
            ctx.moveTo(0, y0);
            for (let x = 0; x <= w; x += 16) {
                ctx.lineTo(x, y0 + Math.sin((x / w) * Math.PI * 2 * 2 + phase) * amp);
            }
            for (let x = w; x >= 0; x -= 16) {
                ctx.lineTo(x, y0 + bh + Math.sin((x / w) * Math.PI * 2 * 2 + phase + 0.6) * amp);
            }
            ctx.closePath();
            ctx.fill();
        }
        ctx.globalAlpha = 1;
        // Great storm oval.
        ctx.save();
        ctx.translate(w * 0.28, h * 0.38);
        for (let i = 0; i < 5; i++) {
            ctx.strokeStyle = envWithAlpha(i % 2 ? '#7a3b1e' : '#f6d49a', 0.65);
            ctx.lineWidth = 7 - i;
            ctx.beginPath();
            ctx.ellipse(0, 0, 105 - i * 16, 44 - i * 7, -0.08, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillStyle = '#a9522a';
        ctx.beginPath();
        ctx.ellipse(0, 0, 38, 16, -0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        envGlow(ctx, w * 0.76, h * 0.24, 150, '#fff4d5', 0.45);
        return;
    }
    if (style === 'iceworld') {
        envVerticalGradient(ctx, w, h, [[0, '#03142d'], [0.26, '#0a406a'], [0.44, '#54cfe9'], [0.5, '#d4fbff'], [0.58, '#49b6d8'], [0.8, '#0f334a'], [1, '#071a2a']]);
        envGlow(ctx, w * 0.3, h * 0.22, 180, '#d8fbff', 0.65);
        envDisc(ctx, w * 0.3, h * 0.22, 34, '#f2ffff');
        envAurora(ctx, w, h, rng, ['#7fe9ff', '#a8b8ff', '#d8ffff']);
        envStars(ctx, w, h, rng, 130, 0.45, '#e6fbff');
        envCrystals(ctx, w, h, rng, h * 0.67, ['#8ff4ff', '#46b6e6', '#d9ffff', '#6ad4f5'], 28, 80, 230);
        envMountains(ctx, w, h, h * 0.72, rng, '#aeeaf7', 60, 40, 105);
        for (let i = 0; i < 110; i++) {
            const x = rng() * w;
            const y = rng() * h * 0.7;
            ctx.fillStyle = envWithAlpha('#ffffff', 0.35 + rng() * 0.55);
            ctx.beginPath(); ctx.arc(x, y, 0.6 + rng() * 1.6, 0, Math.PI * 2); ctx.fill();
        }
        return;
    }
    if (style === 'lava') {
        envVerticalGradient(ctx, w, h, [[0, '#0a0303'], [0.26, '#260706'], [0.43, '#7c190a'], [0.5, '#ff5a1a'], [0.56, '#5c1007'], [0.8, '#200403'], [1, '#0a0202']]);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        envGlow(ctx, w * 0.55, h * 0.52, 260, '#ff5a12', 0.5);
        envGlow(ctx, w * 0.18, h * 0.55, 170, '#ff3b0a', 0.35);
        ctx.restore();
        envClouds(ctx, w, h, rng, { count: 30, y0: h * 0.0, y1: h * 0.44, color: '#1a0b0a', alpha: 0.75, minR: 50, maxR: 170 });
        envClouds(ctx, w, h, rng, { count: 12, y0: h * 0.12, y1: h * 0.42, color: '#b02c12', alpha: 0.28, minR: 44, maxR: 130 });
        envMountains(ctx, w, h, h * 0.55, rng, '#160605', 105, 34, 85);
        envCracks(ctx, w, h, rng, 30, '#ffb347', '#ff4a10');
        for (let i = 0; i < 180; i++) {
            const x = rng() * w;
            const y = h * (0.18 + rng() * 0.76);
            ctx.fillStyle = envWithAlpha(i % 3 === 0 ? '#ffd166' : '#ff7a26', 0.45 + rng() * 0.5);
            ctx.beginPath(); ctx.arc(x, y, 0.7 + rng() * 2.6, 0, Math.PI * 2); ctx.fill();
        }
        return;
    }
    if (style === 'jungle') {
        envVerticalGradient(ctx, w, h, [[0, '#0d2a28'], [0.25, '#1e5948'], [0.43, '#7cc687'], [0.5, '#d9f0ae'], [0.56, '#35713c'], [0.78, '#194026'], [1, '#0a2012']]);
        envGlow(ctx, w * 0.42, h * 0.32, 190, '#fff0a0', 0.6);
        envDisc(ctx, w * 0.42, h * 0.32, 42, '#fff4bd');
        envClouds(ctx, w, h, rng, { count: 24, y0: h * 0.04, y1: h * 0.42, color: '#d8f9db', alpha: 0.32, minR: 40, maxR: 150 });
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 7; i++) {
            ctx.strokeStyle = envWithAlpha('#fff2a8', 0.07 + rng() * 0.05);
            ctx.lineWidth = 28 + rng() * 42;
            ctx.beginPath();
            ctx.moveTo(w * (0.15 + i * 0.12), h * 0.1);
            ctx.lineTo(w * (0.08 + i * 0.14), h * 0.62);
            ctx.stroke();
        }
        ctx.restore();
        // Layered canopy.
        for (let layer = 0; layer < 3; layer++) {
            const baseY = h * (0.55 + layer * 0.06);
            const cols = ['#1f4e2f', '#143a23', '#0b2717'];
            for (let i = 0; i < 45; i++) {
                const x = rng() * w;
                const r = 20 + rng() * 55;
                const y = baseY + rng() * 26;
                ctx.fillStyle = cols[layer];
                ctx.beginPath();
                ctx.ellipse(x, y, r, r * 0.62, 0, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        return;
    }
    if (style === 'alien') {
        envVerticalGradient(ctx, w, h, [[0, '#150a36'], [0.24, '#47197a'], [0.42, '#b248d8'], [0.5, '#ff8ad8'], [0.57, '#3a1a5c'], [0.8, '#1c0b38'], [1, '#09041a']]);
        envClouds(ctx, w, h, rng, { count: 22, y0: h * 0.04, y1: h * 0.46, color: '#ff6ad9', alpha: 0.22, minR: 50, maxR: 175 });
        envClouds(ctx, w, h, rng, { count: 18, y0: h * 0.1, y1: h * 0.44, color: '#5ce6ff', alpha: 0.18, minR: 45, maxR: 150 });
        envStars(ctx, w, h, rng, 170, 0.48, '#ffe6ff');
        envGlow(ctx, w * 0.68, h * 0.2, 115, '#bff6ff', 0.55);
        envDisc(ctx, w * 0.68, h * 0.2, 24, '#dffbff');
        envDisc(ctx, w * 0.69, h * 0.21, 9, '#bfe8f2');
        envGlow(ctx, w * 0.28, h * 0.28, 85, '#ffc2f2', 0.6);
        envDisc(ctx, w * 0.28, h * 0.28, 18, '#ffe0fa');
        envCrystals(ctx, w, h, rng, h * 0.64, ['#ff6ad9', '#8a5cff', '#4ce6ff', '#c084ff'], 24, 70, 195);
        for (let i = 0; i < 120; i++) {
            const x = rng() * w;
            const y = h * (0.2 + rng() * 0.65);
            ctx.fillStyle = envWithAlpha(i % 2 ? '#ffb3f0' : '#8ff4ff', 0.35 + rng() * 0.5);
            ctx.beginPath(); ctx.arc(x, y, 0.8 + rng() * 2.2, 0, Math.PI * 2); ctx.fill();
        }
        return;
    }
    if (style === 'toxic') {
        envVerticalGradient(ctx, w, h, [[0, '#1c2806'], [0.25, '#465e0e'], [0.43, '#95b928'], [0.5, '#e6ff7a'], [0.56, '#6a8a1a'], [0.8, '#31470a'], [1, '#121a03']]);
        envGlow(ctx, w * 0.62, h * 0.25, 190, '#f2ff9a', 0.62);
        envDisc(ctx, w * 0.62, h * 0.25, 34, '#f6ffb5');
        envClouds(ctx, w, h, rng, { count: 30, y0: h * 0.02, y1: h * 0.44, color: '#d8f760', alpha: 0.28, minR: 45, maxR: 165 });
        envClouds(ctx, w, h, rng, { count: 22, y0: h * 0.1, y1: h * 0.46, color: '#55700e', alpha: 0.42, minR: 55, maxR: 160 });
        envBubbles(ctx, w, h, rng, 70, '#e8ff8a');
        envDunes(ctx, w, h, rng, h * 0.58, '#5f7f16', 18, 2.8, 0.5);
        envDunes(ctx, w, h, rng, h * 0.7, '#425c0e', 26, 2.1, 2.6);
        envDunes(ctx, w, h, rng, h * 0.84, '#2c3f08', 30, 1.5, 4.6);
        return;
    }
    if (style === 'void') {
        envVerticalGradient(ctx, w, h, [[0, '#010004'], [0.28, '#07031a'], [0.48, '#150a33'], [0.55, '#080316'], [1, '#020108']]);
        envStars(ctx, w, h, rng, 420, 0.72, '#ffffff');
        envStars(ctx, w, h, rng, 90, 0.64, '#c6a8ff');
        const cx = w * 0.5;
        const cy = h * 0.34;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        envGlow(ctx, cx, cy, 230, '#7a3dff', 0.32);
        ctx.translate(cx, cy);
        ctx.rotate(-0.22);
        const disk = ctx.createLinearGradient(-260, 0, 260, 0);
        disk.addColorStop(0, 'rgba(255,140,80,0)');
        disk.addColorStop(0.24, 'rgba(255,145,60,0.6)');
        disk.addColorStop(0.5, 'rgba(255,235,190,0.95)');
        disk.addColorStop(0.76, 'rgba(190,120,255,0.65)');
        disk.addColorStop(1, 'rgba(190,120,255,0)');
        ctx.strokeStyle = disk;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.ellipse(0, 0, 260, 62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 5;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.ellipse(0, 0, 205, 47, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.arc(0, 0, 76, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,180,0.55)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 78, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        envMountains(ctx, w, h, h * 0.58, rng, '#05020d', 65, 45, 120);
        return;
    }
    // Crystal exoplanet (default for any unknown style).
    envVerticalGradient(ctx, w, h, [[0, '#080d2c'], [0.24, '#282575'], [0.4, '#6348f2'], [0.48, '#ff6ad5'], [0.52, '#5af0ff'], [0.58, '#17143c'], [0.82, '#0b0a24'], [1, '#040515']]);
    envAurora(ctx, w, h, rng, ['#5af0ff', '#ff6ad5', '#9d7aff', '#6affc8']);
    envStars(ctx, w, h, rng, 230, 0.62, '#ffffff');
    envGlow(ctx, w * 0.26, h * 0.2, 120, '#bff8ff', 0.65);
    envDisc(ctx, w * 0.26, h * 0.2, 24, '#e8feff');
    envGlow(ctx, w * 0.74, h * 0.27, 100, '#ffd1f6', 0.6);
    envDisc(ctx, w * 0.74, h * 0.27, 19, '#fff0fb');
    envCrystals(ctx, w, h, rng, h * 0.65, ['#ff6ad5', '#5af0ff', '#9d7aff', '#d8b3ff', '#7affd4'], 30, 80, 235);
    envMountains(ctx, w, h, h * 0.71, rng, '#211a4d', 55, 42, 105);
    for (let i = 0; i < 130; i++) {
        const x = rng() * w;
        const y = rng() * h * 0.72;
        ctx.fillStyle = envWithAlpha(i % 3 === 0 ? '#ffd1f6' : (i % 3 === 1 ? '#aef8ff' : '#ffffff'), 0.35 + rng() * 0.55);
        ctx.beginPath(); ctx.arc(x, y, 0.6 + rng() * 1.8, 0, Math.PI * 2); ctx.fill();
    }
}

function getEnvironmentPresetTexture(preset) {
    if (environmentTextureCache.has(preset.id)) return environmentTextureCache.get(preset.id);
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    drawEnvironmentSky(ctx, canvas.width, canvas.height, preset, createEnvironmentRng(preset.id));
    const tex = new THREE.CanvasTexture(canvas);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    environmentTextureCache.set(preset.id, tex);
    return tex;
}

function getEnvironmentPreset(presetId) {
    return ENVIRONMENT_PRESETS.find(p => p.id === presetId) || ENVIRONMENT_PRESETS[0];
}

function applyEnvironmentLights(preset) {
    if (!preset) return;
    if (envAmbientLight) {
        envAmbientLight.color.setHex(preset.ambient.color);
        envAmbientLight.intensity = preset.ambient.intensity;
    }
    if (envHemiLight) {
        envHemiLight.color.setHex(preset.hemi.sky);
        envHemiLight.groundColor.setHex(preset.hemi.ground);
        envHemiLight.intensity = preset.hemi.intensity;
    }
    if (envDirLight) {
        envDirLight.color.setHex(preset.sun.color);
        envDirLight.intensity = preset.sun.intensity;
        envDirLight.position.set(preset.sun.pos[0], preset.sun.pos[1], preset.sun.pos[2]);
    }
}

function applyEnvironment(presetId) {
    const preset = getEnvironmentPreset(presetId);
    currentEnvironmentPresetId = preset.id;
    if (!scene) return;
    applyEnvironmentLights(preset);
    if (preset.fog) scene.fog = new THREE.Fog(preset.fog.color, preset.fog.near, preset.fog.far);
    else scene.fog = null;
    const skyboxUrl = (levelConfig && levelConfig.environment && levelConfig.environment.skyboxUrl) || '';
    if (!skyboxUrl || !skyboxTexture) {
        const tex = getEnvironmentPresetTexture(preset);
        scene.background = tex;
        scene.environment = tex;
    }
}

function applySkybox(url) {
    url = url || '';
    if (url === skyboxRequestedUrl && (url === '' || skyboxTexture || skyboxLoading)) return;
    skyboxRequestedUrl = url;
    const seq = ++skyboxLoadSeq;
    if (!url) {
        skyboxLoading = false;
        if (skyboxTexture) { skyboxTexture.dispose(); skyboxTexture = null; }
        if (scene) {
            applyEnvironment(levelConfig && levelConfig.environment ? levelConfig.environment.preset : null);
        }
        return;
    }
    skyboxLoading = true;
    skyboxLoader.load(url, (tex) => {
        if (seq !== skyboxLoadSeq) { tex.dispose(); return; }
        skyboxLoading = false;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        if (skyboxTexture) skyboxTexture.dispose();
        skyboxTexture = tex;
        if (scene) {
            scene.background = tex;
            scene.environment = tex;
        }
    }, undefined, (err) => {
        if (seq !== skyboxLoadSeq) return;
        skyboxLoading = false;
        skyboxRequestedUrl = '';
        console.error('Failed to load skybox', err);
    });
}

function syncEnvironmentUI() {
    const env = (levelConfig && levelConfig.environment) || {};
    const activePreset = getEnvironmentPreset(env.preset).id;
    document.querySelectorAll('.env-preset-btn').forEach(btn => {
        const active = btn.dataset.preset === activePreset;
        btn.classList.toggle('btn-warning', active);
        btn.classList.toggle('btn-outline-light', !active);
    });
    const url = env.skyboxUrl || '';
    const preview = document.getElementById('skyboxPreview');
    const img = document.getElementById('skyboxPreviewImg');
    if (preview) preview.style.display = url ? 'block' : 'none';
    if (img) {
        if (url) img.src = url; else img.removeAttribute('src');
    }
}

function setupEnvironmentUI() {
    const grid = document.getElementById('environmentPresetGrid');
    if (grid && !grid.dataset.bound) {
        grid.dataset.bound = '1';
        grid.innerHTML = '';
        ENVIRONMENT_PRESETS.forEach(preset => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-sm btn-outline-light env-preset-btn';
            btn.dataset.preset = preset.id;
            btn.title = preset.name;
            btn.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:5px 2px;font-size:9px;line-height:1.1;min-height:48px;';
            const emoji = document.createElement('span');
            emoji.style.cssText = 'font-size:19px;line-height:1;';
            emoji.textContent = preset.emoji;
            const label = document.createElement('span');
            label.textContent = preset.name;
            btn.append(emoji, label);
            btn.addEventListener('click', () => {
                pushUndoState();
                levelConfig.environment = levelConfig.environment || {};
                levelConfig.environment.preset = preset.id;
                applyEnvironment(preset.id);
                syncEnvironmentUI();
            });
            grid.appendChild(btn);
        });
    }
    const form = document.getElementById('skyboxForm');
    const fileInput = document.getElementById('skyboxFile');
    const status = document.getElementById('skyboxStatus');
    const uploadBtn = document.getElementById('skyboxUploadBtn');
    if (form && !form.dataset.bound) {
        form.dataset.bound = '1';
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const file = fileInput && fileInput.files ? fileInput.files[0] : null;
            if (!file) {
                if (status) status.textContent = 'Choose an image first';
                return;
            }
            if (uploadBtn) uploadBtn.disabled = true;
            if (status) status.textContent = 'Uploading…';
            try {
                const fd = new FormData();
                fd.append('file', file);
                const res = await fetch('/api/skybox', { method: 'POST', body: fd });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.error || 'Upload failed');
                pushUndoState();
                levelConfig.environment = levelConfig.environment || {};
                levelConfig.environment.skyboxUrl = data.url;
                applySkybox(data.url);
                syncEnvironmentUI();
                if (fileInput) fileInput.value = '';
                if (status) status.textContent = 'Skybox uploaded';
                try { await persistLevelConfig(); } catch (err) {}
            } catch (err) {
                if (status) status.textContent = err.message || 'Upload failed';
                alert('Skybox upload failed: ' + (err.message || 'unknown error'));
            } finally {
                if (uploadBtn) uploadBtn.disabled = false;
            }
        });
    }
    const clearBtn = document.getElementById('clearSkyboxBtn');
    if (clearBtn && !clearBtn.dataset.bound) {
        clearBtn.dataset.bound = '1';
        clearBtn.addEventListener('click', async () => {
            pushUndoState();
            if (levelConfig.environment) levelConfig.environment.skyboxUrl = '';
            applySkybox('');
            syncEnvironmentUI();
            if (status) status.textContent = 'Skybox removed';
            try { await persistLevelConfig(); } catch (err) {}
        });
    }
}

const params = {
    gravity: 25,
    friction: 0.4,
    restitution: 0.2,
    linearDamping: 0.05,
    angularDamping: 0.1,
    camSpeed: 0.008,
    timeScale: 2
};

async function init() {
    const canvas = document.getElementById('canvas');
    if (document.fonts) {
        try { await document.fonts.load('24pt Tandysoft'); } catch (e) {}
    }
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87CEEB);

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 20000);
    camera.position.set(0, 220, 120);
    camera.lookAt(0, 90, 0);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(renderScale);
    renderer.setSize(window.innerWidth, window.innerHeight);

    envAmbientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(envAmbientLight);
    envHemiLight = new THREE.HemisphereLight(0x87CEEB, 0x3a6b2a, 0.2);
    scene.add(envHemiLight);
    envDirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    envDirLight.position.set(80, 200, 80);
    scene.add(envDirLight);

    world = new CANNON.World();
    world.gravity.set(0, -params.gravity, 0);
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.broadphase.axisIndex = 2;
    world.solver.iterations = 7;

    await loadLevelConfig();
    applyPhysics();
    buildChutes();
    const pc = (levelConfig && levelConfig.preStartCamera) || { pos: { x: 0, y: 220, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    camera.position.set(pc.pos.x, pc.pos.y, pc.pos.z);
    camera.lookAt(pc.look.x, pc.look.y, pc.look.z);
    createEnemies();
    await loadPlayers();
    bindSliders();
    setupSettingsUI();
    const nameToggle = document.getElementById('showNames');
    if (nameToggle) {
        nameToggle.checked = showPlayerNames;
        nameToggle.addEventListener('change', () => {
            showPlayerNames = nameToggle.checked;
            localStorage.setItem('showPlayerNames', showPlayerNames ? '1' : '0');
            refreshNameSprites();
        });
    }
    const linesToggle = document.getElementById('showLines');
    if (linesToggle) {
        linesToggle.checked = showLines;
        linesToggle.addEventListener('change', () => {
            showLines = linesToggle.checked;
            localStorage.setItem('showLines', showLines ? '1' : '0');
        });
    }
    const btn = document.getElementById('startRaceBtn');
    if (btn) btn.addEventListener('click', window.startRace);
    const edit3dBtn = document.getElementById('edit3dBtn');
    if (edit3dBtn) edit3dBtn.addEventListener('click', enter3DEdit);
    const exit3dBtn = document.getElementById('exit3dEditBtn');
    if (exit3dBtn) exit3dBtn.addEventListener('click', exit3DEdit);
    window.addEventListener('keydown', (e) => {
        if (!editorEnabled) return;
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
            if (undoLastEditorAction()) e.preventDefault();
            return;
        }
        if (!edit3d) return;
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        const target = e.target;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
        if (getEdit3DSelectionList().length === 0 && selectedPointIndex < 0 && selectedCameraPathIndex < 0) return;
        e.preventDefault();
        deleteSelectedEditorItem();
    });
    const isUndoField = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') && t.type !== 'file';
    window.addEventListener('focusin', (e) => {
        if (editorEnabled && isUndoField(e.target)) undoFieldArmed = e.target;
    });
    window.addEventListener('pointerdown', (e) => {
        if (editorEnabled && isUndoField(e.target)) undoFieldArmed = e.target;
    }, true);
    window.addEventListener('input', (e) => {
        if (!editorEnabled) return;
        if (undoFieldArmed === e.target) {
            pushUndoState();
            undoFieldArmed = null;
        }
    }, true);
    window.addEventListener('change', (e) => {
        if (!editorEnabled) return;
        if (undoFieldArmed === e.target) {
            pushUndoState();
            undoFieldArmed = null;
        }
    }, true);
    const canvas3d = document.getElementById('canvas');
    if (canvas3d) {
        canvas3d.addEventListener('pointerdown', onEdit3DPointerDown);
        canvas3d.addEventListener('pointermove', onEdit3DPointerMove);
        canvas3d.addEventListener('dblclick', onEdit3DDoubleClick);
        window.addEventListener('pointerup', onEdit3DPointerUp);
        canvas3d.addEventListener('wheel', onEdit3DWheel, { passive: false });
        canvas3d.addEventListener('contextmenu', e => { if (edit3d) e.preventDefault(); });
        canvas3d.addEventListener('auxclick', e => { if (edit3d && e.button === 1) e.preventDefault(); });
    }
    const endBtn = document.getElementById('endRaceBtn');
    if (endBtn) {
        endBtn.addEventListener('click', () => {
            if (raceStarted && !raceFinished) {
                raceFinished = true;
                finishedPlayers = [];
                endRaceEarly();
            }
        });
    }
    const editBtn = document.getElementById('editLevelBtn');
    if (editBtn) editBtn.addEventListener('click', enter3DEdit);
    document.querySelectorAll('.fork-level-btn').forEach(btn => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = '1';
        btn.addEventListener('click', forkLevelAndEdit);
    });
    applyLevelPermissionsUI();
    animate();
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('edit') === '1' && canEditLevel) {
        enter3DEdit();
    }
}

function bezierPoint(p0, c1, c2, p3, t) {
    const mt = 1 - t;
    const a = mt * mt * mt;
    const b = 3 * mt * mt * t;
    const c = 3 * mt * t * t;
    const d = t * t * t;
    return {
        x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
        y: a * (p0.y ?? 0) + b * (c1.y ?? 0) + c * (c2.y ?? 0) + d * (p3.y ?? 0),
        z: a * p0.z + b * c1.z + c * c2.z + d * p3.z
    };
}

// 2D centripetal Catmull-Rom handles of segment i (used by the 2D editor).
function segmentControls(points, i) {
    const p0 = points[i];
    const p3 = points[i + 1];
    const prev = points[i - 1];
    const next = points[i + 2];
    const P1 = { x: p0.x, z: p0.z };
    const P2 = { x: p3.x, z: p3.z };
    const P0 = prev
        ? { x: prev.x, z: prev.z }
        : { x: 2 * P1.x - P2.x, z: 2 * P1.z - P2.z };
    const P3 = next
        ? { x: next.x, z: next.z }
        : { x: 2 * P2.x - P1.x, z: 2 * P2.z - P1.z };
    const dist = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.z - a.z)));
    const d0 = dist(P0, P1), d1 = dist(P1, P2), d2 = dist(P2, P3);
    const t1 = d0, t2 = t1 + d1, t3 = t2 + d2;
    const tx1 = (t2 - t1) * ((P1.x - P0.x) / t1 - (P2.x - P0.x) / t2 + (P2.x - P1.x) / d1);
    const tz1 = (t2 - t1) * ((P1.z - P0.z) / t1 - (P2.z - P0.z) / t2 + (P2.z - P1.z) / d1);
    const tx2 = (t2 - t1) * ((P2.x - P1.x) / d1 - (P3.x - P1.x) / (t3 - t1) + (P3.x - P2.x) / d2);
    const tz2 = (t2 - t1) * ((P2.z - P1.z) / d1 - (P3.z - P1.z) / (t3 - t1) + (P3.z - P2.z) / d2);

    let c1 = { x: P1.x + tx1 / 3, z: P1.z + tz1 / 3 };
    let c2 = { x: P2.x - tx2 / 3, z: P2.z - tz2 / 3 };
    if (p0.handleOut) {
        c1 = { x: p0.x + p0.handleOut.x, z: p0.z + p0.handleOut.z };
    }
    if (p3.handleIn) {
        c2 = { x: p3.x + p3.handleIn.x, z: p3.z + p3.handleIn.z };
    }
    return { c1, c2 };
}

function effectiveHandles(points, i) {
    const p = points[i];
    if (!p) return { handleIn: null, handleOut: null };
    let handleIn = null;
    let handleOut = null;
    if (i > 0) {
        const c = segmentControls(points, i - 1).c2;
        handleIn = { x: c.x - p.x, z: c.z - p.z };
    }
    if (i < points.length - 1) {
        const c = segmentControls(points, i).c1;
        handleOut = { x: c.x - p.x, z: c.z - p.z };
    }
    return { handleIn, handleOut };
}

// Cumulative xz arc length at each control point of the smooth plan-view curve.
function computeXZControlArcLengths(points) {
    const n = points.length;
    const out = new Array(n).fill(0);
    if (n < 2) return out;
    let total = 0;
    for (let i = 0; i < n - 1; i++) {
        const p0 = points[i];
        const p3 = points[i + 1];
        const { c1, c2 } = segmentControls(points, i);
        const steps = 32;
        let prev = { x: p0.x, z: p0.z };
        for (let k = 1; k <= steps; k++) {
            const p = bezierPoint(p0, c1, c2, p3, k / steps);
            total += Math.hypot(p.x - prev.x, p.z - prev.z);
            prev = p;
        }
        out[i + 1] = total;
    }
    return out;
}

// Resolve per-point y, width, roll and slope values, deriving y from slope where unset.
function resolveChuteControlPoints(chute, rawPts) {
    const defaultWidth = chute.defaultWidth != null ? Number(chute.defaultWidth) : 18;
    const defaultSlope = chute.defaultSlope != null ? Number(chute.defaultSlope) : 9;
    const startY = chute.startY != null ? Number(chute.startY) : 180;
    const prelim = [];
    for (let i = 0; i < rawPts.length; i++) {
        const p = rawPts[i];
        prelim.push({
            x: Number(p.x) || 0,
            z: Number(p.z) || 0,
            width: p.width != null ? Number(p.width) : defaultWidth,
            slope: p.slope != null ? Number(p.slope) : defaultSlope,
            roll: p.roll != null ? Number(p.roll) : 0,
            handleIn: p.handleIn || null,
            handleOut: p.handleOut || null,
            explicitY: p.y != null && p.y !== '' ? Number(p.y) : null,
            srcIndex: i
        });
    }
    const xzArc = computeXZControlArcLengths(prelim);
    const resolved = [];
    for (let i = 0; i < prelim.length; i++) {
        const p = prelim[i];
        let y;
        if (p.explicitY != null && Number.isFinite(p.explicitY)) {
            y = p.explicitY;
        } else if (i === 0) {
            y = startY;
        } else {
            const prev = prelim[i - 1];
            const prevY = resolved.length ? resolved[resolved.length - 1].y : startY;
            const ds = Math.max(0, xzArc[i] - xzArc[i - 1]);
            const avgSlope = (prev.slope + p.slope) / 2;
            y = prevY - ds * Math.tan((avgSlope * Math.PI) / 180);
        }
        const point = { x: p.x, y, z: p.z, width: p.width, slope: p.slope, roll: p.roll, handleIn: p.handleIn, handleOut: p.handleOut, srcIndex: p.srcIndex };
        const last = resolved[resolved.length - 1];
        if (last && Math.hypot(point.x - last.x, point.y - last.y, point.z - last.z) < 1e-4) {
            last.width = point.width;
            last.roll = point.roll;
            last.slope = point.slope;
            if (point.handleIn) last.handleIn = point.handleIn;
            continue;
        }
        resolved.push(point);
    }
    return resolved;
}

// Build smooth 3D cubic Bezier segments through the control points using
// centripetal Catmull-Rom tangents (avoids overshoot and hard corners).
function buildChuteSegments3D(pts) {
    const segs = [];
    const n = pts.length;
    const P = (p) => ({ x: p.x, y: p.y, z: p.z });
    const dist = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)));
    for (let i = 0; i < n - 1; i++) {
        const p1 = P(pts[i]);
        const p2 = P(pts[i + 1]);
        const p0 = i > 0 ? P(pts[i - 1]) : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y, z: 2 * p1.z - p2.z };
        const p3 = i + 2 < n ? P(pts[i + 2]) : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y, z: 2 * p2.z - p1.z };
        const d0 = dist(p0, p1), d1 = dist(p1, p2), d2 = dist(p2, p3);
        const t1 = d0, t2 = t1 + d1, t3 = t2 + d2;
        const tx1 = (t2 - t1) * ((p1.x - p0.x) / t1 - (p2.x - p0.x) / t2 + (p2.x - p1.x) / d1);
        const ty1 = (t2 - t1) * ((p1.y - p0.y) / t1 - (p2.y - p0.y) / t2 + (p2.y - p1.y) / d1);
        const tz1 = (t2 - t1) * ((p1.z - p0.z) / t1 - (p2.z - p0.z) / t2 + (p2.z - p1.z) / d1);
        const tx2 = (t2 - t1) * ((p2.x - p1.x) / d1 - (p3.x - p1.x) / (t3 - t1) + (p3.x - p2.x) / d2);
        const ty2 = (t2 - t1) * ((p2.y - p1.y) / d1 - (p3.y - p1.y) / (t3 - t1) + (p3.y - p2.y) / d2);
        const tz2 = (t2 - t1) * ((p2.z - p1.z) / d1 - (p3.z - p1.z) / (t3 - t1) + (p3.z - p2.z) / d2);
        const c1 = { x: p1.x + tx1 / 3, y: p1.y + ty1 / 3, z: p1.z + tz1 / 3 };
        const c2 = { x: p2.x - tx2 / 3, y: p2.y - ty2 / 3, z: p2.z - tz2 / 3 };
        const hOut = pts[i].handleOut;
        if (hOut) {
            c1.x = p1.x + hOut.x;
            c1.z = p1.z + hOut.z;
            if (hOut.y != null && Number.isFinite(Number(hOut.y))) c1.y = p1.y + Number(hOut.y);
        }
        const hIn = pts[i + 1].handleIn;
        if (hIn) {
            c2.x = p2.x + hIn.x;
            c2.z = p2.z + hIn.z;
            if (hIn.y != null && Number.isFinite(Number(hIn.y))) c2.y = p2.y + Number(hIn.y);
        }
        const fromIndex = pts[i].srcIndex != null ? pts[i].srcIndex : i;
        const toIndex = pts[i + 1] && pts[i + 1].srcIndex != null ? pts[i + 1].srcIndex : i + 1;
        segs.push({ p0: p1, c1, c2, p3: p2, fromIndex, toIndex });
    }
    return segs;
}

// Monotone cubic Hermite spline (PCHIP) over sorted xs. C1 smooth, no overshoot.
function buildMonotoneSpline(xs, ys) {
    const n = xs.length;
    if (n === 0) return () => 0;
    if (n === 1) return () => ys[0];
    const h = new Array(n - 1);
    const delta = new Array(n - 1);
    for (let i = 0; i < n - 1; i++) {
        h[i] = xs[i + 1] - xs[i];
        delta[i] = h[i] > 1e-9 ? (ys[i + 1] - ys[i]) / h[i] : 0;
    }
    const m = new Array(n).fill(0);
    if (n === 2) {
        m[0] = delta[0];
        m[1] = delta[0];
    } else {
        for (let i = 1; i < n - 1; i++) {
            const d0 = delta[i - 1], d1 = delta[i];
            if (d0 * d1 <= 0) {
                m[i] = 0;
            } else {
                const w1 = 2 * h[i] + h[i - 1];
                const w2 = h[i] + 2 * h[i - 1];
                m[i] = (w1 + w2) / (w1 / d0 + w2 / d1);
            }
        }
        const endpointSlope = (d0, d1, h0, h1) => {
            if (h0 <= 1e-9) return 0;
            let v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
            if (v * d0 <= 0) v = 0;
            else if (d0 * d1 <= 0 && Math.abs(v) > 3 * Math.abs(d0)) v = 3 * d0;
            return v;
        };
        m[0] = endpointSlope(delta[0], delta[1], h[0], h[1]);
        m[n - 1] = endpointSlope(delta[n - 2], delta[n - 3], h[n - 2], h[n - 3]);
    }
    return function (s) {
        if (s <= xs[0]) return ys[0];
        if (s >= xs[n - 1]) return ys[n - 1];
        let lo = 0, hi = n - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (xs[mid] <= s) lo = mid; else hi = mid;
        }
        const i = lo;
        const dx = xs[i + 1] - xs[i];
        if (dx <= 1e-9) return ys[i];
        const t = (s - xs[i]) / dx;
        const t2 = t * t, t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1;
        const h10 = t3 - 2 * t2 + t;
        const h01 = -2 * t3 + 3 * t2;
        const h11 = t3 - t2;
        return h00 * ys[i] + h10 * dx * m[i] + h01 * ys[i + 1] + h11 * dx * m[i + 1];
    };
}

function sampleChute(chute) {
    let rawPts = chute.points;
    if (!rawPts || rawPts.length === 0) {
        const defChute = makeDefaultChute(chute);
        rawPts = defChute.points;
    }
    const pts = resolveChuteControlPoints(chute, rawPts);
    if (pts.length === 0) {
        return [{ x: 0, y: chute.startY != null ? Number(chute.startY) : 180, z: 0, width: chute.defaultWidth != null ? Number(chute.defaultWidth) : 18, roll: 0 }];
    }
    if (pts.length === 1) {
        return [{ x: pts[0].x, y: pts[0].y, z: pts[0].z, width: pts[0].width, roll: pts[0].roll }];
    }
    const segs = buildChuteSegments3D(pts);
    const dense = [];
    const cpS = new Array(pts.length).fill(0);
    let totalLen = 0;
    let prev = null;
    for (let si = 0; si < segs.length; si++) {
        const seg = segs[si];
        const polyLen =
            Math.hypot(seg.c1.x - seg.p0.x, seg.c1.y - seg.p0.y, seg.c1.z - seg.p0.z) +
            Math.hypot(seg.c2.x - seg.c1.x, seg.c2.y - seg.c1.y, seg.c2.z - seg.c1.z) +
            Math.hypot(seg.p3.x - seg.c2.x, seg.p3.y - seg.c2.y, seg.p3.z - seg.c2.z);
        const steps = Math.max(12, Math.min(128, Math.ceil(polyLen / 4)));
        if (si === 0) {
            dense.push({ x: seg.p0.x, y: seg.p0.y, z: seg.p0.z, s: 0 });
            prev = seg.p0;
            cpS[0] = 0;
        }
        for (let k = 1; k <= steps; k++) {
            const t = k / steps;
            const p = bezierPoint(seg.p0, seg.c1, seg.c2, seg.p3, t);
            totalLen += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
            dense.push({ x: p.x, y: p.y, z: p.z, s: totalLen });
            prev = p;
        }
        cpS[si + 1] = totalLen;
    }
    if (totalLen < 1e-6) {
        const a = pts[0], b = pts[pts.length - 1];
        return [
            { x: a.x, y: a.y, z: a.z, width: a.width, roll: a.roll },
            { x: b.x, y: b.y, z: b.z, width: b.width, roll: b.roll }
        ];
    }
    const widths = pts.map(p => p.width);
    const rolls = pts.map(p => p.roll);
    const widthSpline = buildMonotoneSpline(cpS, widths);
    const rollSpline = buildMonotoneSpline(cpS, rolls);
    const minWidth = Math.max(1, Math.min(...widths));
    const spacing = Math.min(8, Math.max(1.5, minWidth * 0.18));
    const maxSamples = 500;
    const count = Math.max(2, Math.min(maxSamples, Math.ceil(totalLen / spacing)));
    const actualSpacing = totalLen / count;
    const samples = [];
    let di = 0;
    for (let k = 0; k <= count; k++) {
        const target = k * actualSpacing;
        while (di < dense.length - 2 && dense[di + 1].s < target) di++;
        const a = dense[di];
        const b = dense[di + 1] || a;
        const segLen = b.s - a.s;
        const f = segLen > 1e-9 ? Math.max(0, Math.min(1, (target - a.s) / segLen)) : 0;
        samples.push({
            x: a.x + (b.x - a.x) * f,
            y: a.y + (b.y - a.y) * f,
            z: a.z + (b.z - a.z) * f,
            width: widthSpline(target),
            roll: rollSpline(target)
        });
    }
    return samples;
}

function buildFramesFromSamples(samples) {
    const worldUp = new THREE.Vector3(0, 1, 0);
    const out = [];
    let prevRight = null;
    for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const pos = new THREE.Vector3(s.x, s.y, s.z);
        const prev = samples[i - 1] || s;
        const next = samples[i + 1] || s;
        const tangent = new THREE.Vector3(next.x - prev.x, next.y - prev.y, next.z - prev.z);
        if (tangent.lengthSq() < 1e-10) tangent.set(0, 0, -1);
        tangent.normalize();

        // Keep the half-pipe opening pointing upward: derive the right vector
        // from world up every frame so roll never accumulates along the track.
        let right = new THREE.Vector3().crossVectors(tangent, worldUp);
        if (right.lengthSq() < 1e-6) {
            // Near-vertical tangent: world up is parallel to the tangent, so
            // continue smoothly from the previous frame's right vector.
            if (prevRight) {
                right.copy(prevRight).addScaledVector(tangent, -prevRight.dot(tangent));
            }
            if (right.lengthSq() < 1e-6) {
                right.set(1, 0, 0).addScaledVector(tangent, -tangent.x);
                if (right.lengthSq() < 1e-6) right.set(0, 0, 1).addScaledVector(tangent, -tangent.z);
            }
        }
        right.normalize();
        const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

        const rollDeg = s.roll || 0;
        if (rollDeg !== 0) {
            const q = new THREE.Quaternion().setFromAxisAngle(tangent, (rollDeg * Math.PI) / 180);
            right.applyQuaternion(q);
            up.applyQuaternion(q);
        }

        prevRight = right.clone();
        out.push({ pos, tangent, right, up, width: s.width, roll: rollDeg });
    }
    return out;
}

function buildFrames(curve) {
    const worldUp = new THREE.Vector3(0, 1, 0);
    let prevRight = null;
    for (let i = 0; i <= PATH_STEPS; i++) {
        const t = i / PATH_STEPS;
        const pos = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t).normalize();
        let right;
        if (i === 0) {
            right = new THREE.Vector3().crossVectors(tangent, worldUp);
            if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
            right.normalize();
        } else {
            // Parallel transport to avoid frame flipping
            right = prevRight.clone().sub(tangent.clone().multiplyScalar(prevRight.dot(tangent)));
            if (right.lengthSq() < 1e-6) {
                right = new THREE.Vector3().crossVectors(tangent, worldUp);
                if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
            }
            right.normalize();
        }
        const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
        prevRight = right.clone();
        frames.push({ pos, tangent, right, up });
    }
}

function ringPoint(frame, radius, theta) {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return new THREE.Vector3(
        frame.pos.x + frame.right.x * radius * c - frame.up.x * radius * s,
        frame.pos.y + frame.right.y * radius * c - frame.up.y * radius * s,
        frame.pos.z + frame.right.z * radius * c - frame.up.z * radius * s
    );
}

let finishPlane = null;
let finishPlaneInfo = null;

function buildChuteMesh(def) {
    const samples = sampleChute(def);
    if (samples.length < 2) return null;
    const fr = buildFramesFromSamples(samples);

    const positions = [];
    const indices = [];
    const collisionIndices = [];
    const perFrame = (RADIAL_STEPS + 1) * 2;
    const innerIdx = (i, j) => i * perFrame + j * 2;
    const outerIdx = (i, j) => i * perFrame + j * 2 + 1;
    const n = fr.length;

    for (let i = 0; i < n; i++) {
        const f = fr[i];
        const rInner = f.width * (16 / 18);
        const rOuter = f.width * (20 / 18) + 6;
        for (let j = 0; j <= RADIAL_STEPS; j++) {
            const theta = (j / RADIAL_STEPS) * Math.PI;
            const pin = ringPoint(f, rInner, theta);
            const pout = ringPoint(f, rOuter, theta);
            positions.push(pin.x, pin.y, pin.z);
            positions.push(pout.x, pout.y, pout.z);
        }
    }

    // Collide against the inner riding surface plus the end caps and side
    // rims, but not the outer shell. The rims give the top edges real
    // thickness while leaving the space behind the inner wall open, so a
    // tunneling marble cannot become trapped inside a sealed void.
    for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < RADIAL_STEPS; j++) {
            const a = innerIdx(i, j), b = innerIdx(i, j + 1);
            const c = innerIdx(i + 1, j + 1), d = innerIdx(i + 1, j);
            collisionIndices.push(a, b, c, a, c, d);
        }
    }
    for (const ci of [0, n - 1]) {
        for (let j = 0; j < RADIAL_STEPS; j++) {
            const i0 = innerIdx(ci, j), i1 = innerIdx(ci, j + 1);
            const o0 = outerIdx(ci, j), o1 = outerIdx(ci, j + 1);
            collisionIndices.push(i0, o0, o1, i0, o1, i1);
        }
    }
    for (const j of [0, RADIAL_STEPS]) {
        for (let i = 0; i < n - 1; i++) {
            const in0 = innerIdx(i, j), in1 = innerIdx(i + 1, j);
            const out0 = outerIdx(i, j), out1 = outerIdx(i + 1, j);
            collisionIndices.push(in0, out0, out1, in0, out1, in1);
        }
    }

    for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < RADIAL_STEPS; j++) {
            const a = innerIdx(i, j), b = innerIdx(i, j + 1);
            const c = innerIdx(i + 1, j + 1), d = innerIdx(i + 1, j);
            indices.push(a, b, c, a, c, d);
        }
    }
    for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < RADIAL_STEPS; j++) {
            const a = outerIdx(i, j), b = outerIdx(i, j + 1);
            const c = outerIdx(i + 1, j + 1), d = outerIdx(i + 1, j);
            indices.push(a, c, b, a, d, c);
        }
    }
    for (const ci of [0, n - 1]) {
        for (let j = 0; j < RADIAL_STEPS; j++) {
            const i0 = innerIdx(ci, j), i1 = innerIdx(ci, j + 1);
            const o0 = outerIdx(ci, j), o1 = outerIdx(ci, j + 1);
            indices.push(i0, o0, o1, i0, o1, i1);
        }
    }
    for (const j of [0, RADIAL_STEPS]) {
        for (let i = 0; i < n - 1; i++) {
            const in0 = innerIdx(i, j), in1 = innerIdx(i + 1, j);
            const out0 = outerIdx(i, j), out1 = outerIdx(i + 1, j);
            indices.push(in0, out0, out1, in0, out1, in1);
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const base = new THREE.Color(def.color);
    const emissive = base.clone().multiplyScalar(0.22);
    const material = new THREE.MeshPhongMaterial({
        color: base,
        emissive,
        emissiveIntensity: 0.35,
        shininess: 120,
        specular: 0xdcc0ff,
        side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    const trimesh = new CANNON.Trimesh(positions, collisionIndices);
    const body = new CANNON.Body({ mass: 0, shape: trimesh });
    body.material = new CANNON.Material('chute');
    world.addBody(body);

    return { samples, frames: fr, mesh, body };
}

function buildChutes() {
    chutes.forEach(c => {
        if (c.mesh) scene.remove(c.mesh);
        if (c.body) world.removeBody(c.body);
    });
    if (finishPlane) { scene.remove(finishPlane); finishPlane = null; }
    finishPlaneInfo = null;
    chutes = [];
    frames = [];
    chutePoints = [];

    levelConfig.chutes.forEach((def, index) => {
        const built = buildChuteMesh(def);
        if (!built) return;
        const startFrame = frames.length;
        frames.push(...built.frames);
        built.samples.forEach(s => chutePoints.push(new THREE.Vector3(s.x, s.y, s.z)));
        chutes.push({ def, index, startFrame, ...built });
    });

    PATH_STEPS = Math.max(1, frames.length - 1);
    chuteBody = chutes.length ? chutes[chutes.length - 1].body : null;
    createFinishLine();
    rebuildCameraPath();
}

function makeCameraPathCurve(points) {
    if (!points || points.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
    curve.arcLengthDivisions = Math.max(200, points.length * 32);
    return curve;
}

function rebuildCameraPath() {
    const points = levelConfig && levelConfig.cameraPath ? levelConfig.cameraPath : [];
    cameraPathPoints = points.map(p => new THREE.Vector3(p.x, p.y, p.z));
    cameraPathCurve = makeCameraPathCurve(cameraPathPoints);
    cameraPathLength = cameraPathCurve ? cameraPathCurve.getLength() : 0;
    cameraPathDistance = 0;
    cameraPathPointU = [];
    if (cameraPathCurve && cameraPathLength > 0 && cameraPathPoints.length > 0) {
        const samples = Math.max(200, cameraPathPoints.length * 24);
        const spaced = cameraPathCurve.getSpacedPoints(samples);
        for (const pt of cameraPathPoints) {
            let bestIdx = 0;
            let bestD = Infinity;
            for (let k = 0; k < spaced.length; k++) {
                const d = spaced[k].distanceToSquared(pt);
                if (d < bestD) { bestD = d; bestIdx = k; }
            }
            cameraPathPointU.push(bestIdx / samples);
        }
        cameraPathPointU[0] = 0;
        cameraPathPointU[cameraPathPointU.length - 1] = 1;
        for (let i = 1; i < cameraPathPointU.length; i++) {
            if (cameraPathPointU[i] < cameraPathPointU[i - 1]) cameraPathPointU[i] = cameraPathPointU[i - 1];
        }
    } else {
        const n = cameraPathPoints.length;
        cameraPathPointU = cameraPathPoints.map((_, i) => (n > 1 ? i / (n - 1) : 0));
    }
    if (editorEnabled) {
        syncCameraFramingUI();
        updateCameraPreview();
    }
}

function getCameraPathLookVec(point, index, out) {
    if (point && point.look) {
        out.set(Number(point.look.x) || 0, Number(point.look.y) || 0, Number(point.look.z) || 0);
        return out;
    }
    if (point) {
        out.set(Number(point.x) || 0, (Number(point.y) || 0) - 50, (Number(point.z) || 0) - 100);
        return out;
    }
    out.set(0, 0, 0);
    return out;
}

function evaluateCameraPathFraming(u, avg, outLook) {
    const pts = (levelConfig && levelConfig.cameraPath) || [];
    if (pts.length === 0) {
        outLook.copy(avg);
        return { fov: 75, manual: false };
    }
    if (pts.length === 1 || cameraPathPointU.length !== pts.length) {
        const p = pts[0];
        if (p && p.framing === 'manual') {
            getCameraPathLookVec(p, 0, outLook);
            return { fov: Number(p.fov) || 75, manual: true };
        }
        outLook.copy(avg);
        return { fov: 75, manual: false };
    }
    const uc = Math.max(0, Math.min(1, u));
    let i = 0;
    while (i < cameraPathPointU.length - 2 && uc > cameraPathPointU[i + 1]) i++;
    const u0 = cameraPathPointU[i];
    const u1 = cameraPathPointU[i + 1];
    const frac = u1 > u0 + 1e-9 ? Math.max(0, Math.min(1, (uc - u0) / (u1 - u0))) : 0;
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const m0 = p0 && p0.framing === 'manual';
    const m1 = p1 && p1.framing === 'manual';
    if (m0) getCameraPathLookVec(p0, i, cameraFramingLookA); else cameraFramingLookA.copy(avg);
    if (m1) getCameraPathLookVec(p1, i + 1, cameraFramingLookB); else cameraFramingLookB.copy(avg);
    outLook.lerpVectors(cameraFramingLookA, cameraFramingLookB, frac);
    const fov0 = m0 ? (Number(p0.fov) || 75) : 75;
    const fov1 = m1 ? (Number(p1.fov) || 75) : 75;
    return { fov: fov0 + (fov1 - fov0) * frac, manual: m0 || m1 };
}

function getAutoCameraLookForPathPoint(point, out) {
    if (typeof frames !== 'undefined' && Array.isArray(frames) && frames.length) {
        let best = Infinity;
        const pos = new THREE.Vector3(Number(point.x) || 0, Number(point.y) || 0, Number(point.z) || 0);
        const stride = Math.max(1, Math.floor(frames.length / 220));
        for (let i = 0; i < frames.length; i += stride) {
            const f = frames[i];
            if (!f || !f.pos) continue;
            const d = f.pos.distanceToSquared(pos);
            if (d < best) {
                best = d;
                out.copy(f.pos);
            }
        }
        if (best < Infinity) return out;
    }
    out.set(Number(point.x) || 0, (Number(point.y) || 0) - 50, (Number(point.z) || 0) - 100);
    return out;
}

let cameraPreviewRenderer = null;
let cameraPreviewCamera = null;
let cameraPreviewVisible = false;
let cameraPreviewLastRender = 0;

function ensureCameraPreviewRenderer() {
    if (cameraPreviewRenderer && cameraPreviewCamera) return true;
    const canvas = document.getElementById('cameraPreviewCanvas');
    if (!canvas) return false;
    try {
        cameraPreviewRenderer = new THREE.WebGLRenderer({ canvas, antialias: true });
        cameraPreviewRenderer.setPixelRatio(1);
        cameraPreviewRenderer.setSize(canvas.width, canvas.height, false);
        if (renderer) {
            if (renderer.outputColorSpace !== undefined) cameraPreviewRenderer.outputColorSpace = renderer.outputColorSpace;
            cameraPreviewRenderer.toneMapping = renderer.toneMapping;
            cameraPreviewRenderer.toneMappingExposure = renderer.toneMappingExposure;
        }
        cameraPreviewCamera = new THREE.PerspectiveCamera(75, canvas.width / canvas.height, 0.1, 60000);
    } catch (err) {
        console.error('Failed to create camera preview renderer', err);
        cameraPreviewRenderer = null;
        cameraPreviewCamera = null;
        return false;
    }
    return true;
}

function getSelectedCameraPathPointIndex() {
    const sels = getEdit3DSelectionList();
    for (const sel of sels) {
        if (sel && (sel.type === 'camPath' || sel.type === 'camPathLook')) {
            const idx = Number(sel.index);
            if (idx >= 0 && idx < getCameraPathPoints().length) return idx;
        }
    }
    if (!edit3dSelection && selectedCameraPathIndex >= 0 && selectedCameraPathIndex < getCameraPathPoints().length) {
        return selectedCameraPathIndex;
    }
    return -1;
}

function buildCameraPathPreviewInfo(index, isLookTarget) {
    const pts = getCameraPathPoints();
    const p = pts[index];
    if (!p) return null;
    const pos = new THREE.Vector3(Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0);
    const look = new THREE.Vector3();
    const manual = p.framing === 'manual';
    if (manual) getCameraPathLookVec(p, index, look);
    else getAutoCameraLookForPathPoint(p, look);
    const fov = manual ? Math.max(5, Math.min(170, Number(p.fov) || 75)) : 75;
    const modeLabel = manual ? (isLookTarget ? 'Manual look' : 'Manual') : 'Auto';
    const hold = manual ? Math.max(0, Number(p.hold) || 0) : 0;
    return {
        pos,
        look,
        fov,
        label: `Path point ${index + 1} · ${modeLabel} · FOV ${Math.round(fov)}°${hold > 0 ? ` · Hold ${Math.round(hold)}ms` : ''}`
    };
}

function buildNamedCameraPreviewInfo(camKey) {
    const cam = camKey === 'preStart' ? getPreStartCam() : getFinishCam();
    return {
        pos: new THREE.Vector3(Number(cam.pos.x) || 0, Number(cam.pos.y) || 0, Number(cam.pos.z) || 0),
        look: new THREE.Vector3(Number(cam.look.x) || 0, Number(cam.look.y) || 0, Number(cam.look.z) || 0),
        fov: 75,
        label: (camKey === 'preStart' ? 'Pre-start camera' : 'Finish camera') + ' · FOV 75°'
    };
}

function resolveSelectedCameraControl() {
    if (!edit3d || editorMode !== 'camera') return null;
    const sel = edit3dSelection;
    if (sel) {
        if (sel.type === 'camPos' || sel.type === 'camLook') {
            return buildNamedCameraPreviewInfo(sel.cam === 'preStart' ? 'preStart' : 'finish');
        }
        if (sel.type === 'camPath' || sel.type === 'camPathLook') {
            return buildCameraPathPreviewInfo(Number(sel.index), sel.type === 'camPathLook');
        }
        return null;
    }
    if (selectedCam === 'finish' || selectedCam === 'preStart') {
        return buildNamedCameraPreviewInfo(selectedCam);
    }
    if (selectedCameraPathIndex >= 0) {
        return buildCameraPathPreviewInfo(selectedCameraPathIndex, false);
    }
    return null;
}

function renderCameraPreviewFrame(now, force) {
    if (!cameraPreviewVisible) return;
    if (!force && now - cameraPreviewLastRender < 60) return;
    if (!ensureCameraPreviewRenderer()) return;
    const info = resolveSelectedCameraControl();
    if (!info) return;
    cameraPreviewLastRender = now;
    const c = cameraPreviewCamera;
    c.fov = Math.max(5, Math.min(170, Number(info.fov) || 75));
    c.aspect = 304 / 171;
    c.near = 0.1;
    c.far = 60000;
    c.position.copy(info.pos);
    c.up.set(0, 1, 0);
    c.lookAt(info.look);
    c.updateProjectionMatrix();
    const root = edit3dRoot;
    const gizmo = edit3dGizmo;
    const rootVisible = root ? root.visible : true;
    const gizmoVisible = gizmo ? gizmo.visible : true;
    if (root) root.visible = false;
    if (gizmo) gizmo.visible = false;
    cameraPreviewRenderer.render(scene, c);
    if (root) root.visible = rootVisible;
    if (gizmo) gizmo.visible = gizmoVisible;
}

function updateCameraPreview() {
    const panel = document.getElementById('cameraPreviewPanel');
    if (!panel) return;
    const info = resolveSelectedCameraControl();
    if (!info) {
        panel.style.display = 'none';
        cameraPreviewVisible = false;
        return;
    }
    panel.style.display = 'block';
    cameraPreviewVisible = true;
    const label = document.getElementById('cameraPreviewLabel');
    if (label) label.textContent = info.label;
    renderCameraPreviewFrame(performance.now(), true);
}

function syncCameraFramingUI() {
    const menu = document.getElementById('cameraFramingMenu');
    if (!menu) return;
    const show = !!edit3d && editorMode === 'camera';
    menu.style.display = show ? 'block' : 'none';
    if (!show) {
        updateCameraPreview();
        return;
    }
    const autoBtn = document.getElementById('camFramingAuto');
    const manualBtn = document.getElementById('camFramingManual');
    const hint = document.getElementById('camFramingHint');
    const controls = document.getElementById('camManualControls');
    const idx = getSelectedCameraPathPointIndex();
    const p = idx >= 0 ? getCameraPathPoints()[idx] : null;
    const manual = !!p && p.framing === 'manual';
    if (autoBtn) {
        autoBtn.disabled = !p;
        autoBtn.classList.toggle('btn-warning', !!p && !manual);
        autoBtn.classList.toggle('btn-outline-light', !p || manual);
    }
    if (manualBtn) {
        manualBtn.disabled = !p;
        manualBtn.classList.toggle('btn-warning', !!p && manual);
        manualBtn.classList.toggle('btn-outline-light', !p || !manual);
    }
    if (hint) hint.textContent = p ? `Path point ${idx + 1}: ${manual ? 'Manual' : 'Auto'}` : 'Select a camera path point';
    if (controls) controls.style.display = manual ? 'block' : 'none';
    if (manual) {
        const look = p.look;
        const lx = document.getElementById('camPathLookX');
        const ly = document.getElementById('camPathLookY');
        const lz = document.getElementById('camPathLookZ');
        const fovEl = document.getElementById('camPathFov');
        const holdEl = document.getElementById('camPathHold');
        if (lx && document.activeElement !== lx) lx.value = look ? look.x : '';
        if (ly && document.activeElement !== ly) ly.value = look ? look.y : '';
        if (lz && document.activeElement !== lz) lz.value = look ? look.z : '';
        if (fovEl && document.activeElement !== fovEl) fovEl.value = p.fov != null ? p.fov : 75;
        if (holdEl && document.activeElement !== holdEl) holdEl.value = p.hold != null ? p.hold : 0;
    }
    updateCameraPreview();
}

function setCameraPathFraming(index, framing) {
    const p = getCameraPathPoints()[index];
    if (!p) return;
    const wantManual = framing === 'manual';
    if ((p.framing === 'manual') === wantManual) {
        syncCameraFramingUI();
        return;
    }
    pushUndoState();
    p.framing = wantManual ? 'manual' : 'auto';
    if (wantManual) {
        if (!p.look) {
            const look = getAutoCameraLookForPathPoint(p, new THREE.Vector3());
            p.look = { x: look.x, y: look.y, z: look.z };
        }
        if (p.fov == null || !Number.isFinite(Number(p.fov))) p.fov = 75;
        if (p.hold == null || !Number.isFinite(Number(p.hold))) p.hold = 0;
    }
    rebuildCameraPath();
    refresh3DFromEditor2D();
    syncCameraFramingUI();
}

function updateSelectedManualCameraPointFromUI() {
    const idx = getSelectedCameraPathPointIndex();
    const p = idx >= 0 ? getCameraPathPoints()[idx] : null;
    if (!p || p.framing !== 'manual') return;
    if (!p.look) p.look = { x: p.x, y: p.y, z: p.z };
    const lx = document.getElementById('camPathLookX');
    const ly = document.getElementById('camPathLookY');
    const lz = document.getElementById('camPathLookZ');
    const fovEl = document.getElementById('camPathFov');
    const holdEl = document.getElementById('camPathHold');
    if (lx) p.look.x = Number(lx.value) || 0;
    if (ly) p.look.y = Number(ly.value) || 0;
    if (lz) p.look.z = Number(lz.value) || 0;
    if (fovEl && fovEl.value !== '') {
        const f = Number(fovEl.value);
        if (Number.isFinite(f)) p.fov = Math.max(5, Math.min(170, f));
    }
    if (holdEl) {
        const h = Number(holdEl.value);
        p.hold = Number.isFinite(h) ? Math.max(0, h) : 0;
    }
    refresh3DFromEditor2D();
    updateCameraPreview();
}

function setupCameraFramingControls() {
    const autoBtn = document.getElementById('camFramingAuto');
    if (autoBtn && !autoBtn.dataset.bound) {
        autoBtn.dataset.bound = '1';
        autoBtn.addEventListener('click', () => {
            const idx = getSelectedCameraPathPointIndex();
            if (idx >= 0) setCameraPathFraming(idx, 'auto');
        });
    }
    const manualBtn = document.getElementById('camFramingManual');
    if (manualBtn && !manualBtn.dataset.bound) {
        manualBtn.dataset.bound = '1';
        manualBtn.addEventListener('click', () => {
            const idx = getSelectedCameraPathPointIndex();
            if (idx >= 0) setCameraPathFraming(idx, 'manual');
        });
    }
    ['camPathLookX', 'camPathLookY', 'camPathLookZ', 'camPathFov', 'camPathHold'].forEach(id => {
        const el = document.getElementById(id);
        if (!el || el.dataset.bound) return;
        el.dataset.bound = '1';
        el.addEventListener('input', updateSelectedManualCameraPointFromUI);
    });
}

function sampleCameraPath(distance, out) {
    if (cameraPathPoints.length === 0 || !cameraPathCurve || cameraPathLength <= 0) {
        if (cameraPathPoints.length) out.copy(cameraPathPoints[0]);
        else { out.set(0, 220, 120); } // default pre-start camera position
        return true;
    }
    const t = Math.min(1, Math.max(0, distance / cameraPathLength));
    cameraPathCurve.getPointAt(t, out);
    return true;
}

function createFinishLine() {
    if (frames.length === 0) return;
    const lastFrame = frames[frames.length - 1];
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const sq = 32;
    for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
            ctx.fillStyle = (x + y) % 2 === 0 ? '#000000' : '#ffffff';
            ctx.fillRect(x * sq, y * sq, sq, sq);
        }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    const planeMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.6,
        side: THREE.DoubleSide
    });
    const width = lastFrame.width || LCFG.radius;
    const planeGeo = new THREE.PlaneGeometry(width * 2, width * 2);
    finishPlane = new THREE.Mesh(planeGeo, planeMat);
    const tangent = lastFrame.tangent.clone();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);
    finishPlane.quaternion.copy(q);
    finishPlane.position.copy(lastFrame.pos).addScaledVector(lastFrame.tangent, -2);
    scene.add(finishPlane);
    finishPlaneInfo = {
        pos: finishPlane.position.clone(),
        tangent: lastFrame.tangent.clone().normalize(),
        invQuat: finishPlane.quaternion.clone().invert(),
        half: width
    };
}

function createEnemyGroup(type) {
    const color = 0x8B0000; // crimson
    const group = new THREE.Group();

    if (type === 'orbiter') {
        // central dot + ring
        const dot = new THREE.Mesh(
            new THREE.SphereGeometry(1.5, 16, 16),
            new THREE.MeshPhongMaterial({ color })
        );
        group.add(dot);
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(3, 0.4, 8, 32),
            new THREE.MeshPhongMaterial({ color })
        );
        group.add(ring);
    } else if (type === 'zigzag') {
        // Z shape: three cylinders
        const mat = new THREE.MeshPhongMaterial({ color });
        const h = 3, w = 0.5;
        const top = new THREE.Mesh(new THREE.CylinderGeometry(w, w, 4, 8), mat);
        top.rotation.z = Math.PI / 2;
        top.position.set(0, 1.5, 0);
        group.add(top);
        const diag = new THREE.Mesh(new THREE.CylinderGeometry(w, w, 4, 8), mat);
        diag.rotation.z = Math.PI / 4;
        group.add(diag);
        const bot = new THREE.Mesh(new THREE.CylinderGeometry(w, w, 4, 8), mat);
        bot.rotation.z = Math.PI / 2;
        bot.position.set(0, -1.5, 0);
        group.add(bot);
    } else if (type === 'icecube') {
        const geo = new THREE.BoxGeometry(4, 4, 4);
        const mat = new THREE.MeshPhongMaterial({
            color: 0x8fe8ff, emissive: 0x2a7f9e, transparent: true, opacity: 0.78, shininess: 120
        });
        const cube = new THREE.Mesh(geo, mat);
        group.add(cube);
        const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65 });
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
        group.add(edges);
    } else if (type === 'bouncer') {
        const geo = new THREE.SphereGeometry(2.2, 20, 16);
        const mat = new THREE.MeshPhongMaterial({
            color: 0x7cff5a, emissive: 0x1d7a12, shininess: 90
        });
        const ball = new THREE.Mesh(geo, mat);
        group.add(ball);
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(2.7, 0.3, 8, 24),
            new THREE.MeshPhongMaterial({ color: 0xffe066, emissive: 0x7a5c00 })
        );
        group.add(ring);
    } else if (type === 'boost') {
        const mat = new THREE.MeshPhongMaterial({ color: 0xffd43b, emissive: 0x8a5a00, shininess: 100 });
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.0, 4.2, 12), mat);
        group.add(cone);
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(2.4, 0.35, 8, 24),
            new THREE.MeshPhongMaterial({ color: 0xff922b, emissive: 0x7a3200 })
        );
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
    } else if (type === 'magnetrail') {
        const red = new THREE.MeshPhongMaterial({ color: 0xff4d6d, emissive: 0x6e1226, shininess: 100 });
        const blue = new THREE.MeshPhongMaterial({ color: 0x4dabf7, emissive: 0x0b3f6e, shininess: 100 });
        const outer = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.65, 10, 24), red);
        group.add(outer);
        const inner = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.4, 8, 20), blue);
        inner.position.y = 0.8;
        group.add(inner);
    } else if (type === 'spikes') {
        const mat = new THREE.MeshPhongMaterial({ color: 0xe03131, emissive: 0x610b0b, flatShading: true });
        const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 0), mat);
        group.add(core);
        for (let i = 0; i < 6; i++) {
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.6, 8), mat);
            const a = (i / 6) * Math.PI * 2;
            spike.position.set(Math.cos(a) * 2.0, 0, Math.sin(a) * 2.0);
            spike.rotation.z = -Math.cos(a) * (Math.PI / 2);
            spike.rotation.x = Math.sin(a) * (Math.PI / 2);
            group.add(spike);
        }
    } else {
        // reciprocator: spiky polyhedron
        const geo = new THREE.IcosahedronGeometry(2, 0);
        const mat = new THREE.MeshPhongMaterial({ color, flatShading: true });
        const mesh = new THREE.Mesh(geo, mat);
        group.add(mesh);
    }

    return group;
}

const ENEMY_HIT_RADIUS = {
    orbiter: 3,
    reciprocator: 3,
    zigzag: 3,
    icecube: 3.5,
    bouncer: 3.4,
    boost: 6.4,
    magnetrail: 12.8,
    spikes: 3.2
};

function enemyHitRadius(type) {
    return ENEMY_HIT_RADIUS[type] || 3;
}

// Point on the bottom of the chute where marbles roll.
function chuteBottomPoint(frame, lift = 0) {
    if (!frame) return new THREE.Vector3();
    const rInner = (frame.width || LCFG.radius || 18) * (16 / 18);
    const railR = Math.max(MARBLE_R, rInner - MARBLE_R);
    return frame.pos.clone().addScaledVector(frame.up, -(railR - lift));
}

// Place an obstacle or powerup at its randomized lateral lane across the
// chute width, keeping its whole hitbox inside the inner chute wall.
function computeEnemyPosition(frame, type, lateral, phase, out) {
    const target = out || new THREE.Vector3();
    const rInner = (frame.width || LCFG.radius || 18) * (16 / 18);
    const hit = enemyHitRadius(type);
    const margin = 0.25;
    const outer = Math.max(0, rInner - hit - margin);
    const lat = Math.max(-1, Math.min(1, Number(lateral) || 0));
    const placeAt = (latValue, radius) => {
        const l = Math.max(-1, Math.min(1, latValue));
        const theta = Math.PI / 2 - l * (Math.PI / 4);
        const rr = Math.max(0, radius);
        return target.copy(frame.pos)
            .addScaledVector(frame.right, Math.cos(theta) * rr)
            .addScaledVector(frame.up, -Math.sin(theta) * rr);
    };
    if (type === 'orbiter') {
        const theta = Math.PI / 2 - lat * (Math.PI / 4);
        const ux = Math.cos(theta);
        const uy = -Math.sin(theta);
        const orbitR = Math.min(8, Math.max(4, rInner * 0.35));
        const orbitRadius = Math.min(orbitR, outer);
        const centerR = Math.max(0, outer - orbitRadius);
        return target.copy(frame.pos)
            .addScaledVector(frame.right, centerR * ux + Math.cos(phase) * orbitRadius)
            .addScaledVector(frame.up, centerR * uy + Math.sin(phase) * orbitRadius);
    }
    if (type === 'reciprocator') {
        const bobDepth = Math.min(16, Math.max(4, outer - 2));
        const r = Math.max(0, outer - Math.abs(Math.sin(phase * 1.5)) * bobDepth);
        return placeAt(lat, r);
    }
    if (type === 'zigzag') {
        const cycle = phase % (Math.PI * 4);
        const step = Math.floor(cycle / (Math.PI / 2));
        if (step < 6) {
            const moving = (step % 2 === 0);
            const amt = moving ? Math.sin(phase * 6) * 0.35 : 0;
            return placeAt(lat + amt, outer);
        }
        return placeAt(lat, outer);
    }
    if (type === 'spikes') {
        const base = Math.max(0, outer - 1.2);
        const r = Math.max(0, base - Math.sin(phase) * 1.2);
        return placeAt(lat, r);
    }
    if (type === 'bouncer') {
        const r = Math.max(0, outer - Math.abs(Math.sin(phase * 1.5)) * 3);
        return placeAt(lat, r);
    }
    // icecube, boost, magnetrail: stationary on the chute wall at their lane.
    return placeAt(lat, outer);
}

const enemyPosScratch = new THREE.Vector3();

function repositionEnemies() {
    if (!frames.length || !enemies.length) return;
    enemies.forEach(en => {
        if (!en || !en.group) return;
        const baseFi = Math.min(frames.length - 1, Math.max(0, Math.floor(PATH_STEPS * (en.fraction || 0.5))));
        const baseF = frames[baseFi];
        if (!baseF) return;
        computeEnemyPosition(baseF, en.type, en.lateral, en.phase || 0, enemyPosScratch);
        en.group.position.copy(enemyPosScratch);
    });
}

function createEnemies() {
    enemies.forEach(en => scene.remove(en.group));
    enemies = [];
    if (!frames.length) return;

    const configs = normalizeEnemyConfig((levelConfig && levelConfig.enemies) || []);
    configs.forEach(cfg => {
        const fi = Math.min(frames.length - 1, Math.max(0, Math.floor(PATH_STEPS * cfg.fraction)));
        const f = frames[fi];
        if (!f) return;

        const group = createEnemyGroup(cfg.type);
        const phase = Math.random() * Math.PI * 2;
        computeEnemyPosition(f, cfg.type, cfg.lateral, phase, group.position);
        if (cfg.type === 'boost') group.scale.setScalar(2);
        if (cfg.type === 'magnetrail') group.scale.setScalar(4);
        scene.add(group);

        enemies.push({
            type: cfg.type, group, fraction: cfg.fraction, lateral: cfg.lateral, frameIdx: fi,
            velocity: new THREE.Vector3(0, 0, -0.5),
            phase,
            dir: 1,
            collected: false,
            meltAt: 0,
            melted: false,
            meltLogged: false
        });
    });
}

function updateLevelCreatorLabel() {
    const el = document.getElementById('levelCreator');
    if (!el) return;
    const name = String(levelCreatorName || '').trim() || 'Unknown';
    el.textContent = `Created by ${name}`;
}

function applyLevelPermissionsUI() {
    document.querySelectorAll('#edit3dBtn, #editLevelBtn').forEach(btn => {
        btn.style.display = canEditLevel ? '' : 'none';
    });
    document.querySelectorAll('.fork-level-btn').forEach(btn => {
        btn.style.display = canEditLevel ? 'none' : '';
    });
}

async function forkLevelAndEdit() {
    const buttons = document.querySelectorAll('.fork-level-btn');
    buttons.forEach(btn => { btn.disabled = true; });
    try {
        const res = await fetch('/api/level/' + LEVEL + '/fork', { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
            window.location.href = '/settings#auth';
            return;
        }
        if (!res.ok || !data.level) throw new Error(data.error || 'Failed to fork level');
        window.location.href = '/level/' + data.level.id + '?edit=1';
    } catch (e) {
        alert(e.message || 'Failed to fork level');
        buttons.forEach(btn => { btn.disabled = false; });
    }
}

async function loadLevelConfig() {
    let cfg = null;
    try {
        const res = await fetch('/api/level/' + LEVEL);
        const data = await res.json();
        if (data.level) {
            cfg = data.level.config;
            levelCreatorName = String(data.level.creatorName || '');
            canEditLevel = !!data.level.canEdit;
        }
    } catch (e) {}
    applyLevelConfig(cfg);
    if (!levelConfig.physics) levelConfig.physics = { ...params };
    updateLevelCreatorLabel();
    applyLevelPermissionsUI();
}

function applyPhysics() {
    const p = levelConfig.physics || {};
    for (const key in params) {
        if (typeof p[key] === 'number') params[key] = p[key];
    }
    if (world) world.gravity.set(0, -params.gravity, 0);
    const map = {
        gravity: 'gravity', friction: 'friction', restitution: 'restitution',
        linearDamping: 'linearDamping', angularDamping: 'angularDamping',
        camSpeed: 'camSpeed', timeScale: 'timeScale'
    };
    for (const key in map) {
        const el = document.getElementById(map[key]);
        if (el) el.value = params[key];
    }
    marbles.forEach(m => {
        m.body.linearDamping = params.linearDamping;
        m.body.angularDamping = params.angularDamping;
    });
    if (world && world.contactMaterials) {
        world.contactMaterials.forEach(cm => {
            cm.friction = params.friction;
            cm.restitution = params.restitution;
        });
    }
}

async function loadPlayers() {
    const stored = localStorage.getItem('players');
    if (stored) {
        try {
            const parsed = JSON.parse(stored).map(p => ({
                ...p,
                message: p.message || p.comment_text || ''
            }));
            const seen = new Set();
            players = parsed.filter(p => {
                const key = p.youtube_id ? ('id:' + p.youtube_id) : ('name:' + p.username);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        } catch (e) { players = []; }
    } else {
        players = [];
    }
    if (!players || players.length === 0) {
        const lineup = document.getElementById('lineupScreen');
        if (lineup) {
            lineup.innerHTML = '<div style="text-align:center;"><h1>No players!</h1><p>Please add players first.</p><a href="/players" style="padding:10px 20px;background:#00d4ff;color:#1a1a2e;border-radius:8px;text-decoration:none;">Add Players</a><br><button id="edit3dBtn" class="btn btn-warning btn-lg mt-3 ms-2" style="display:none;">Edit</button><button id="forkLevelBtn" class="btn btn-info btn-lg mt-3 ms-2 fork-level-btn" style="display:none;">Fork &amp; Edit</button></div>';
        }
        return;
    }
    showLineup();
    createMarbles();
    refreshNameSprites();
}

function showLineup() {
    const list = document.getElementById('playerList');
    if (!list) return;
    list.innerHTML = '';
    players.forEach(player => {
        const div = document.createElement('div');
        div.style.textAlign = 'center';
        div.innerHTML = `
            <img src="${avatarSrc(player.avatar_url)}" style="width: 80px; height: 80px; border-radius: 50%;">
            <div>${player.username}</div>
        `;
        list.appendChild(div);
    });
}

function createMarbles() {
    const startIndex = Math.max(1, Math.floor(PATH_STEPS * 0.05));
    const startFrame = frames[startIndex];
    const innerR = startFrame.width * (16 / 18);
    const ringR = Math.max(MARBLE_R * 1.5, innerR - MARBLE_R * 1.05);
    const minTheta = Math.PI / 4;
    const maxTheta = (3 * Math.PI) / 4;
    const spacing = MARBLE_R * 2.2;
    const stepTheta = spacing / ringR;
    let cols = Math.floor((maxTheta - minTheta) / stepTheta) + 1;
    cols = Math.max(1, Math.min(cols, players.length));
    const rowSpacing = spacing;

    players.forEach((player, i) => {
        const geometry = new THREE.SphereGeometry(MARBLE_R, 24, 24);
        const material = new THREE.MeshPhongMaterial({
            color: new THREE.Color().setHSL(i / Math.max(1, players.length), 0.7, 0.5)
        });
        const mesh = new THREE.Mesh(geometry, material);

        // Seat each marble on the inner wall in a non-overlapping grid so
        // they don't spawn inside each other and explode apart.
        const col = i % cols;
        const row = Math.floor(i / cols);
        const theta = cols === 1 ? Math.PI / 2 : minTheta + (maxTheta - minTheta) * (col / (cols - 1));
        const startPos = startFrame.pos.clone()
            .addScaledVector(startFrame.right, ringR * Math.cos(theta))
            .addScaledVector(startFrame.up, -ringR * Math.sin(theta))
            .addScaledVector(startFrame.tangent, -row * rowSpacing);

        mesh.position.copy(startPos);
        scene.add(mesh);

        const body = new CANNON.Body({
            mass: 1,
            shape: new CANNON.Sphere(MARBLE_R),
            position: new CANNON.Vec3(startPos.x, startPos.y, startPos.z),
            linearDamping: params.linearDamping,
            angularDamping: params.angularDamping,
            material: new CANNON.Material('marble')
        });
        world.addBody(body);

        const userData = {
            player, finished: false, dnf: false, finishTime: 0, frameIdx: startIndex, finishSide: null,
            boostUntil: 0, magnetUntil: 0, spikesUntil: 0, frozenUntil: 0, bouncyUntil: 0,
            iceCooldownUntil: 0, wasFrozen: false, bouncyApplied: false,
            contactMaterials: [], statusVisuals: createMarbleStatusVisuals(mesh)
        };
        marbles.push({ mesh, body, userData });
    });

    marbles.forEach(m => {
        chutes.forEach(c => {
            if (!c.body) return;
            const cm = new CANNON.ContactMaterial(c.body.material, m.body.material, {
                friction: params.friction,
                restitution: params.restitution
            });
            world.addContactMaterial(cm);
            m.userData.contactMaterials.push(cm);
        });
    });
}

function createMarbleStatusVisuals(mesh) {
    const visuals = {};
    const add = (name, obj) => {
        obj.visible = false;
        mesh.add(obj);
        visuals[name] = obj;
    };

    const boostRing = new THREE.Mesh(
        new THREE.TorusGeometry(MARBLE_R + 0.55, 0.25, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.9 })
    );
    boostRing.rotation.x = Math.PI / 2;
    add('boost', boostRing);

    const magnetRing = new THREE.Mesh(
        new THREE.TorusGeometry(MARBLE_R + 0.75, 0.28, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x4dabf7, transparent: true, opacity: 0.9 })
    );
    magnetRing.rotation.x = Math.PI / 2;
    add('magnetrail', magnetRing);

    const spikes = new THREE.Group();
    const spikeMat = new THREE.MeshPhongMaterial({ color: 0xe03131, emissive: 0x4a0000 });
    const spikeGeo = new THREE.ConeGeometry(0.38, 1.25, 6);
    for (let i = 0; i < 10; i++) {
        const y = 1 - 2 * (i + 0.5) / 10;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const a = i * 2.39996;
        const dir = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
        const spike = new THREE.Mesh(spikeGeo, spikeMat);
        spike.position.copy(dir).multiplyScalar(MARBLE_R + 0.45);
        spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        spikes.add(spike);
    }
    add('spikes', spikes);

    const bouncyShell = new THREE.Mesh(
        new THREE.SphereGeometry(MARBLE_R + 0.35, 16, 12),
        new THREE.MeshPhongMaterial({ color: 0x7cff5a, emissive: 0x1d7a12, transparent: true, opacity: 0.4 })
    );
    add('bouncer', bouncyShell);

    const iceCube = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 3.2, 3.2),
        new THREE.MeshPhongMaterial({ color: 0x8fe8ff, emissive: 0x2a7f9e, transparent: true, opacity: 0.55 })
    );
    add('icecube', iceCube);

    return visuals;
}

function updateMarbleStatusEffects(now) {
    for (const m of marbles) {
        if (!m.body || m.userData.finished) continue;
        const ud = m.userData;
        const vis = ud.statusVisuals || {};
        const frozen = now < ud.frozenUntil;
        if (frozen && !ud.wasFrozen) {
            ud.wasFrozen = true;
            m.body.type = CANNON.Body.STATIC;
            m.body.velocity.set(0, 0, 0);
            m.body.angularVelocity.set(0, 0, 0);
            m.body.aabbNeedsUpdate = true;
        } else if (!frozen && ud.wasFrozen) {
            ud.wasFrozen = false;
            m.body.type = CANNON.Body.DYNAMIC;
            m.body.wakeUp();
        }
        if (frozen) {
            m.body.velocity.set(0, 0, 0);
            m.body.angularVelocity.set(0, 0, 0);
        }
        const bouncy = now < ud.bouncyUntil;
        if (bouncy !== ud.bouncyApplied) {
            ud.bouncyApplied = bouncy;
            (ud.contactMaterials || []).forEach(cm => {
                cm.restitution = bouncy ? 0.95 : params.restitution;
                cm.friction = bouncy ? 0.05 : params.friction;
            });
        }
        if (vis.boost) vis.boost.visible = now < ud.boostUntil;
        if (vis.magnetrail) vis.magnetrail.visible = now < ud.magnetUntil;
        if (vis.spikes) vis.spikes.visible = now < ud.spikesUntil;
        if (vis.bouncer) vis.bouncer.visible = bouncy;
        if (vis.icecube) vis.icecube.visible = frozen;
    }
}

function applyPowerup(m, type, now) {
    const ud = m.userData;
    if (type === 'boost') ud.boostUntil = now + STATUS_DURATIONS.boost;
    else if (type === 'magnetrail') ud.magnetUntil = now + STATUS_DURATIONS.magnetrail;
    else if (type === 'spikes') ud.spikesUntil = now + STATUS_DURATIONS.spikes;
    logEvent(`${ud.player.username} picked up ${itemLabel(type)}`);
}

function applyBoostAccelerations(now, dt) {
    const acc = 38 * dt;
    for (const m of marbles) {
        if (m.userData.finished || !m.body || m.userData.wasFrozen) continue;
        if (now >= m.userData.boostUntil) continue;
        const fi = Math.max(0, Math.min(frames.length - 1, m.userData.frameIdx || 0));
        const f = frames[fi];
        if (!f) continue;
        m.body.velocity.x += f.tangent.x * acc;
        m.body.velocity.y += f.tangent.y * acc;
        m.body.velocity.z += f.tangent.z * acc;
        m.body.wakeUp();
    }
}

function applyMagnetRailForMarble(m, now) {
    if (!m.body || m.userData.finished) return;
    if (now >= m.userData.magnetUntil) return;
    if (!frames.length) return;
    const fi = Math.max(0, Math.min(frames.length - 1, m.userData.frameIdx || 0));
    const f = frames[fi];
    if (!f) return;
    const rInner = (f.width || LCFG.radius || 18) * (16 / 18);
    const railR = Math.max(MARBLE_R, rInner - MARBLE_R);
    const pos = m.body.position;
    const ox = pos.x - f.pos.x, oy = pos.y - f.pos.y, oz = pos.z - f.pos.z;
    const u = ox * f.right.x + oy * f.right.y + oz * f.right.z;
    const v = ox * f.up.x + oy * f.up.y + oz * f.up.z;
    const along = ox * f.tangent.x + oy * f.tangent.y + oz * f.tangent.z;
    let du = u;
    let dv = v > 0 ? 0 : v;
    let len = Math.hypot(du, dv);
    if (len < 1e-4) { du = 0; dv = -1; len = 1; }
    const nu = du / len;
    const nv = dv / len;
    pos.set(
        f.pos.x + f.right.x * railR * nu + f.up.x * railR * nv + f.tangent.x * along,
        f.pos.y + f.right.y * railR * nu + f.up.y * railR * nv + f.tangent.y * along,
        f.pos.z + f.right.z * railR * nu + f.up.z * railR * nv + f.tangent.z * along
    );
    const vx = m.body.velocity.x, vy = m.body.velocity.y, vz = m.body.velocity.z;
    const vAlong = vx * f.tangent.x + vy * f.tangent.y + vz * f.tangent.z;
    m.body.velocity.set(f.tangent.x * vAlong, f.tangent.y * vAlong, f.tangent.z * vAlong);
    m.body.aabbNeedsUpdate = true;
    m.body.wakeUp();
}

function checkSpikeCollisions(now) {
    for (let i = 0; i < marbles.length; i++) {
        const a = marbles[i];
        if (a.userData.finished || now >= a.userData.spikesUntil) continue;
        for (let j = 0; j < marbles.length; j++) {
            if (i === j) continue;
            const b = marbles[j];
            if (b.userData.finished) continue;
            if (a.mesh.position.distanceTo(b.mesh.position) < MARBLE_R * 2 + 1.0) {
                logEvent(`${a.userData.player.username}'s spikes destroyed ${b.userData.player.username}`);
                splatMarble(b, 'spiked');
            }
        }
    }
}

function makeNameSprite(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 48px Arial';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(24, 6, 1);
    return sprite;
}

function refreshNameSprites() {
    // Names only shown on right panel; remove any 3D sprites
    nameSprites.forEach((sp, m) => { scene.remove(sp); });
    nameSprites.clear();
}

const lineVec = new THREE.Vector3();

function updateNameList() {
    const list = document.getElementById('nameList');
    if (!list) return;
    if (!showPlayerNames) {
        list.innerHTML = '';
        const svg = document.getElementById('linesOverlay');
        if (svg) svg.innerHTML = '';
        nameEntries = [];
        nameEntriesByMarble.clear();
        const eventViewer = document.getElementById('eventViewer');
        if (eventViewer) eventViewer.style.top = '130px';
        return;
    }
    // Sort marbles by race progress
    const active = marbles.filter(m => !m.userData.finished || !m.userData.dnf).slice();
    active.sort((a, b) => (b.userData.frameIdx || 0) - (a.userData.frameIdx || 0));
    const activeMarbles = new Set(active);
    for (const [marble, entry] of nameEntriesByMarble) {
        if (!activeMarbles.has(marble)) {
            entry.el.remove();
            nameEntriesByMarble.delete(marble);
        }
    }
    active.forEach(m => {
        const color = '#' + m.mesh.material.color.getHexString();
        const src = avatarSrc(m.userData.player.avatar_url);
        let entry = nameEntriesByMarble.get(m);
        if (!entry) {
            const el = document.createElement('div');
            el.style.display = 'flex';
            el.style.alignItems = 'center';
            el.style.marginBottom = '4px';
            const dot = document.createElement('span');
            dot.style.display = 'inline-block';
            dot.style.width = '10px';
            dot.style.height = '10px';
            dot.style.marginRight = '6px';
            dot.style.borderRadius = '50%';
            const img = document.createElement('img');
            img.style.width = '18px';
            img.style.height = '18px';
            img.style.borderRadius = '50%';
            img.style.marginRight = '6px';
            img.src = src;
            const label = document.createElement('span');
            el.append(dot, img, label);
            entry = { marble: m, el, dot, img, label, color, src };
            nameEntriesByMarble.set(m, entry);
        }
        if (entry.color !== color) {
            entry.color = color;
            entry.dot.style.background = color;
        }
        if (entry.src !== src) {
            entry.src = src;
            entry.img.src = src;
        }
        const username = String(m.userData.player.username || '');
        if (entry.label.textContent !== username) entry.label.textContent = username;
    });
    nameEntries = active.map(m => nameEntriesByMarble.get(m));
    active.forEach(m => list.appendChild(nameEntriesByMarble.get(m).el));
    nameEntries.forEach(entry => {
        const rect = entry.el.getBoundingClientRect();
        entry.lineX = rect.left;
        entry.lineY = rect.top + rect.height / 2;
    });
    const rightPanel = document.getElementById('rightPanel');
    const eventViewer = document.getElementById('eventViewer');
    if (rightPanel && eventViewer) {
        eventViewer.style.top = (rightPanel.offsetTop + rightPanel.offsetHeight + 10) + 'px';
    }
}

function drawNameLines() {
    const svg = document.getElementById('linesOverlay');
    if (!svg) return;
    if (!showLines || nameEntries.length === 0) {
        if (svg.childNodes.length) svg.replaceChildren();
        return;
    }
    while (svg.childNodes.length < nameEntries.length) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('stroke-width', '2');
        line.setAttribute('opacity', '0.7');
        svg.appendChild(line);
    }
    while (svg.childNodes.length > nameEntries.length) svg.removeChild(svg.lastChild);
    nameEntries.forEach((entry, i) => {
        const line = svg.childNodes[i];
        const m = entry.marble;
        if (!m.mesh.visible) {
            line.style.display = 'none';
            return;
        }
        line.style.display = '';
        lineVec.copy(m.mesh.position).project(camera);
        line.setAttribute('x1', entry.lineX || 0);
        line.setAttribute('y1', entry.lineY || 0);
        line.setAttribute('x2', (lineVec.x * 0.5 + 0.5) * window.innerWidth);
        line.setAttribute('y2', (-lineVec.y * 0.5 + 0.5) * window.innerHeight);
        line.setAttribute('stroke', entry.color);
    });
}

let particles = [];
let explosions = [];
const particleGeometry = new THREE.SphereGeometry(0.12, 6, 6);
const particleMaterials = Array.from({ length: 12 }, (_, i) => {
    const hue = i / 12;
    return new THREE.MeshPhongMaterial({
        color: new THREE.Color().setHSL(hue, 1, 0.6),
        emissive: new THREE.Color().setHSL(hue, 1, 0.4)
    });
});
let nameEntries = []; // { marble, el, color }
const nameEntriesByMarble = new Map();
let raceEvents = [];

function logEvent(text) {
    const elapsed = raceStarted ? (Date.now() - finishTime) / 1000 : 0;
    // use race start time; finishTime is set at race start
    const t = Math.max(0, elapsed);
    const mm = Math.floor(t / 60);
    const ss = Math.floor(t % 60).toString().padStart(2, '0');
    const ts = `${mm}:${ss}`;
    raceEvents.push({ ts, text });
    const list = document.getElementById('eventList');
    if (list) {
        const div = document.createElement('div');
        div.textContent = `${ts}: ${text}`;
        list.appendChild(div);
        list.scrollTop = list.scrollHeight;
    }
}

function clearChatBubbles() {
    chatQueue = [];
    activeChat = null;
    const bubble = document.getElementById('chatBubble');
    if (bubble) bubble.style.display = 'none';
}

function startChatBubbles() {
    clearChatBubbles();
    chatQueue = marbles
        .filter(m => m.userData.player.message)
        .map(m => {
            const text = String(m.userData.player.message).toUpperCase();
            return { marble: m, player: m.userData.player, text: text.length > 140 ? text.slice(0, 137) + '...' : text };
        });
    showNextChat();
}

function showNextChat() {
    activeChat = chatQueue.shift() || null;
    const bubble = document.getElementById('chatBubble');
    if (!bubble) return;
    if (!activeChat) {
        bubble.style.display = 'none';
        return;
    }
    const avatar = document.getElementById('chatAvatar');
    const name = document.getElementById('chatName');
    const text = document.getElementById('chatText');
    if (avatar) avatar.src = avatarSrc(activeChat.player.avatar_url);
    if (name) name.textContent = String(activeChat.player.username || '').toUpperCase();
    if (text) text.textContent = activeChat.text;
    bubble.style.display = 'flex';
    chatShownAt = performance.now();
}

const chatVecScratch = new THREE.Vector3();

function updateChatBubble() {
    const bubble = document.getElementById('chatBubble');
    if (!bubble || !raceStarted || raceFinished) return;
    if (activeChat && performance.now() - chatShownAt >= CHAT_BUBBLE_MS) showNextChat();
    if (!activeChat) return;
    const pos = chatVecScratch.copy(activeChat.marble.mesh.position);
    pos.y += MARBLE_R + 4;
    const projected = pos.project(camera);
    if (projected.z > 1) {
        bubble.style.display = 'none';
        return;
    }
    bubble.style.display = 'flex';
    bubble.style.left = ((projected.x * 0.5 + 0.5) * window.innerWidth) + 'px';
    bubble.style.top = ((-projected.y * 0.5 + 0.5) * window.innerHeight) + 'px';
}

const EXPLOSION_FRAMES = [
  [56, 24, 48, 50], [157, 16, 58, 65], [264, 16, 78, 66], [376, 16, 93, 70],
  [24, 96, 111, 76], [158, 91, 117, 85], [296, 90, 124, 84],
  [18, 179, 130, 89], [151, 178, 141, 87], [302, 179, 133, 85],
  [20, 275, 118, 82], [151, 276, 134, 82], [301, 277, 128, 79],
  [31, 381, 93, 68], [165, 378, 84, 73], [297, 377, 87, 75],
];
const EXPLOSION_IMG_SIZE = 500;
function finishMarble(m) {
    if (m.userData.finished) return;
    m.userData.finished = true;
    m.userData.finishTime = Date.now() - finishTime;
    finishedPlayers.push({
        player: m.userData.player,
        finishTime: m.userData.finishTime,
        dnf: false
    });
    logEvent(`${m.userData.player.username} finished`);
    try {
        const completed = JSON.parse(localStorage.getItem('completedLevels') || '[]');
        if (!completed.includes(LEVEL)) { completed.push(LEVEL); localStorage.setItem('completedLevels', JSON.stringify(completed)); }
    } catch (e) {}
    try { const a = new Audio('/wood-block.mp3'); a.volume = (Number(localStorage.getItem('volume') ?? 50) || 0) / 99; a.play(); } catch (e) {}
    const sp = nameSprites.get(m);
    if (sp) { scene.remove(sp); nameSprites.delete(m); }
    scene.remove(m.mesh);
    world.removeBody(m.body);
}

const finishRelScratch = new THREE.Vector3();
const finishLocalScratch = new THREE.Vector3();

function checkFinishContact(m, fi) {
    if (!finishPlaneInfo || m.userData.finished) return false;
    const rel = finishRelScratch.copy(m.mesh.position).sub(finishPlaneInfo.pos);
    const local = finishLocalScratch.copy(rel).applyQuaternion(finishPlaneInfo.invQuat);
    const half = finishPlaneInfo.half + MARBLE_R;
    const withinSquare = Math.abs(local.x) <= half && Math.abs(local.y) <= half;
    const nearEnd = fi >= PATH_STEPS - 30;

    // Touching the finish mesh: a thin slab around the plane.
    if (withinSquare && Math.abs(local.z) <= MARBLE_R + 2) {
        finishMarble(m);
        return true;
    }

    // Backup for fast marbles that cross the plane between frames.
    const side = local.z;
    const prev = m.userData.finishSide;
    m.userData.finishSide = side;
    if (nearEnd && prev != null) {
        const crossed = (prev < 0 && side >= 0) || (prev > 0 && side <= 0);
        if (crossed) {
            if (withinSquare) {
                finishMarble(m);
            } else {
                logEvent(`${m.userData.player.username} missed the finish & exploded`);
                splatMarble(m, 'missed the finish');
            }
            return true;
        }
    }
    return false;
}


function splatMarble(m, cause) {
    if (!cause) cause = 'fell & exploded';
    if (raceStarted && !finishCamTriggered) startCameraLookRetarget();
    m.userData.dnf = true;
    m.userData.finished = true;

    const count = 80;
    for (let i = 0; i < count; i++) {
        const mat = particleMaterials[Math.floor(Math.random() * particleMaterials.length)];
        const p = new THREE.Mesh(particleGeometry, mat);
        p.position.copy(m.mesh.position);
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.random() * 4 + 2;
        p.userData.velocity = new THREE.Vector3(
            Math.cos(angle) * speed,
            Math.random() * 4 + 2,
            Math.sin(angle) * speed
        );
        p.userData.life = 1.2;
        scene.add(p);
        particles.push(p);
    }

    const sp = nameSprites.get(m);
    if (sp) { scene.remove(sp); nameSprites.delete(m); }

    // Explosion sound
    try { const a = new Audio('/explosion-1.mp3'); a.volume = (Number(localStorage.getItem('volume') ?? 50) || 0) / 99; a.play(); } catch (e) {}
    if (cause === 'fell & exploded') {
        logEvent(`${m.userData.player.username} fell & exploded`);
    }

    // Explosion billboard sprite (spritesheet frames)
    const tex = new THREE.TextureLoader().load('/explosion.png');
    tex.magFilter = THREE.NearestFilter;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(m.mesh.position);
    sprite.scale.set(10, 10, 1);
    scene.add(sprite);
    explosions.push({ sprite, tex, life: 1.0, timer: 0, frameIndex: 0 });

    scene.remove(m.mesh);
    world.removeBody(m.body);

    if (!finishedPlayers.find(fp => fp.player.username === m.userData.player.username)) {
        finishedPlayers.push({ player: m.userData.player, finishTime: Infinity, dnf: true });
    }
}

function setRaceInProgressPanelsHidden(hidden) {
    const controls = document.getElementById('controls');
    const physics = document.getElementById('physicsControls');
    if (controls) controls.style.display = hidden ? 'none' : '';
    if (physics) physics.style.display = hidden ? 'none' : '';
}

window.startRace = function() {
    document.getElementById('lineupScreen').classList.add('hidden');
    document.getElementById('preRaceScreen').classList.remove('hidden');
    setRaceInProgressPanelsHidden(true);

    // Position camera for the race during pre-race
    cameraPathDistance = 0;
    cameraHoldRemaining = 0;
    cameraHoldsTriggered.clear();
    cameraLookInitialized = false;
    lastCameraTime = performance.now();
    updateCamera();

    // Play ready-go sound
    try {
        const audio = new Audio('/race-start.mp3');
        audio.volume = (Number(localStorage.getItem('volume') ?? 50) || 0) / 99;
        audio.play();
    } catch (e) {}

    setTimeout(() => {
        document.getElementById('preRaceScreen').classList.add('hidden');
        raceStarted = true;
        // Blend smoothly from the pre-start camera to the race camera path.
        finishCamBlendActive = false;
        cameraLookRetargetActive = false;
        cameraTransitionActive = true;
        cameraTransitionStart = performance.now();
        cameraTransitionFromPos.copy(camera.position);
        cameraTransitionFromLook.copy(camSmoothLook);
        finishTime = Date.now();
        startChatBubbles();
        const endBtn = document.getElementById('endRaceBtn');
        if (endBtn) endBtn.style.display = 'block';
    }, 2000);
};

function nearestFrameIndex(pos, hint) {
    if (frames.length === 0) return 0;
    const h = Number.isFinite(hint) ? Math.max(0, Math.min(frames.length - 1, Math.floor(hint))) : 0;
    let best = h;
    let bestDist = Infinity;
    const start = Math.max(0, h - 8);
    const end = Math.min(frames.length - 1, h + 15);
    for (let i = start; i <= end; i++) {
        const f = frames[i];
        if (!f || !f.pos) continue;
        const d = f.pos.distanceToSquared(pos);
        if (d < bestDist) { bestDist = d; best = i; }
    }
    return best;
}

let cameraAngle = 0;
let cameraPathPoints = [];
let cameraPathCurve = null;
let cameraPathLength = 0;
let cameraPathPointU = [];
let cameraPathDistance = 0;
let cameraHoldRemaining = 0;
let cameraHoldsTriggered = new Set();
const cameraFramingLookA = new THREE.Vector3();
const cameraFramingLookB = new THREE.Vector3();
const cameraFramingLookScratch = new THREE.Vector3();
let lastCameraTime = performance.now();
let cameraLookInitialized = false;
let frameCount = 0;
let fpsSamples = [];
let lastFpsTime = performance.now();
let camSmoothPos = new THREE.Vector3();
let camSmoothLook = new THREE.Vector3();
let finishCamTransitioning = false;
let finishCamTriggered = false;
let finishCamFixedTarget = null;
let finishCamStartPos = new THREE.Vector3();
let finishCamStartLook = new THREE.Vector3();
let finishCamStartTime = 0;
const FINISH_CAM_DURATION = 1.5;

function easeInSine(t) {
    return 1 - Math.cos((t * Math.PI) / 2);
}

function getMarbleAverage(out) {
    out.set(0, 0, 0);
    let count = 0;
    marbles.forEach(m => {
        if (!m.userData.finished && m.mesh.visible) {
            out.add(m.mesh.position);
            count++;
        }
    });
    if (count === 0) {
        marbles.forEach(m => {
            if (m.mesh.visible) { out.add(m.mesh.position); count++; }
        });
    }
    if (count > 0) out.multiplyScalar(1 / count);
    return count;
}

const cameraGroupFocus = {
    meanPos: new THREE.Vector3(),
    leaderPos: new THREE.Vector3(),
    count: 0,
    sumProgress: 0,
    meanProgress: 0,
    leaderProgress: 0,
    minProgress: 0,
    maxProgress: 0,
    spread: 0
};
const cameraAutoLookScratch = new THREE.Vector3();
const DYNAMIC_CAMERA_FOLLOW_RATE = 6;

function getMarbleGroupFocus(out) {
    out.meanPos.set(0, 0, 0);
    out.leaderPos.set(0, 0, 0);
    out.count = 0;
    out.sumProgress = 0;
    out.meanProgress = 0;
    out.leaderProgress = 0;
    out.minProgress = 1;
    out.maxProgress = 0;
    out.spread = 0;
    let leaderMesh = null;
    let leaderProg = -1;
    const addMarble = (m) => {
        if (!m || !m.mesh) return;
        const fi = m.userData && Number.isFinite(m.userData.frameIdx) ? m.userData.frameIdx : 0;
        const prog = Math.max(0, Math.min(1, fi / Math.max(1, PATH_STEPS)));
        out.meanPos.add(m.mesh.position);
        out.count++;
        out.sumProgress += prog;
        if (prog < out.minProgress) out.minProgress = prog;
        if (prog > out.maxProgress) out.maxProgress = prog;
        if (prog > leaderProg || !leaderMesh) {
            leaderProg = prog;
            leaderMesh = m;
        }
    };
    for (const m of marbles) {
        if (m && m.userData && !m.userData.finished) addMarble(m);
    }
    if (out.count === 0) {
        for (const m of marbles) {
            if (m && m.mesh && m.mesh.visible) addMarble(m);
        }
    }
    if (out.count === 0) return 0;
    out.meanPos.multiplyScalar(1 / out.count);
    out.meanProgress = out.sumProgress / out.count;
    out.leaderProgress = leaderProg;
    out.spread = Math.max(0, out.maxProgress - out.minProgress);
    if (leaderMesh) out.leaderPos.copy(leaderMesh.mesh.position);
    else out.leaderPos.copy(out.meanPos);
    return out.count;
}

const cameraAvgScratch = new THREE.Vector3();
const cameraDesiredScratch = new THREE.Vector3();
const cameraLookRetargetFrom = new THREE.Vector3();
let cameraLookRetargetActive = false;
let cameraLookRetargetStart = 0;
const CAMERA_LOOK_RETARGET_DURATION = 1000;

// Smoothly retarget the camera over 1s after a marble is removed from play.
function startCameraLookRetarget() {
    cameraLookRetargetFrom.copy(camSmoothLook);
    cameraLookRetargetStart = performance.now();
    cameraLookRetargetActive = true;
}

const cameraTransitionFromPos = new THREE.Vector3();
const cameraTransitionFromLook = new THREE.Vector3();
const cameraRenderPos = new THREE.Vector3();
const cameraRenderLook = new THREE.Vector3();
let cameraTransitionActive = false;
let cameraTransitionStart = 0;
const RACE_CAM_TRANSITION_DURATION = 1.5;

const finishCamBlendFromPos = new THREE.Vector3();
const finishCamBlendFromLook = new THREE.Vector3();
const finishCamBlendToPos = new THREE.Vector3();
const finishCamBlendToLook = new THREE.Vector3();
let finishCamBlendActive = false;
let finishCamBlendStart = 0;
let finishCamBlendFromFov = 75;
const finishCamBlendToFov = 75;
const FINISH_CAM_BLEND_DURATION = 1.5;

function updateFinishCamBlend(now) {
    if (!finishCamBlendActive) return;
    const t = Math.min(1, (now - finishCamBlendStart) / (FINISH_CAM_BLEND_DURATION * 1000));
    const e = 0.5 - 0.5 * Math.cos(Math.PI * t);
    cameraRenderPos.lerpVectors(finishCamBlendFromPos, finishCamBlendToPos, e);
    cameraRenderLook.lerpVectors(finishCamBlendFromLook, finishCamBlendToLook, e);
    camera.position.copy(cameraRenderPos);
    camera.lookAt(cameraRenderLook);
    const fov = finishCamBlendFromFov + (finishCamBlendToFov - finishCamBlendFromFov) * e;
    if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
    }
    if (t >= 1) finishCamBlendActive = false;
}

function updateCamera() {
    if (marbles.length === 0) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - lastCameraTime) / 1000));
    lastCameraTime = now;

    // Lineup and Ready-Go: use the configured pre-start camera exactly.
    if (!raceStarted) {
        const pc = getPreStartCam();
        camSmoothPos.set(pc.pos.x, pc.pos.y, pc.pos.z);
        camSmoothLook.set(pc.look.x, pc.look.y, pc.look.z);
        cameraLookInitialized = true;
        camera.position.copy(camSmoothPos);
        camera.lookAt(camSmoothLook);
        if (Math.abs(camera.fov - 75) > 0.01) {
            camera.fov = 75;
            camera.updateProjectionMatrix();
        }
        return;
    }

    const focus = cameraGroupFocus;
    if (getMarbleGroupFocus(focus) === 0) return;
    const speedMode = levelConfig && levelConfig.cameraSpeedMode === 'fixed' ? 'fixed' : 'dynamic';
    const favorLeader = !levelConfig || levelConfig.cameraFavorLeader !== false;
    const spreadFactor = Math.max(0, Math.min(1, (focus.spread - 0.08) / 0.3));
    const leaderBias = favorLeader ? spreadFactor * 0.75 : 0;
    const targetProgress = focus.meanProgress + (focus.leaderProgress - focus.meanProgress) * leaderBias;
    const lookFocus = cameraAutoLookScratch.copy(focus.meanPos).lerp(focus.leaderPos, leaderBias);
    if (cameraPathLength > 0) {
        if (cameraHoldRemaining > 0) {
            cameraHoldRemaining = Math.max(0, cameraHoldRemaining - dt * 1000);
        } else {
            const prevDist = cameraPathDistance;
            let nextDist = prevDist;
            if (speedMode === 'fixed') {
                const speed = Number(levelConfig.cameraPathSpeed) || 45;
                nextDist = Math.min(cameraPathLength, prevDist + speed * dt);
            } else {
                const targetDist = Math.max(0, Math.min(cameraPathLength, targetProgress * cameraPathLength));
                const follow = 1 - Math.exp(-DYNAMIC_CAMERA_FOLLOW_RATE * dt);
                let step = (targetDist - prevDist) * follow;
                const maxStep = Math.max(120, cameraPathLength * 0.8) * dt;
                step = Math.max(-maxStep, Math.min(maxStep, step));
                nextDist = Math.max(0, Math.min(cameraPathLength, prevDist + step));
            }
            const pts = (levelConfig && levelConfig.cameraPath) || [];
            let holdIdx = -1;
            let holdDist = Infinity;
            if (pts.length && cameraPathPointU.length === pts.length) {
                for (let i = 0; i < pts.length; i++) {
                    const p = pts[i];
                    if (!p || p.framing !== 'manual') continue;
                    const hold = Number(p.hold);
                    if (!Number.isFinite(hold) || hold <= 0) continue;
                    if (cameraHoldsTriggered.has(i)) continue;
                    const u = cameraPathPointU[i];
                    if (!Number.isFinite(u)) continue;
                    const d = Math.max(0, Math.min(cameraPathLength, u * cameraPathLength));
                    if (d >= prevDist - 1e-4 && d <= nextDist + 1e-4 && d < holdDist) {
                        holdDist = d;
                        holdIdx = i;
                    }
                }
            }
            if (holdIdx >= 0) {
                cameraPathDistance = holdDist;
                cameraHoldRemaining = Number(pts[holdIdx].hold) || 0;
                cameraHoldsTriggered.add(holdIdx);
            } else {
                cameraPathDistance = nextDist;
            }
        }
    }
    const desiredPos = cameraDesiredScratch;
    if (!sampleCameraPath(cameraPathDistance, desiredPos)) {
        const pc = getPreStartCam();
        desiredPos.set(pc.pos.x, pc.pos.y, pc.pos.z);
    }
    camSmoothPos.copy(desiredPos);
    const pathU = cameraPathLength > 0 ? Math.min(1, Math.max(0, cameraPathDistance / cameraPathLength)) : 0;
    const framing = evaluateCameraPathFraming(pathU, lookFocus, cameraFramingLookScratch);
    const targetLook = cameraFramingLookScratch;
    if (!cameraLookInitialized) {
        camSmoothLook.copy(targetLook);
        cameraLookInitialized = true;
        cameraLookRetargetActive = false;
    } else if (cameraLookRetargetActive) {
        const t = Math.min(1, (now - cameraLookRetargetStart) / CAMERA_LOOK_RETARGET_DURATION);
        const e = 0.5 - 0.5 * Math.cos(Math.PI * t);
        camSmoothLook.lerpVectors(cameraLookRetargetFrom, targetLook, e);
        if (t >= 1) cameraLookRetargetActive = false;
    } else if (framing.manual) {
        camSmoothLook.copy(targetLook);
    } else {
        camSmoothLook.lerp(targetLook, 0.12);
    }
    const targetFov = Math.max(5, Math.min(170, Number(framing.fov) || 75));
    if (Math.abs(camera.fov - targetFov) > 0.02) {
        camera.fov += (targetFov - camera.fov) * 0.25;
        if (Math.abs(camera.fov - targetFov) < 0.05) camera.fov = targetFov;
        camera.updateProjectionMatrix();
    }
    if (cameraTransitionActive) {
        // Smooth ease-in-out blend from the pre-start camera to the race camera.
        const t = Math.min(1, (now - cameraTransitionStart) / (RACE_CAM_TRANSITION_DURATION * 1000));
        const e = 0.5 - 0.5 * Math.cos(Math.PI * t);
        cameraRenderPos.lerpVectors(cameraTransitionFromPos, camSmoothPos, e);
        cameraRenderLook.lerpVectors(cameraTransitionFromLook, camSmoothLook, e);
        camera.position.copy(cameraRenderPos);
        camera.lookAt(cameraRenderLook);
        if (t >= 1) cameraTransitionActive = false;
    } else {
        camera.position.copy(camSmoothPos);
        camera.lookAt(camSmoothLook);
    }
}

function checkGameOver() {
    if (raceFinished) return;
    let active = 0;
    marbles.forEach(m => { if (!m.userData.finished) active++; });
    if (active === 0 && raceStarted) {
        raceFinished = true;
        finishCamTransitioning = true;
        finishCamStartPos.copy(camSmoothPos);
        finishCamStartLook.copy(camSmoothLook);
        finishCamStartTime = performance.now();
        setTimeout(endRace, 1000);
    }
}

let editorChutes = [];
let editorEnemies = [];
let finishCamSelected = false;
let preStartCamSelected = false;
let selectedCam = null;
let selectedCamPart = null;
let activeChuteIndex = 0;
let selectedPointIndex = -1;
let selectedCameraPathIndex = -1;
let dragState = null;
let editorView = { scale: 1, minX: 0, minZ: 0, pad: 24 };
let editorPanX = 0;
let editorPanY = 0;
let editorEnabled = true;
let editorMode = 'chutes';
let chuteTool = 'move';
let chuteSlopePreset = 'default';
let undoStack = [];
let isRestoringUndo = false;
let undoFieldArmed = null;
const UNDO_LIMIT = 100;

function snapshotEditorState() {
    return JSON.parse(JSON.stringify({
        chutes: editorChutes,
        enemies: editorEnemies,
        cameraPath: (levelConfig && levelConfig.cameraPath) || [],
        cameraPathSpeed: (levelConfig && levelConfig.cameraPathSpeed) || 45,
        cameraSpeedMode: (levelConfig && levelConfig.cameraSpeedMode === 'fixed') ? 'fixed' : 'dynamic',
        cameraFavorLeader: !levelConfig || levelConfig.cameraFavorLeader !== false,
        preStartCamera: getPreStartCam(),
        finishCamera: getFinishCam(),
        environment: (levelConfig && levelConfig.environment) || {},
        physics: { ...params },
        activeChuteIndex
    }));
}

function pushUndoState() {
    if (!editorEnabled || isRestoringUndo) return;
    const snap = snapshotEditorState();
    const last = undoStack[undoStack.length - 1];
    if (last && JSON.stringify(last) === JSON.stringify(snap)) return;
    undoStack.push(snap);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
}

function restoreEditorState(snap) {
    if (!snap) return;
    isRestoringUndo = true;
    try {
        editorChutes = cloneChutes(snap.chutes || []);
        activeChuteIndex = Math.max(0, Math.min(Number(snap.activeChuteIndex) || 0, Math.max(0, editorChutes.length - 1)));
        editorEnemies = normalizeEnemyConfig(snap.enemies || []);
        levelConfig.cameraPath = normalizeCameraPath(snap.cameraPath || []);
        levelConfig.cameraPathSpeed = snap.cameraPathSpeed || 45;
        levelConfig.cameraSpeedMode = snap.cameraSpeedMode === 'fixed' ? 'fixed' : 'dynamic';
        levelConfig.cameraFavorLeader = snap.cameraFavorLeader !== false;
        levelConfig.preStartCamera = JSON.parse(JSON.stringify(snap.preStartCamera));
        levelConfig.finishCamera = JSON.parse(JSON.stringify(snap.finishCamera));
        levelConfig.environment = JSON.parse(JSON.stringify(snap.environment || {}));
        if (snap.physics) {
            for (const key in params) {
                if (typeof snap.physics[key] === 'number') params[key] = snap.physics[key];
            }
            applyPhysics();
        }
        selectedPointIndex = -1;
        selectedCameraPathIndex = -1;
        selectedCam = null;
        selectedCamPart = null;
        finishCamSelected = false;
        preStartCamSelected = false;
        edit3dSelection = null;
        edit3dMultiSelection = [];
        edit3dDrag = null;
        edit3dEnemyDrag = null;
        edit3dBoxSelect = null;
        hideEdit3DBoxRect();
        applyLevelConfig(levelConfig);
        applyEditorChutes();
        if (editorEnabled) {
            syncChuteControls();
            syncFinishCam();
            refreshCameraPathUI();
            updateFinishCamSelectionUI();
            renderEdit3DEnemyList();
            syncEnvironmentUI();
            drawChuteEditor();
        }
        if (edit3d) {
            buildEdit3DOverlay();
            updateEdit3DGizmo();
        }
        syncCameraFramingUI();
        updateCameraPreview();
    } finally {
        isRestoringUndo = false;
    }
}

function undoLastEditorAction() {
    if (undoStack.length === 0) return false;
    const snap = undoStack.pop();
    restoreEditorState(snap);
    return true;
}
const EDITOR_MODE_SECTIONS = {
    chutes: 'chuteEditorSection',
    camera: 'cameraEditorSection',
    items: 'enemiesEditorSection',
    environment: 'environmentEditorSection'
};
const MIN_EDITOR_SPAN = 400;

function setupEditorModeControls() {
    document.querySelectorAll('.editor-mode-btn').forEach(btn => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = '1';
        btn.addEventListener('click', () => setEditorMode(btn.dataset.mode));
    });
    document.querySelectorAll('.chute-tool-btn').forEach(btn => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = '1';
        btn.addEventListener('click', () => setChuteTool(btn.dataset.tool));
    });
}

function setChuteTool(tool) {
    if (!['move', 'scale', 'roll'].includes(tool)) tool = 'move';
    chuteTool = tool;
    document.querySelectorAll('.chute-tool-btn').forEach(btn => {
        const active = btn.dataset.tool === tool;
        btn.classList.toggle('btn-warning', active);
        btn.classList.toggle('btn-outline-light', !active);
    });
    if (edit3d) {
        edit3dDrag = null;
        updateEdit3DGizmo();
    }
}

function getChutePresetSlopeAngle(chute) {
    const base = Number(chute && chute.defaultSlope != null ? chute.defaultSlope : 9) || 9;
    if (chuteSlopePreset === 'gentle') return Math.max(0, base * 0.5);
    if (chuteSlopePreset === 'steep') return base * 2;
    return base;
}

function setChuteSlopePreset(preset) {
    if (!['gentle', 'default', 'steep'].includes(preset)) preset = 'default';
    chuteSlopePreset = preset;
    updateChutePieceToolsUI();
}

function updateChutePieceToolsUI() {
    const tools = document.getElementById('chutePieceTools');
    if (!tools) return;
    const chute = editorChutes[activeChuteIndex];
    const isFinal = !!chute && chute.points.length > 0 && selectedPointIndex === chute.points.length - 1;
    tools.style.display = isFinal ? 'block' : 'none';
    const base = Number(chute && chute.defaultSlope != null ? chute.defaultSlope : 9) || 9;
    const angles = { gentle: Math.max(0, base * 0.5), default: base, steep: base * 2 };
    document.querySelectorAll('.chute-slope-preset-btn').forEach(btn => {
        const preset = btn.dataset.slope;
        const active = preset === chuteSlopePreset;
        btn.classList.toggle('btn-warning', active);
        btn.classList.toggle('btn-outline-light', !active);
        btn.title = `${preset[0].toUpperCase() + preset.slice(1)} slope (${angles[preset].toFixed(1)}°)`;
    });
}

function setupChutePieceControls() {
    document.querySelectorAll('.chute-turn-btn').forEach(btn => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = '1';
        btn.addEventListener('click', () => {
            createChuteTurnPiece(btn.dataset.direction, btn.dataset.tightness);
        });
    });
    document.querySelectorAll('.chute-slope-preset-btn').forEach(btn => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = '1';
        btn.addEventListener('click', () => setChuteSlopePreset(btn.dataset.slope));
    });
}

function createChuteTurnPiece(direction, tightness) {
    const chute = editorChutes[activeChuteIndex];
    if (!chute || !chute.points || chute.points.length === 0) return;
    const lastIdx = chute.points.length - 1;
    if (selectedPointIndex !== lastIdx) return;
    const lastPoint = chute.points[lastIdx];
    const resolved = resolveChuteControlPoints(chute, chute.points);
    const segs = buildChuteSegments3D(resolved);
    let f = { x: 0, z: -1 };
    if (segs.length > 0) {
        const s = segs[segs.length - 1];
        let dx = s.p3.x - s.c2.x;
        let dz = s.p3.z - s.c2.z;
        if (Math.hypot(dx, dz) < 1e-4) {
            dx = s.p3.x - s.p0.x;
            dz = s.p3.z - s.p0.z;
        }
        const len = Math.hypot(dx, dz);
        if (len > 1e-5) f = { x: dx / len, z: dz / len };
    }
    const side = direction === 'left'
        ? { x: f.z, z: -f.x }
        : { x: -f.z, z: f.x };
    const width = Number(chute.defaultWidth) || 18;
    const radiusMap = {
        tight: Math.max(28, width * 1.8),
        medium: Math.max(55, width * 3.5),
        sweeping: Math.max(90, width * 6)
    };
    const R = radiusMap[tightness] || radiusMap.medium;
    const px = Number(lastPoint.x) || 0;
    const pz = Number(lastPoint.z) || 0;
    const endX = px + (side.x + f.x) * R;
    const endZ = pz + (side.z + f.z) * R;
    const k = R * 0.5522847498;
    const c1 = { x: px + f.x * k, z: pz + f.z * k };
    const c2 = { x: endX - side.x * k, z: endZ - side.z * k };
    const finalY = pointEffectiveY(chute, lastIdx);
    const slopeDeg = getChutePresetSlopeAngle(chute);
    const horizontalLen = R * Math.PI / 2;
    const endY = finalY - horizontalLen * Math.tan(slopeDeg * Math.PI / 180);
    pushUndoState();
    lastPoint.handleOut = { x: c1.x - px, z: c1.z - pz };
    chute.points.push({
        x: endX,
        y: endY,
        z: endZ,
        handleIn: { x: c2.x - endX, z: c2.z - endZ },
        handleOut: null,
        width: null,
        slope: slopeDeg,
        roll: null
    });
    const newIdx = chute.points.length - 1;
    selectedPointIndex = newIdx;
    edit3dSelection = { type: 'point', chuteIndex: activeChuteIndex, pointIndex: newIdx };
    edit3dMultiSelection = [edit3dSelection];
    applyEditorChutes();
    syncEditorFrom3DSelection();
}

function setEditorMode(mode) {
    if (!EDITOR_MODE_SECTIONS[mode]) mode = 'chutes';
    editorMode = mode;
    Object.entries(EDITOR_MODE_SECTIONS).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.style.display = key === mode ? '' : 'none';
    });
    const chuteTools = document.getElementById('chuteTools');
    if (chuteTools) chuteTools.style.display = mode === 'chutes' ? 'block' : 'none';
    document.querySelectorAll('.editor-mode-btn').forEach(btn => {
        const active = btn.dataset.mode === mode;
        btn.classList.toggle('btn-warning', active);
        btn.classList.toggle('btn-outline-light', !active);
    });
    edit3dSelection = null;
    edit3dMultiSelection = [];
    edit3dDrag = null;
    edit3dEnemyDrag = null;
    edit3dBoxSelect = null;
    selectedCameraPathIndex = -1;
    selectedCam = null;
    selectedCamPart = null;
    finishCamSelected = false;
    preStartCamSelected = false;
    hideEdit3DBoxRect();
    if (editorEnabled) {
        refreshCameraPathUI();
        updateFinishCamSelectionUI();
    }
    if (edit3d) {
        buildEdit3DOverlay();
        updateEdit3DGizmo();
    }
    syncCameraFramingUI();
    syncCameraTravelUI();
    updateCameraPreview();
}

function cloneChutes(list) {
    return JSON.parse(JSON.stringify(list));
}

function isCameraPathMode() {
    const el = document.getElementById('cameraPathMode');
    return !!(el && el.checked);
}

function getCameraPathPoints() {
    if (!levelConfig.cameraPath) levelConfig.cameraPath = [];
    return levelConfig.cameraPath;
}

function closestCameraPathIndex(cx, cy) {
    let best = -1;
    let bestDist = 10;
    getCameraPathPoints().forEach((p, i) => {
        const pt = worldToCanvas(p.x, p.z);
        const d = Math.hypot(pt.x - cx, pt.y - cy);
        if (d < bestDist) { bestDist = d; best = i; }
    });
    return best;
}

function refreshCameraPathUI() {
    const speed = document.getElementById('cameraPathSpeed');
    if (speed) speed.value = levelConfig.cameraPathSpeed;
    const y = document.getElementById('camPathY');
    if (y) {
        const p = getCameraPathPoints()[selectedCameraPathIndex];
        y.value = p ? p.y : '';
    }
    syncCameraTravelUI();
}

function syncCameraTravelUI() {
    const menu = document.getElementById('cameraTravelMenu');
    if (!menu) return;
    const show = !!edit3d && editorMode === 'camera';
    menu.style.display = show ? 'block' : 'none';
    if (!show) return;
    const mode = levelConfig && levelConfig.cameraSpeedMode === 'fixed' ? 'fixed' : 'dynamic';
    const dynBtn = document.getElementById('camSpeedDynamic');
    const fixedBtn = document.getElementById('camSpeedFixed');
    if (dynBtn) {
        dynBtn.classList.toggle('btn-warning', mode === 'dynamic');
        dynBtn.classList.toggle('btn-outline-light', mode !== 'dynamic');
    }
    if (fixedBtn) {
        fixedBtn.classList.toggle('btn-warning', mode === 'fixed');
        fixedBtn.classList.toggle('btn-outline-light', mode !== 'fixed');
    }
    const fixedControls = document.getElementById('camSpeedFixedControls');
    const dynControls = document.getElementById('camSpeedDynamicControls');
    if (fixedControls) fixedControls.style.display = mode === 'fixed' ? 'block' : 'none';
    if (dynControls) dynControls.style.display = mode === 'dynamic' ? 'block' : 'none';
    const speedEl = document.getElementById('cameraPathSpeed');
    if (speedEl && document.activeElement !== speedEl) speedEl.value = levelConfig.cameraPathSpeed;
    const favorEl = document.getElementById('camSpeedFavorLeader');
    if (favorEl) favorEl.checked = !levelConfig || levelConfig.cameraFavorLeader !== false;
}

function setupCameraTravelControls() {
    const dynBtn = document.getElementById('camSpeedDynamic');
    if (dynBtn && !dynBtn.dataset.bound) {
        dynBtn.dataset.bound = '1';
        dynBtn.addEventListener('click', () => {
            if ((levelConfig.cameraSpeedMode || 'dynamic') === 'dynamic') {
                syncCameraTravelUI();
                return;
            }
            pushUndoState();
            levelConfig.cameraSpeedMode = 'dynamic';
            syncCameraTravelUI();
        });
    }
    const fixedBtn = document.getElementById('camSpeedFixed');
    if (fixedBtn && !fixedBtn.dataset.bound) {
        fixedBtn.dataset.bound = '1';
        fixedBtn.addEventListener('click', () => {
            if (levelConfig.cameraSpeedMode === 'fixed') {
                syncCameraTravelUI();
                return;
            }
            pushUndoState();
            levelConfig.cameraSpeedMode = 'fixed';
            syncCameraTravelUI();
        });
    }
    const favorEl = document.getElementById('camSpeedFavorLeader');
    if (favorEl && !favorEl.dataset.bound) {
        favorEl.dataset.bound = '1';
        favorEl.addEventListener('change', () => {
            levelConfig.cameraFavorLeader = favorEl.checked;
            syncCameraTravelUI();
        });
    }
}

function makeNextChute() {
    const prev = editorChutes[editorChutes.length - 1];
    let start = { x: 0, z: 0 };
    let dir = { x: 0, z: -1 };
    let startY = 180;
    let color = '#6b46c1';
    let width = 18;
    let slope = 9;
    if (prev && prev.points && prev.points.length > 0) {
        const pts = prev.points;
        const last = pts[pts.length - 1];
        start = { x: last.x, z: last.z };
        if (pts.length > 1) {
            const before = pts[pts.length - 2];
            const dx = last.x - before.x;
            const dz = last.z - before.z;
            const len = Math.hypot(dx, dz);
            if (len > 1e-6) dir = { x: dx / len, z: dz / len };
        }
        const samples = sampleChute(prev);
        if (samples.length > 0) startY = samples[samples.length - 1].y;
        color = prev.color || color;
        width = prev.defaultWidth || width;
        slope = prev.defaultSlope != null ? prev.defaultSlope : slope;
    }
    return {
        id: 'chute-' + (Date.now()),
        color,
        defaultWidth: width,
        defaultSlope: slope,
        startY,
        points: [
            { x: start.x, y: null, z: start.z, handleIn: null, handleOut: null, width: null, slope: null, roll: null },
            { x: start.x + dir.x * 200, y: null, z: start.z + dir.z * 200, handleIn: null, handleOut: null, width: null, slope: null, roll: null }
        ]
    };
}

function setupSettingsUI() {
    const saveBtn = document.getElementById('saveSettings');
    if (saveBtn) saveBtn.addEventListener('click', saveSettings);
    const pc = document.getElementById('physicsControls');
    if (pc) pc.style.display = editorEnabled ? '' : 'none';
    const controls = document.getElementById('controls');
    if (controls) controls.style.display = editorEnabled ? '' : 'none';
    const fps = document.getElementById('fpsPanel');
    if (fps) fps.style.display = editorEnabled ? '' : 'none';
    const editor = document.getElementById('chuteEditor');
    if (!editor) return;
    if (!editorEnabled) { editor.style.display = 'none'; return; }
    editor.style.display = 'block';
    editorChutes = cloneChutes(levelConfig.chutes);
    editorEnemies = normalizeEnemyConfig(levelConfig.enemies || []);
    finishCamSelected = false;
    activeChuteIndex = 0;
    selectedPointIndex = -1;
    setupEditorControls();
    setupEdit3DEditorControls();
    setupEditorCanvas();
    setupEditorModeControls();
    setupChutePieceControls();
    setupCameraFramingControls();
    setupCameraTravelControls();
    setupEnvironmentUI();
    setEditorMode(editorMode);
    setChuteTool(chuteTool);
    setChuteSlopePreset(chuteSlopePreset);
    syncChuteControls();
    renderItemPalette();
    renderEdit3DEnemyList();
    syncEnvironmentUI();
    syncFinishCam();
    refreshCameraPathUI();
    const cameraSelect2 = document.getElementById('cameraSelect');
    if (cameraSelect2) cameraSelect2.value = selectedCam === 'preStart' ? 'preStart' : 'finish';
    fitEditorView();
    drawChuteEditor();
}

function setupEditorControls() {
    const select = document.getElementById('chuteSelect');
    if (select && !select.dataset.bound) {
        select.dataset.bound = '1';
        select.addEventListener('change', () => {
            activeChuteIndex = Number(select.value) || 0;
            selectedPointIndex = -1;
            edit3dSelection = null;
            syncChuteControls();
            fitEditorView();
            drawChuteEditor();
            refresh3DFromEditor2D();
        });
    }
    const addBtn = document.getElementById('addChute');
    if (addBtn && !addBtn.dataset.bound) {
        addBtn.dataset.bound = '1';
        addBtn.addEventListener('click', () => {
            pushUndoState();
            editorChutes.push(makeNextChute());
            activeChuteIndex = editorChutes.length - 1;
            selectedPointIndex = -1;
            edit3dSelection = null;
            fitEditorView();
            applyEditorChutes();
        });
    }
    const dupBtn = document.getElementById('duplicateChute');
    if (dupBtn && !dupBtn.dataset.bound) {
        dupBtn.dataset.bound = '1';
        dupBtn.addEventListener('click', () => {
            const src = editorChutes[activeChuteIndex];
            if (!src) return;
            pushUndoState();
            const copy = cloneChutes([src])[0];
            copy.id = 'chute-' + (Date.now());
            copy.points = copy.points.map(p => ({ ...p, x: p.x + 40 }));
            editorChutes.push(copy);
            activeChuteIndex = editorChutes.length - 1;
            selectedPointIndex = -1;
            edit3dSelection = null;
            fitEditorView();
            applyEditorChutes();
        });
    }
    const delBtn = document.getElementById('deleteChute');
    if (delBtn && !delBtn.dataset.bound) {
        delBtn.dataset.bound = '1';
        delBtn.addEventListener('click', () => {
            if (editorChutes.length <= 1) { alert('A level needs at least one chute'); return; }
            pushUndoState();
            editorChutes.splice(activeChuteIndex, 1);
            activeChuteIndex = Math.max(0, activeChuteIndex - 1);
            selectedPointIndex = -1;
            edit3dSelection = null;
            fitEditorView();
            applyEditorChutes();
        });
    }
    const fitBtn = document.getElementById('fitChute');
    if (fitBtn && !fitBtn.dataset.bound) {
        fitBtn.dataset.bound = '1';
        fitBtn.addEventListener('click', () => {
            fitEditorView();
            drawChuteEditor();
        });
    }
    const locateBtn = document.getElementById('locateChute');
    if (locateBtn && !locateBtn.dataset.bound) {
        locateBtn.dataset.bound = '1';
        locateBtn.addEventListener('click', () => {
            locateEditorChute();
            drawChuteEditor();
        });
    }
    const color = document.getElementById('chuteColor');
    const width = document.getElementById('chuteWidth');
    const slope = document.getElementById('chuteSlope');
    const startY = document.getElementById('chuteStartY');
    [color, width, slope, startY].forEach(el => {
        if (!el || el.dataset.bound) return;
        el.dataset.bound = '1';
        el.addEventListener('input', () => {
            const chute = editorChutes[activeChuteIndex];
            if (!chute) return;
            if (el === color) chute.color = el.value;
            if (el === width) chute.defaultWidth = Number(el.value) || 1;
            if (el === slope) chute.defaultSlope = Number(el.value) || 0;
            if (el === startY) chute.startY = Number(el.value) || 0;
            if (el === color) {
                drawChuteEditor();
                refresh3DFromEditor2D();
            } else {
                previewEditorChuteChange();
            }
        });
        el.addEventListener('change', () => { applyEditorChutes(); });
    });
    const pw = document.getElementById('pointWidth');
    const ps = document.getElementById('pointSlope');
    const pr = document.getElementById('pointRoll');
    [pw, ps, pr].forEach(el => {
        if (!el || el.dataset.bound) return;
        el.dataset.bound = '1';
        el.addEventListener('input', () => {
            const p = activePoint();
            if (!p) return;
            if (el === pw) p.width = el.value === '' ? null : Number(el.value);
            if (el === ps) p.slope = el.value === '' ? null : Number(el.value);
            if (el === pr) p.roll = el.value === '' ? null : Number(el.value);
            drawChuteEditor();
            refresh3DFromEditor2D();
        });
        el.addEventListener('change', () => { applyEditorChutes(); });
    });
    const reset = document.getElementById('resetHandles');
    if (reset && !reset.dataset.bound) {
        reset.dataset.bound = '1';
        reset.addEventListener('click', () => {
            const p = activePoint();
            if (!p) return;
            pushUndoState();
            p.handleIn = null;
            p.handleOut = null;
            applyEditorChutes();
        });
    }
    const saveChute = document.getElementById('saveChute');
    if (saveChute && !saveChute.dataset.bound) {
        saveChute.dataset.bound = '1';
        saveChute.addEventListener('click', () => { saveSettings(); });
    }
    const saveTest = document.getElementById('saveTestBtn');
    if (saveTest && !saveTest.dataset.bound) {
        saveTest.dataset.bound = '1';
        saveTest.addEventListener('click', () => { saveAndTest(); });
    }
    const cameraSelect = document.getElementById('cameraSelect');
    if (cameraSelect && !cameraSelect.dataset.bound) {
        cameraSelect.dataset.bound = '1';
        cameraSelect.addEventListener('change', () => {
            selectedCam = cameraSelect.value === 'preStart' ? 'preStart' : 'finish';
            selectedCamPart = 'pos';
            finishCamSelected = selectedCam === 'finish';
            preStartCamSelected = selectedCam === 'preStart';
            if (edit3d) edit3dSelection = { type: 'camPos', cam: selectedCam, part: 'pos' };
            updateFinishCamSelectionUI();
            syncFinishCam();
            drawChuteEditor();
            refresh3DFromEditor2D();
        });
    }
    const delPoint = document.getElementById('deletePoint');
    if (delPoint && !delPoint.dataset.bound) {
        delPoint.dataset.bound = '1';
        delPoint.addEventListener('click', () => {
            const pointSels = getEdit3DSelectionList().filter(s => s.type === 'point');
            if (pointSels.length > 0) {
                deleteSelectedEditorItem();
                return;
            }
            const chute = editorChutes[activeChuteIndex];
            if (!chute) return;
            deleteChutePointAt(activeChuteIndex, selectedPointIndex >= 0 ? selectedPointIndex : chute.points.length - 1);
        });
    }
    const pathMode = document.getElementById('cameraPathMode');
    if (pathMode && !pathMode.dataset.bound) {
        pathMode.dataset.bound = '1';
        pathMode.addEventListener('change', () => {
            selectedCameraPathIndex = -1;
            refreshCameraPathUI();
            drawChuteEditor();
            refresh3DFromEditor2D();
        });
    }
    const pathSpeed = document.getElementById('cameraPathSpeed');
    if (pathSpeed && !pathSpeed.dataset.bound) {
        pathSpeed.dataset.bound = '1';
        pathSpeed.addEventListener('change', () => {
            const v = Number(pathSpeed.value);
            levelConfig.cameraPathSpeed = isFinite(v) && v > 0 ? v : 45;
            refreshCameraPathUI();
        });
    }
    const pathY = document.getElementById('camPathY');
    if (pathY && !pathY.dataset.bound) {
        pathY.dataset.bound = '1';
        pathY.addEventListener('change', () => {
            const p = getCameraPathPoints()[selectedCameraPathIndex];
            if (!p) return;
            const v = Number(pathY.value);
            p.y = isFinite(v) ? v : 0;
            syncCameraPathEdits();
        });
    }
    const clearPath = document.getElementById('clearCameraPath');
    if (clearPath && !clearPath.dataset.bound) {
        clearPath.dataset.bound = '1';
        clearPath.addEventListener('click', () => {
            pushUndoState();
            getCameraPathPoints().length = 0;
            selectedCameraPathIndex = -1;
            if (edit3dSelection && edit3dSelection.type === 'camPath') edit3dSelection = null;
            syncCameraPathEdits();
        });
    }
    const setCamPathBtn = document.getElementById('setCameraPathFromChute');
    if (setCamPathBtn && !setCamPathBtn.dataset.bound) {
        setCamPathBtn.dataset.bound = '1';
        setCamPathBtn.addEventListener('click', () => {
            const modal = document.getElementById('cameraPathConfirmModal');
            if (modal) modal.style.display = 'flex';
        });
    }
    const camPathCancel = document.getElementById('cameraPathConfirmCancel');
    if (camPathCancel && !camPathCancel.dataset.bound) {
        camPathCancel.dataset.bound = '1';
        camPathCancel.addEventListener('click', () => {
            const modal = document.getElementById('cameraPathConfirmModal');
            if (modal) modal.style.display = 'none';
        });
    }
    const camPathApply = document.getElementById('cameraPathConfirmApply');
    if (camPathApply && !camPathApply.dataset.bound) {
        camPathApply.dataset.bound = '1';
        camPathApply.addEventListener('click', () => {
            pushUndoState();
            const pathPts = getCameraPathPoints();
            const generated = buildCameraPathFromChutes(editorChutes);
            pathPts.length = 0;
            generated.forEach(p => pathPts.push(p));
            selectedCameraPathIndex = -1;
            if (edit3dSelection && edit3dSelection.type === 'camPath') edit3dSelection = null;
            const modal = document.getElementById('cameraPathConfirmModal');
            if (modal) modal.style.display = 'none';
            syncCameraPathEdits();
        });
    }
}

function getPreStartCam() {
    if (!levelConfig) return { pos: { x: 0, y: 220, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    if (!levelConfig.preStartCamera) levelConfig.preStartCamera = { pos: { x: 0, y: 220, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    return levelConfig.preStartCamera;
}

function getFinishCam() {
    if (!levelConfig) return { pos: { x: 0, y: 200, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    if (!levelConfig.finishCamera) levelConfig.finishCamera = { pos: { x: 0, y: 200, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    return levelConfig.finishCamera;
}

function getSelectedCam() {
    return selectedCam === 'preStart' ? getPreStartCam() : getFinishCam();
}

function syncFinishCam() {
    const cam = getSelectedCam();
    const ids = ['fcPosX','fcPosY','fcPosZ','fcLookX','fcLookY','fcLookZ'];
    const vals = [cam.pos.x, cam.pos.y, cam.pos.z, cam.look.x, cam.look.y, cam.look.z];
    ids.forEach((id, i) => { const el = document.getElementById(id); if (el) el.value = vals[i]; });
    const part = selectedCamPart === 'look' ? 'look' : 'pos';
    const height = document.getElementById('finishCamHeight');
    if (height) height.value = cam[part].y;
    const heightValue = document.getElementById('finishCamHeightValue');
    if (heightValue) heightValue.textContent = Math.round(cam[part].y);
}

function pointEffectiveY(chute, index) {
    const p = chute.points[index];
    if (!p) return null;
    if (p.y != null) return Number(p.y);
    const samples = sampleChute(chute);
    let best = Infinity;
    let y = chute.startY;
    samples.forEach(s => {
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d < best) { best = d; y = s.y; }
    });
    return y;
}

function updateFinishCamSelectionUI() {
    const wrap = document.getElementById('finishCamHeightWrap');
    const camActive = selectedCam === 'finish' || selectedCam === 'preStart';
    const chute = editorChutes[activeChuteIndex];
    const point = !camActive && chute && selectedPointIndex >= 0 ? chute.points[selectedPointIndex] : null;
    const visible = camActive || !!point;
    if (wrap) wrap.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    const label = document.getElementById('finishCamHeightLabel');
    const height = document.getElementById('finishCamHeight');
    const heightValue = document.getElementById('finishCamHeightValue');
    if (camActive) {
        if (label) label.textContent = 'Cam Y';
        syncFinishCam();
        return;
    }
    if (label) label.textContent = 'Point Y';
    const y = pointEffectiveY(chute, selectedPointIndex);
    if (height) height.value = y;
    if (heightValue) heightValue.textContent = Math.round(y);
}

const fcIds = ['fcPosX','fcPosY','fcPosZ','fcLookX','fcLookY','fcLookZ'];
fcIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('input', () => {
        if (!levelConfig) return;
        const cam = getSelectedCam();
        cam.pos.x = Number(document.getElementById('fcPosX').value) || 0;
        cam.pos.y = Number(document.getElementById('fcPosY').value) || 0;
        cam.pos.z = Number(document.getElementById('fcPosZ').value) || 0;
        cam.look.x = Number(document.getElementById('fcLookX').value) || 0;
        cam.look.y = Number(document.getElementById('fcLookY').value) || 0;
        cam.look.z = Number(document.getElementById('fcLookZ').value) || 0;
        drawChuteEditor();
        refresh3DFromEditor2D();
    });
});
const fcHeight = document.getElementById('finishCamHeight');
if (fcHeight && !fcHeight.dataset.bound) {
    fcHeight.dataset.bound = '1';
    fcHeight.addEventListener('input', () => {
        const chute = editorChutes[activeChuteIndex];
        if (!selectedCam && chute && selectedPointIndex >= 0) {
            const p = chute.points[selectedPointIndex];
            if (p) {
                p.y = Number(fcHeight.value) || 0;
                const heightValue = document.getElementById('finishCamHeightValue');
                if (heightValue) heightValue.textContent = Math.round(p.y);
                drawChuteEditor();
                refresh3DFromEditor2D();
            }
            return;
        }
        const cam = getSelectedCam();
        const part = selectedCamPart === 'look' ? 'look' : 'pos';
        cam[part].y = Number(fcHeight.value) || 0;
        syncFinishCam();
        drawChuteEditor();
        refresh3DFromEditor2D();
    });
}

function activePoint() {
    const chute = editorChutes[activeChuteIndex];
    if (!chute || selectedPointIndex < 0) return null;
    return chute.points[selectedPointIndex] || null;
}

function deleteChutePointAt(chuteIndex, pointIndex) {
    const chute = editorChutes[chuteIndex];
    if (!chute) return false;
    let idx = pointIndex;
    if (idx == null || idx < 0) {
        if (chuteIndex === activeChuteIndex && selectedPointIndex >= 0) idx = selectedPointIndex;
        else if (chute.points.length > 0) idx = chute.points.length - 1;
    }
    if (idx == null || idx < 0 || idx >= chute.points.length) return false;
    if (chute.points.length <= 2) { alert('A chute needs at least two points'); return false; }
    pushUndoState();
    chute.points.splice(idx, 1);
    activeChuteIndex = chuteIndex;
    selectedPointIndex = -1;
    edit3dSelection = null;
    edit3dMultiSelection = [];
    applyEditorChutes();
    return true;
}

function deleteSelectedEditorItem() {
    const sels = getEdit3DSelectionList();
    const pointsByChute = new Map();
    const camPathIdx = new Set();
    const enemyIdx = new Set();
    for (const sel of sels) {
        if (sel.type === 'point') {
            if (!pointsByChute.has(sel.chuteIndex)) pointsByChute.set(sel.chuteIndex, new Set());
            pointsByChute.get(sel.chuteIndex).add(sel.pointIndex);
        } else if (sel.type === 'camPath' || sel.type === 'camPathLook') {
            camPathIdx.add(sel.index);
        } else if (sel.type === 'enemy') {
            enemyIdx.add(sel.index);
        }
    }
    if (pointsByChute.size === 0 && camPathIdx.size === 0 && enemyIdx.size === 0) {
        const chute = editorChutes[activeChuteIndex];
        if (chute && selectedPointIndex >= 0) {
            pointsByChute.set(activeChuteIndex, new Set([selectedPointIndex]));
        } else if (selectedCameraPathIndex >= 0 && selectedCameraPathIndex < getCameraPathPoints().length) {
            camPathIdx.add(selectedCameraPathIndex);
        } else {
            alert('Select a point or camera path point first');
            return;
        }
    }

    for (const [ci, idxSet] of [...pointsByChute]) {
        const chute = editorChutes[ci];
        if (!chute) { pointsByChute.delete(ci); continue; }
        const valid = [...idxSet].filter(i => i >= 0 && i < chute.points.length);
        if (valid.length === 0) { pointsByChute.delete(ci); continue; }
        if (chute.points.length - valid.length < 2) {
            alert('A chute needs at least two points');
            return;
        }
    }

    pushUndoState();
    let changedPoints = false, changedCamPath = false, changedEnemies = false;
    for (const [ci, idxSet] of pointsByChute) {
        const chute = editorChutes[ci];
        if (!chute) continue;
        const valid = [...idxSet].filter(i => i >= 0 && i < chute.points.length).sort((a, b) => b - a);
        if (!valid.length) continue;
        valid.forEach(i => chute.points.splice(i, 1));
        activeChuteIndex = ci;
        changedPoints = true;
    }
    if (camPathIdx.size) {
        const path = getCameraPathPoints();
        [...camPathIdx].filter(i => i >= 0 && i < path.length).sort((a, b) => b - a).forEach(i => path.splice(i, 1));
        selectedCameraPathIndex = -1;
        changedCamPath = true;
    }
    if (enemyIdx.size) {
        [...enemyIdx].filter(i => i >= 0 && i < editorEnemies.length).sort((a, b) => b - a).forEach(i => editorEnemies.splice(i, 1));
        changedEnemies = true;
    }

    selectedPointIndex = -1;
    edit3dSelection = null;
    edit3dMultiSelection = [];
    if (changedCamPath) {
        selectedCam = null;
        selectedCamPart = null;
        finishCamSelected = false;
        preStartCamSelected = false;
    }
    if (changedPoints) applyEditorChutes();
    if (changedCamPath) syncCameraPathEdits();
    if (changedEnemies) {
        renderEdit3DEnemyList();
        refreshEdit3DEnemies();
    }
    updateEdit3DGizmo();
}

function syncChuteControls() {
    const select = document.getElementById('chuteSelect');
    if (select) {
        select.innerHTML = '';
        editorChutes.forEach((c, i) => {
            const opt = document.createElement('option');
            opt.value = String(i);
            opt.textContent = 'Chute ' + (i + 1);
            select.appendChild(opt);
        });
        select.value = String(activeChuteIndex);
    }
    const chute = editorChutes[activeChuteIndex];
    if (chute) {
        const color = document.getElementById('chuteColor');
        const width = document.getElementById('chuteWidth');
        const slope = document.getElementById('chuteSlope');
        const startY = document.getElementById('chuteStartY');
        if (color) color.value = chute.color || '#6b46c1';
        if (width) width.value = chute.defaultWidth;
        if (slope) slope.value = chute.defaultSlope;
        if (startY) startY.value = chute.startY;
    }
    refreshPointEditor();
}

function refreshPointEditor() {
    const pw = document.getElementById('pointWidth');
    const ps = document.getElementById('pointSlope');
    const pr = document.getElementById('pointRoll');
    const p = activePoint();
    if (pw) pw.value = p && p.width != null ? p.width : '';
    if (ps) ps.value = p && p.slope != null ? p.slope : '';
    if (pr) pr.value = p && p.roll != null ? p.roll : '';
    updateChutePieceToolsUI();
}

function setupEditorCanvas() {
    const canvas = document.getElementById('chuteCanvas');
    if (!canvas || canvas.dataset.bound) return;
    canvas.dataset.bound = '1';
    canvas.addEventListener('mousedown', onEditorMouseDown);
    canvas.addEventListener('mousemove', onEditorMouseMove);
    window.addEventListener('mouseup', () => {
        if (!dragState) return;
        const type = dragState.type;
        dragState = null;
        if (type === 'point' || type === 'handle' || type === 'finishCam' || type === 'finishLook' || type === 'preStartCam' || type === 'preStartLook') {
            if (type === 'point' || type === 'handle') applyEditorChutes();
            else { syncFinishCam(); updateFinishCamSelectionUI(); drawChuteEditor(); refresh3DFromEditor2D(); }
        } else if (type === 'camPathPoint') {
            syncCameraPathEdits();
        }
    });
    canvas.addEventListener('contextmenu', onEditorContextMenu);
    canvas.addEventListener('wheel', onEditorWheel, { passive: false });
    canvas.addEventListener('auxclick', (event) => { if (event.button === 1) event.preventDefault(); });
}

function fitEditorView() {
    const canvas = document.getElementById('chuteCanvas');
    if (!canvas) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    editorChutes.forEach(c => c.points.forEach(p => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }));
    const fc = getFinishCam();
    [fc.pos, fc.look].forEach(p => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    });
    const pc = getPreStartCam();
    [pc.pos, pc.look].forEach(p => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    });
    getCameraPathPoints().forEach(p => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    });
    if (!isFinite(minX)) { minX = -MIN_EDITOR_SPAN / 2; maxX = MIN_EDITOR_SPAN / 2; minZ = -MIN_EDITOR_SPAN; maxZ = 0; }
    const pad = 24;
    const centerX = (minX + maxX) / 2;
    const centerZ = (minZ + maxZ) / 2;
    const spanX = Math.max(MIN_EDITOR_SPAN, maxX - minX);
    const spanZ = Math.max(MIN_EDITOR_SPAN, maxZ - minZ);
    const scale = Math.min((canvas.width - pad * 2) / spanX, (canvas.height - pad * 2) / spanZ);
    editorPanX = 0;
    editorPanY = 0;
    editorView = { scale, minX: centerX - spanX / 2, minZ: centerZ - spanZ / 2, pad };
}

function locateEditorChute() {
    const canvas = document.getElementById('chuteCanvas');
    if (!canvas) return;
    const chute = editorChutes[activeChuteIndex];
    if (!chute || !chute.points || chute.points.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    chute.points.forEach(p => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    });
    if (!isFinite(minX)) return;
    const pad = 24;
    const centerX = (minX + maxX) / 2;
    const centerZ = (minZ + maxZ) / 2;
    const spanX = Math.max(MIN_EDITOR_SPAN, maxX - minX);
    const spanZ = Math.max(MIN_EDITOR_SPAN, maxZ - minZ);
    const scale = Math.min((canvas.width - pad * 2) / spanX, (canvas.height - pad * 2) / spanZ);
    editorPanX = 0;
    editorPanY = 0;
    editorView = { scale, minX: centerX - spanX / 2, minZ: centerZ - spanZ / 2, pad };
}

function worldToCanvas(x, z) {
    const canvas = document.getElementById('chuteCanvas');
    const v = editorView;
    return {
        x: v.pad + (x - v.minX) * v.scale + editorPanX,
        y: v.pad + (z - v.minZ) * v.scale + editorPanY
    };
}

function canvasToWorld(cx, cy) {
    const canvas = document.getElementById('chuteCanvas');
    const v = editorView;
    return {
        x: v.minX + (cx - v.pad - editorPanX) / v.scale,
        z: v.minZ + (cy - v.pad - editorPanY) / v.scale
    };
}

function onEditorWheel(event) {
    event.preventDefault();
    const canvas = document.getElementById('chuteCanvas');
    if (!canvas) return;
    const { cx, cy } = canvasPoint(event);
    const world = canvasToWorld(cx, cy);
    const factor = Math.exp(-event.deltaY * 0.0015);
    const newScale = Math.min(20, Math.max(0.02, editorView.scale * factor));
    editorPanX = cx - editorView.pad - (world.x - editorView.minX) * newScale;
    editorPanY = cy - editorView.pad - (world.z - editorView.minZ) * newScale;
    editorView = { ...editorView, scale: newScale };
    drawChuteEditor();
}

function drawEditorGrid(ctx, canvas) {
    const topLeft = canvasToWorld(0, 0);
    const bottomRight = canvasToWorld(canvas.width, canvas.height);
    const minX = Math.min(topLeft.x, bottomRight.x);
    const maxX = Math.max(topLeft.x, bottomRight.x);
    const minZ = Math.min(topLeft.z, bottomRight.z);
    const maxZ = Math.max(topLeft.z, bottomRight.z);
    const minorStep = 10;
    const majorStep = 100;
    const showMinor = minorStep * editorView.scale >= 3;

    ctx.lineWidth = 1;
    const startX = Math.floor(minX / minorStep) * minorStep;
    const endX = Math.ceil(maxX / minorStep) * minorStep;
    for (let x = startX; x <= endX; x += minorStep) {
        const isMajor = x % majorStep === 0;
        if (!isMajor && !showMinor) continue;
        const p1 = worldToCanvas(x, minZ);
        const p2 = worldToCanvas(x, maxZ);
        ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }
    const startZ = Math.floor(minZ / minorStep) * minorStep;
    const endZ = Math.ceil(maxZ / minorStep) * minorStep;
    for (let z = startZ; z <= endZ; z += minorStep) {
        const isMajor = z % majorStep === 0;
        if (!isMajor && !showMinor) continue;
        const p1 = worldToCanvas(minX, z);
        const p2 = worldToCanvas(maxX, z);
        ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }
}

function drawChuteEditor() {
    const canvas = document.getElementById('chuteCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawEditorGrid(ctx, canvas);
    const info = document.getElementById('editorScaleInfo');
    if (info) info.textContent = `1 px = ${(1 / editorView.scale).toFixed(2)} units · view width ${(canvas.width / editorView.scale).toFixed(0)} units`;

    editorChutes.forEach((chute, ci) => {
        const samples = sampleChute(normalizeChute(chute, ci, LEVEL_CONFIG[LEVEL] || LEVEL_CONFIG[1]));
        if (samples.length < 2) return;
        ctx.beginPath();
        samples.forEach((s, i) => {
            const p = worldToCanvas(s.x, s.z);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
        });
        ctx.strokeStyle = chute.color || '#6b46c1';
        ctx.lineWidth = ci === activeChuteIndex ? 3 : 2;
        ctx.globalAlpha = ci === activeChuteIndex ? 1 : 0.45;
        ctx.stroke();
        ctx.globalAlpha = 1;
    });

    editorChutes.forEach((chute, ci) => {
        const isActive = ci === activeChuteIndex;
        chute.points.forEach((p, i) => {
            const pt = worldToCanvas(p.x, p.z);
            const isSelected = isActive && i === selectedPointIndex;
            ctx.globalAlpha = isActive ? 1 : 0.5;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, isSelected ? 6 : (isActive ? 4 : 3), 0, Math.PI * 2);
            ctx.fillStyle = isSelected ? '#fff' : chute.color;
            ctx.fill();
            if (isSelected) {
                ctx.strokeStyle = '#fff';
                ctx.stroke();
            }
        });
    });
    ctx.globalAlpha = 1;

    drawFinishCameraIcon(ctx);
    drawPreStartCameraIcon(ctx);

    const pathPts = getCameraPathPoints();
    if (pathPts.length > 1) {
        const curve = makeCameraPathCurve(pathPts.map(p => new THREE.Vector3(p.x, 0, p.z)));
        curve.arcLengthDivisions = 200;
        const samples = curve.getSpacedPoints(Math.max(40, pathPts.length * 20));
        ctx.beginPath();
        samples.forEach((p, i) => {
            const pt = worldToCanvas(p.x, p.z);
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
        });
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    pathPts.forEach((p, i) => {
        const pt = worldToCanvas(p.x, p.z);
        const isSelected = isCameraPathMode() && i === selectedCameraPathIndex;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isSelected ? 6 : 4, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? '#fff' : '#00e5ff';
        ctx.fill();
        ctx.strokeStyle = '#005f73';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#00e5ff';
        ctx.font = '9px monospace';
        ctx.fillText(String(i + 1), pt.x + 6, pt.y - 6);
    });

    const chute = editorChutes[activeChuteIndex];
    if (!chute) return;
    const sel = chute.points[selectedPointIndex];
    if (sel) {
        const p0 = worldToCanvas(sel.x, sel.z);
        const eff = effectiveHandles(chute.points, selectedPointIndex);
        const handles = [
            { key: 'handleIn', value: eff.handleIn, explicit: !!sel.handleIn, color: '#ff9f43' },
            { key: 'handleOut', value: eff.handleOut, explicit: !!sel.handleOut, color: '#54a0ff' }
        ];
        handles.forEach(h => {
            if (!h.value) return;
            const wp = worldToCanvas(sel.x + h.value.x, sel.z + h.value.z);
            ctx.globalAlpha = h.explicit ? 1 : 0.55;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(wp.x, wp.y);
            ctx.strokeStyle = h.color;
            ctx.lineWidth = h.explicit ? 1.5 : 1;
            ctx.setLineDash(h.explicit ? [] : [4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(wp.x, wp.y, h.explicit ? 5 : 4, 0, Math.PI * 2);
            ctx.fillStyle = h.color;
            ctx.fill();
            if (!h.explicit) {
                ctx.strokeStyle = '#111';
                ctx.lineWidth = 1;
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
        });
    }
    updateFinishCamSelectionUI();
}

function drawPreStartCameraIcon(ctx) {
    const fc = getPreStartCam();
    const pc = worldToCanvas(fc.pos.x, fc.pos.z);
    const pl = worldToCanvas(fc.look.x, fc.look.z);
    const dx = pl.x - pc.x;
    const dy = pl.y - pc.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const coneLen = Math.min(90, Math.max(36, dist));
    const halfAngle = 0.42;
    const accent = preStartCamSelected ? '#ffd166' : '#51cf66';
    const accentRgb = preStartCamSelected ? '255, 209, 102' : '81, 207, 102';
    const posActive = preStartCamSelected && selectedCamPart === 'pos';
    const lookActive = preStartCamSelected && selectedCamPart === 'look';

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pc.x, pc.y);
    ctx.lineTo(pc.x + Math.cos(Math.atan2(uy, ux) - halfAngle) * coneLen, pc.y + Math.sin(Math.atan2(uy, ux) - halfAngle) * coneLen);
    ctx.lineTo(pc.x + Math.cos(Math.atan2(uy, ux) + halfAngle) * coneLen, pc.y + Math.sin(Math.atan2(uy, ux) + halfAngle) * coneLen);
    ctx.closePath();
    ctx.fillStyle = `rgba(${accentRgb}, 0.16)`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${accentRgb}, 0.45)`;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(pc.x, pc.y);
    ctx.lineTo(pl.x, pl.y);
    ctx.strokeStyle = `rgba(${accentRgb}, 0.6)`;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pl.x, pl.y, 5, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pl.x - 7, pl.y); ctx.lineTo(pl.x + 7, pl.y);
    ctx.moveTo(pl.x, pl.y - 7); ctx.lineTo(pl.x, pl.y + 7);
    ctx.stroke();
    if (lookActive) {
        ctx.beginPath();
        ctx.arc(pl.x, pl.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    const angle = Math.atan2(uy, ux);
    ctx.translate(pc.x, pc.y);
    ctx.rotate(angle);
    ctx.fillStyle = accent;
    ctx.strokeStyle = '#003b4d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-10, -7, 20, 14, 3);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(10, -5);
    ctx.lineTo(16, -9);
    ctx.lineTo(16, 9);
    ctx.lineTo(10, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#003b4d';
    ctx.fill();
    if (posActive) {
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }
    ctx.restore();
}

function drawFinishCameraIcon(ctx) {
    const fc = getFinishCam();
    const pc = worldToCanvas(fc.pos.x, fc.pos.z);
    const pl = worldToCanvas(fc.look.x, fc.look.z);
    const dx = pl.x - pc.x;
    const dy = pl.y - pc.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const coneLen = Math.min(90, Math.max(36, dist));
    const halfAngle = 0.42;

    const accent = finishCamSelected ? '#ffd166' : '#00d4ff';
    const accentRgb = finishCamSelected ? '255, 209, 102' : '0, 212, 255';
    const posActive = finishCamSelected && selectedCamPart === 'pos';
    const lookActive = finishCamSelected && selectedCamPart === 'look';
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pc.x, pc.y);
    ctx.lineTo(pc.x + Math.cos(Math.atan2(uy, ux) - halfAngle) * coneLen, pc.y + Math.sin(Math.atan2(uy, ux) - halfAngle) * coneLen);
    ctx.lineTo(pc.x + Math.cos(Math.atan2(uy, ux) + halfAngle) * coneLen, pc.y + Math.sin(Math.atan2(uy, ux) + halfAngle) * coneLen);
    ctx.closePath();
    ctx.fillStyle = `rgba(${accentRgb}, 0.16)`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${accentRgb}, 0.45)`;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(pc.x, pc.y);
    ctx.lineTo(pl.x, pl.y);
    ctx.strokeStyle = `rgba(${accentRgb}, 0.6)`;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pl.x, pl.y, 5, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pl.x - 7, pl.y); ctx.lineTo(pl.x + 7, pl.y);
    ctx.moveTo(pl.x, pl.y - 7); ctx.lineTo(pl.x, pl.y + 7);
    ctx.stroke();
    if (lookActive) {
        ctx.beginPath();
        ctx.arc(pl.x, pl.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    const angle = Math.atan2(uy, ux);
    ctx.translate(pc.x, pc.y);
    ctx.rotate(angle);
    ctx.fillStyle = accent;
    ctx.strokeStyle = '#003b4d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-10, -7, 20, 14, 3);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(10, -5);
    ctx.lineTo(16, -9);
    ctx.lineTo(16, 9);
    ctx.lineTo(10, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#003b4d';
    ctx.fill();
    if (posActive) {
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }
    ctx.restore();

}

function canvasPoint(event) {
    const canvas = document.getElementById('chuteCanvas');
    const rect = canvas.getBoundingClientRect();
    return {
        cx: (event.clientX - rect.left) * (canvas.width / rect.width),
        cy: (event.clientY - rect.top) * (canvas.height / rect.height)
    };
}

function closestPointIndex(chute, cx, cy) {
    let best = -1;
    let bestDist = 10;
    chute.points.forEach((p, i) => {
        const pt = worldToCanvas(p.x, p.z);
        const d = Math.hypot(pt.x - cx, pt.y - cy);
        if (d < bestDist) { bestDist = d; best = i; }
    });
    return best;
}

function onEditorMouseDown(event) {
    const { cx, cy } = canvasPoint(event);
    if (event.button === 1) {
        event.preventDefault();
        dragState = { type: 'pan', lastCx: cx, lastCy: cy };
        return;
    }
    if (event.button !== 0) return;
    if (isCameraPathMode()) {
        const pathPts = getCameraPathPoints();
        const idx = closestCameraPathIndex(cx, cy);
        if (idx >= 0) {
            selectedCameraPathIndex = idx;
            const p = pathPts[idx];
            const world = canvasToWorld(cx, cy);
            dragState = { type: 'camPathPoint', index: idx, offsetX: p.x - world.x, offsetZ: p.z - world.z };
        } else {
            const world = canvasToWorld(cx, cy);
            const last = pathPts[pathPts.length - 1];
            pathPts.push({ x: world.x, y: last ? last.y : 150, z: world.z, framing: 'auto', hold: 0 });
            selectedCameraPathIndex = pathPts.length - 1;
            dragState = { type: 'camPathPoint', index: selectedCameraPathIndex, offsetX: 0, offsetZ: 0 };
        }
        if (edit3d) edit3dSelection = { type: 'camPath', index: selectedCameraPathIndex };
        refreshCameraPathUI();
        rebuildCameraPath();
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    const fc = getFinishCam();
    const camPt = worldToCanvas(fc.pos.x, fc.pos.z);
    const lookPt = worldToCanvas(fc.look.x, fc.look.z);
    const pc2 = getPreStartCam();
    const camPt2 = worldToCanvas(pc2.pos.x, pc2.pos.z);
    const lookPt2 = worldToCanvas(pc2.look.x, pc2.look.z);
    if (Math.hypot(camPt2.x - cx, camPt2.y - cy) < 12) {
        preStartCamSelected = true;
        finishCamSelected = false;
        selectedCam = 'preStart';
        selectedCamPart = 'pos';
        const camSelA = document.getElementById('cameraSelect');
        if (camSelA) camSelA.value = 'preStart';
        if (edit3d) edit3dSelection = { type: 'camPos', cam: 'preStart', part: 'pos' };
        updateFinishCamSelectionUI();
        dragState = { type: 'preStartCam' };
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    if (Math.hypot(lookPt2.x - cx, lookPt2.y - cy) < 12) {
        preStartCamSelected = true;
        finishCamSelected = false;
        selectedCam = 'preStart';
        selectedCamPart = 'look';
        const camSelB = document.getElementById('cameraSelect');
        if (camSelB) camSelB.value = 'preStart';
        if (edit3d) edit3dSelection = { type: 'camLook', cam: 'preStart', part: 'look' };
        updateFinishCamSelectionUI();
        dragState = { type: 'preStartLook' };
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    if (Math.hypot(camPt.x - cx, camPt.y - cy) < 12) {
        finishCamSelected = true;
        preStartCamSelected = false;
        selectedCam = 'finish';
        selectedCamPart = 'pos';
        const camSelC = document.getElementById('cameraSelect');
        if (camSelC) camSelC.value = 'finish';
        if (edit3d) edit3dSelection = { type: 'camPos', cam: 'finish', part: 'pos' };
        updateFinishCamSelectionUI();
        dragState = { type: 'finishCam' };
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    if (Math.hypot(lookPt.x - cx, lookPt.y - cy) < 12) {
        finishCamSelected = true;
        preStartCamSelected = false;
        selectedCam = 'finish';
        selectedCamPart = 'look';
        const camSelD = document.getElementById('cameraSelect');
        if (camSelD) camSelD.value = 'finish';
        if (edit3d) edit3dSelection = { type: 'camLook', cam: 'finish', part: 'look' };
        updateFinishCamSelectionUI();
        dragState = { type: 'finishLook' };
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    finishCamSelected = false;
    preStartCamSelected = false;
    selectedCam = null;
    selectedCamPart = null;
    updateFinishCamSelectionUI();
    const chute = editorChutes[activeChuteIndex];
    if (!chute) return;
    const sel = chute.points[selectedPointIndex];
    if (sel) {
        const eff = effectiveHandles(chute.points, selectedPointIndex);
        for (const key of ['handleIn', 'handleOut']) {
            const h = eff[key];
            if (!h) continue;
            const hp = worldToCanvas(sel.x + h.x, sel.z + h.z);
            if (Math.hypot(hp.x - cx, hp.y - cy) < 9) {
                const world = canvasToWorld(cx, cy);
                dragState = {
                    type: 'handle',
                    key,
                    offsetX: (sel.x + h.x) - world.x,
                    offsetZ: (sel.z + h.z) - world.z
                };
                return;
            }
        }
    }
    const idx = closestPointIndex(chute, cx, cy);
    if (idx >= 0) {
        selectedPointIndex = idx;
        const p = chute.points[idx];
        const world = canvasToWorld(cx, cy);
        dragState = { type: 'point', offsetX: p.x - world.x, offsetZ: p.z - world.z };
        if (edit3d) edit3dSelection = { type: 'point', chuteIndex: activeChuteIndex, pointIndex: selectedPointIndex };
        refreshPointEditor();
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    const world = canvasToWorld(cx, cy);
    chute.points.push({ x: world.x, y: null, z: world.z, handleIn: null, handleOut: null, width: null, slope: null, roll: null });
    selectedPointIndex = chute.points.length - 1;
    dragState = { type: 'point', offsetX: 0, offsetZ: 0 };
    if (edit3d) edit3dSelection = { type: 'point', chuteIndex: activeChuteIndex, pointIndex: selectedPointIndex };
    refreshPointEditor();
    drawChuteEditor();
    refresh3DFromEditor2D();
}

function onEditorMouseMove(event) {
    if (!dragState) return;
    const { cx, cy } = canvasPoint(event);
    if (dragState.type === 'pan') {
        editorPanX += cx - dragState.lastCx;
        editorPanY += cy - dragState.lastCy;
        dragState.lastCx = cx;
        dragState.lastCy = cy;
        drawChuteEditor();
        return;
    }
    if (dragState.type === 'finishCam' || dragState.type === 'finishLook') {
        const fc = getFinishCam();
        const world = canvasToWorld(cx, cy);
        if (dragState.type === 'finishCam') {
            fc.pos.x = world.x;
            fc.pos.z = world.z;
        } else {
            fc.look.x = world.x;
            fc.look.z = world.z;
        }
        syncFinishCam();
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    if (dragState.type === 'preStartCam' || dragState.type === 'preStartLook') {
        const pc = getPreStartCam();
        const world = canvasToWorld(cx, cy);
        if (dragState.type === 'preStartCam') {
            pc.pos.x = world.x;
            pc.pos.z = world.z;
        } else {
            pc.look.x = world.x;
            pc.look.z = world.z;
        }
        syncFinishCam();
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    if (dragState.type === 'camPathPoint') {
        const p = getCameraPathPoints()[dragState.index];
        if (!p) return;
        const world = canvasToWorld(cx, cy);
        p.x = world.x + (dragState.offsetX || 0);
        p.z = world.z + (dragState.offsetZ || 0);
        rebuildCameraPath();
        refreshCameraPathUI();
        drawChuteEditor();
        refresh3DFromEditor2D();
        return;
    }
    const chute = editorChutes[activeChuteIndex];
    const p = chute && chute.points[selectedPointIndex];
    if (!p) return;
    const world = canvasToWorld(cx, cy);
    if (dragState.type === 'point') {
        p.x = world.x + (dragState.offsetX || 0);
        p.z = world.z + (dragState.offsetZ || 0);
    } else if (dragState.type === 'handle') {
        const hx = world.x + (dragState.offsetX || 0);
        const hz = world.z + (dragState.offsetZ || 0);
        p[dragState.key] = { x: hx - p.x, z: hz - p.z };
    }
    drawChuteEditor();
    refresh3DFromEditor2D();
}

function onEditorContextMenu(event) {
    event.preventDefault();
    const chute = editorChutes[activeChuteIndex];
    if (!chute) return;
    const { cx, cy } = canvasPoint(event);
    if (isCameraPathMode()) {
        const pathPts = getCameraPathPoints();
        const idx = closestCameraPathIndex(cx, cy);
        if (idx >= 0) {
            pathPts.splice(idx, 1);
            if (selectedCameraPathIndex === idx) selectedCameraPathIndex = -1;
            else if (selectedCameraPathIndex > idx) selectedCameraPathIndex--;
            if (edit3dSelection && (edit3dSelection.type === 'camPath' || edit3dSelection.type === 'camPathLook')) edit3dSelection = null;
            syncCameraPathEdits();
        }
        return;
    }
    const idx = closestPointIndex(chute, cx, cy);
    if (idx < 0) return;
    if (chute.points.length <= 2) { alert('A chute needs at least two points'); return; }
    chute.points.splice(idx, 1);
    if (selectedPointIndex === idx) selectedPointIndex = -1;
    else if (selectedPointIndex > idx) selectedPointIndex--;
    edit3dSelection = null;
    applyEditorChutes();
}

async function persistLevelConfig() {
    levelConfig.chutes = cloneChutes(editorChutes);
    levelConfig.enemies = normalizeEnemyConfig(editorEnemies);
    const normalizedCameraPath = normalizeCameraPath(levelConfig.cameraPath || []);
    levelConfig.cameraPath = normalizedCameraPath;
    const config = {
        ...levelConfig,
        physics: { ...params },
        chutes: cloneChutes(editorChutes),
        enemies: levelConfig.enemies,
        cameraPath: normalizedCameraPath
    };
    const res = await fetch('/api/level/' + LEVEL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config })
    });
    if (!res.ok) {
        let message = 'save failed';
        try {
            const data = await res.json();
            if (data && data.error) message = data.error;
        } catch (e) {}
        throw new Error(message);
    }
    applyLevelConfig(config);
    applyPhysics();
    if (!raceStarted || edit3d) {
        buildChutes();
        createEnemies();
        if (edit3d) {
            buildEdit3DOverlay();
            updateEdit3DGizmo();
        } else {
            marbles.forEach(m => { scene.remove(m.mesh); world.removeBody(m.body); });
            marbles = [];
            createMarbles();
        }
    }
    if (editorEnabled) {
        syncChuteControls();
        syncFinishCam();
        refreshCameraPathUI();
        updateFinishCamSelectionUI();
        renderEdit3DEnemyList();
        drawChuteEditor();
    }
}

async function saveSettings() {
    try {
        await persistLevelConfig();
        alert('Settings saved');
    } catch (e) {
        alert(e.message || 'Failed to save');
    }
}

async function saveAndTest() {
    try {
        if (edit3d) {
            const ok = await exit3DEdit();
            if (!ok) return;
        } else {
            await persistLevelConfig();
            resetToPregame();
        }
        window.startRace();
    } catch (e) {
        alert(e.message || 'Failed to save');
    }
}

function bindSliders() {
    const map = {
        gravity: 'gravity',
        friction: 'friction',
        restitution: 'restitution',
        linearDamping: 'linearDamping',
        angularDamping: 'angularDamping',
        camSpeed: 'camSpeed',
        timeScale: 'timeScale'
    };
    for (const key in map) {
        const el = document.getElementById(map[key]);
        if (!el) continue;
        el.addEventListener('input', () => {
            params[key] = parseFloat(el.value);
            if (key === 'gravity') world.gravity.set(0, -params.gravity, 0);
            marbles.forEach(m => {
                m.body.linearDamping = params.linearDamping;
                m.body.angularDamping = params.angularDamping;
            });
            if (world.contactMaterials) {
                world.contactMaterials.forEach(cm => {
                    cm.friction = params.friction;
                    cm.restitution = params.restitution;
                });
            }
        });
        params[key] = parseFloat(el.value);
    }
    world.gravity.set(0, -params.gravity, 0);
}


let edit3d = false;
let edit3dRoot = null;
let edit3dGizmo = null;
let edit3dPickables = [];
let edit3dLabelSprites = [];
let edit3dSelection = null;
let edit3dMultiSelection = [];
let edit3dDrag = null;
let edit3dEnemyDrag = null;
let edit3dBoxSelect = null;
let edit3dPan = null;
let edit3dOrbit = null;
let edit3dTarget = new THREE.Vector3(0, 100, -400);
let edit3dYaw = 0.7;
let edit3dPitch = 0.5;
let edit3dDistance = 700;

function edit3dPointPos(chute, index) {
    const p = chute.points[index];
    return new THREE.Vector3(p.x, pointEffectiveY(chute, index), p.z);
}

function getChuteHandleWorldPositions(chute, pointIndex) {
    if (!chute) return { in: null, out: null };
    let raw = chute.points;
    if (!raw || raw.length === 0) raw = makeDefaultChute(chute).points;
    const resolved = resolveChuteControlPoints(chute, raw);
    if (resolved.length === 0) return { in: null, out: null };
    let ri = resolved.findIndex(p => p.srcIndex === pointIndex);
    if (ri < 0) ri = pointIndex;
    if (ri < 0 || ri >= resolved.length) return { in: null, out: null };
    const segs = buildChuteSegments3D(resolved);
    const out = ri < segs.length ? segs[ri].c1 : null;
    const inn = ri > 0 ? segs[ri - 1].c2 : null;
    return {
        in: inn ? new THREE.Vector3(inn.x, inn.y, inn.z) : null,
        out: out ? new THREE.Vector3(out.x, out.y, out.z) : null
    };
}

function edit3dSelectionCoords(sel) {
    if (!sel) return null;
    if (sel.type === 'enemy') return null;
    if (sel.type === 'handle') {
        const chute = editorChutes[sel.chuteIndex];
        if (!chute) return null;
        const hpos = getChuteHandleWorldPositions(chute, sel.pointIndex);
        const v = sel.key === 'handleIn' ? hpos.in : hpos.out;
        return v ? { x: v.x, y: v.y, z: v.z } : null;
    }
    if (sel.type === 'point') {
        const chute = editorChutes[sel.chuteIndex];
        if (!chute) return null;
        const p = chute.points[sel.pointIndex];
        if (!p) return null;
        return { x: p.x, y: pointEffectiveY(chute, sel.pointIndex), z: p.z };
    }
    if (sel.type === 'camPath') {
        const p = getCameraPathPoints()[sel.index];
        if (!p) return null;
        return { x: p.x, y: p.y, z: p.z };
    }
    if (sel.type === 'camPathLook') {
        const p = getCameraPathPoints()[sel.index];
        if (!p || !p.look) return null;
        return { x: Number(p.look.x) || 0, y: Number(p.look.y) || 0, z: Number(p.look.z) || 0 };
    }
    const cam = sel.cam === 'preStart' ? getPreStartCam() : getFinishCam();
    const v = cam[sel.part];
    return { x: v.x, y: v.y, z: v.z };
}

function edit3dSelectionPos(sel) {
    const c = edit3dSelectionCoords(sel);
    return c ? new THREE.Vector3(c.x, c.y, c.z) : null;
}

function getEdit3DSelectionList() {
    if (edit3dMultiSelection.length > 0) return edit3dMultiSelection;
    return edit3dSelection ? [edit3dSelection] : [];
}

function setEdit3DSelectionList(list) {
    edit3dMultiSelection = list || [];
    edit3dSelection = edit3dMultiSelection.length ? edit3dMultiSelection[0] : null;
    updateEdit3DGizmo();
}

function edit3dSelectionCoordsList() {
    const out = [];
    for (const sel of getEdit3DSelectionList()) {
        const base = edit3dSelectionCoords(sel);
        if (base) out.push({ sel, base });
    }
    return out;
}

function updateEdit3DBoxRect(bs) {
    const el = document.getElementById('edit3dBoxSelect');
    if (!el || !bs) return;
    const left = Math.min(bs.x0, bs.x1);
    const top = Math.min(bs.y0, bs.y1);
    const width = Math.abs(bs.x1 - bs.x0);
    const height = Math.abs(bs.y1 - bs.y0);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.width = width + 'px';
    el.style.height = height + 'px';
    el.style.display = bs.moved ? 'block' : 'none';
}

function hideEdit3DBoxRect() {
    const el = document.getElementById('edit3dBoxSelect');
    if (el) el.style.display = 'none';
}

function selectMarkersInBox(x0, y0, x1, y1) {
    const rect = renderer.domElement.getBoundingClientRect();
    const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
    const selected = [];
    const v = new THREE.Vector3();
    const seen = new Set();
    for (const obj of edit3dPickables) {
        if (obj.userData && obj.userData.type === 'handle') continue;
        obj.getWorldPosition(v);
        v.project(camera);
        if (v.z < -1 || v.z > 1) continue;
        const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
        const sy = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
        if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) {
            const data = objectSelectionData(obj);
            const key = JSON.stringify(data);
            if (!seen.has(key)) {
                seen.add(key);
                selected.push(data);
            }
        }
    }
    return selected;
}

function objectSelectionData(obj) {
    return { ...obj.userData };
}

function disposeEdit3DObject(obj) {
    obj.traverse(n => {
        if (n.geometry) n.geometry.dispose();
        if (n.material) {
            if (Array.isArray(n.material)) n.material.forEach(m => m.dispose());
            else n.material.dispose();
        }
    });
}

function clearEdit3DOverlay() {
    if (edit3dRoot) {
        disposeEdit3DObject(edit3dRoot);
        scene.remove(edit3dRoot);
    }
    edit3dRoot = new THREE.Group();
    scene.add(edit3dRoot);
    edit3dPickables = [];
    edit3dLabelSprites = [];
}

function addEdit3DMarker(pos, color, data, radius, pickable = true) {
    const marker = new THREE.Mesh(
        new THREE.SphereGeometry(radius || 5, 12, 12),
        new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 })
    );
    marker.position.copy(pos);
    marker.userData = data;
    marker.renderOrder = 1000;
    edit3dRoot.add(marker);
    if (pickable) edit3dPickables.push(marker);
    return marker;
}

function makeFlagEmojiTexture(kind) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    // Flag pole
    ctx.fillStyle = '#e9ecef';
    ctx.fillRect(26, 14, 9, 100);
    ctx.fillStyle = '#adb5bd';
    ctx.fillRect(26, 14, 3, 100);
    if (kind === 'finish') {
        const x0 = 35, y0 = 18, w = 78, h = 54, cols = 4, rows = 3;
        const cw = w / cols, ch = h / rows;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                ctx.fillStyle = ((r + c) % 2 === 0) ? '#111111' : '#ffffff';
                const wave = Math.sin((c / cols) * Math.PI * 1.4) * 4;
                ctx.fillRect(x0 + c * cw, y0 + r * ch + wave, cw + 1, ch + 1);
            }
        }
    } else {
        ctx.fillStyle = '#2ecc71';
        ctx.beginPath();
        ctx.moveTo(35, 18);
        ctx.quadraticCurveTo(74, 26, 113, 20);
        ctx.quadraticCurveTo(104, 38, 113, 56);
        ctx.quadraticCurveTo(74, 62, 35, 56);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#1f9d55';
        ctx.lineWidth = 3;
        ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    return tex;
}

function addEdit3DEmojiSprite(kind, pos, size = 14) {
    const mat = new THREE.SpriteMaterial({
        map: makeFlagEmojiTexture(kind),
        transparent: true,
        depthTest: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.set(size, size, 1);
    sprite.center.set(0.5, 0.5);
    sprite.renderOrder = 1002;
    sprite.userData.baseScale = size;
    edit3dRoot.add(sprite);
    edit3dLabelSprites.push(sprite);
    return sprite;
}

function addEdit3DCameraFrustum(pos, look, color) {
    const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([pos, look]),
        new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.75 })
    );
    line.renderOrder = 999;
    edit3dRoot.add(line);

    // Show a camera frustum pointing from the camera position toward its look target.
    const dir = look.clone().sub(pos);
    const dist = dir.length();
    if (dist > 1e-4) dir.normalize();
    else dir.set(0, 0, -1);
    if (dist > 1e-3) {
        const worldUp = new THREE.Vector3(0, 1, 0);
        let right = new THREE.Vector3().crossVectors(dir, worldUp);
        if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
        right.normalize();
        const up = new THREE.Vector3().crossVectors(right, dir).normalize();
        const halfH = Math.max(4, Math.min(30, dist * 0.18));
        const halfW = halfH * 1.5;
        const corners = [
            look.clone().addScaledVector(right, halfW).addScaledVector(up, halfH),
            look.clone().addScaledVector(right, -halfW).addScaledVector(up, halfH),
            look.clone().addScaledVector(right, -halfW).addScaledVector(up, -halfH),
            look.clone().addScaledVector(right, halfW).addScaledVector(up, -halfH)
        ];
        const frustumPts = [];
        corners.forEach(c => frustumPts.push(pos.clone(), c.clone()));
        for (let i = 0; i < 4; i++) frustumPts.push(corners[i].clone(), corners[(i + 1) % 4].clone());
        const frustum = new THREE.LineSegments(
            new THREE.BufferGeometry().setFromPoints(frustumPts),
            new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.45 })
        );
        frustum.renderOrder = 997;
        edit3dRoot.add(frustum);

        // Direction arrow from the camera position toward the look target.
        const arrowLen = Math.min(30, Math.max(8, dist * 0.35));
        const cone = new THREE.Mesh(
            new THREE.ConeGeometry(Math.max(1.8, arrowLen * 0.18), arrowLen, 8),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthTest: false })
        );
        cone.position.copy(pos).addScaledVector(dir, arrowLen * 0.5);
        cone.quaternion.setFromUnitVectors(worldUp, dir);
        cone.renderOrder = 998;
        edit3dRoot.add(cone);
    }
}

function addEdit3DCameraGizmo(camKey, cam, color) {
    const pos = new THREE.Vector3(cam.pos.x, cam.pos.y, cam.pos.z);
    const look = new THREE.Vector3(cam.look.x, cam.look.y, cam.look.z);
    addEdit3DCameraFrustum(pos, look, color);
    addEdit3DMarker(pos, color, { type: 'camPos', cam: camKey, part: 'pos' }, 6);
    addEdit3DMarker(look, color, { type: 'camLook', cam: camKey, part: 'look' }, 4);
    // Green flag = pre-start camera, checkered flag = finish camera.
    const flagPos = pos.clone().add(new THREE.Vector3(0, 14, 0));
    addEdit3DEmojiSprite(camKey === 'preStart' ? 'prestart' : 'finish', flagPos, 14);
}

function buildEdit3DOverlay() {
    clearEdit3DOverlay();
    if (editorMode === 'chutes') {
        editorChutes.forEach((chute, ci) => {
            const def = normalizeChute(chute, ci, LEVEL_CONFIG[LEVEL] || LEVEL_CONFIG[1]);
            const samples = sampleChute(def);
            if (samples.length > 1) {
                const pts = samples.map(s => new THREE.Vector3(s.x, s.y, s.z));
                const line = new THREE.Line(
                    new THREE.BufferGeometry().setFromPoints(pts),
                    new THREE.LineBasicMaterial({ color: chute.color || '#6b46c1', depthTest: false, transparent: true, opacity: 0.9 })
                );
                line.renderOrder = 998;
                line.userData = { type: 'chuteLine', chuteIndex: ci };
                edit3dRoot.add(line);
            }
            chute.points.forEach((p, i) => {
                addEdit3DMarker(edit3dPointPos(chute, i), chute.color || '#6b46c1', { type: 'point', chuteIndex: ci, pointIndex: i }, 4);
            });
        });
        // Show Bezier handles for a single selected chute point.
        const selList = getEdit3DSelectionList();
        let pointSel = null;
        if (selList.length === 1) {
            const s = selList[0];
            if (s.type === 'point' || s.type === 'handle') pointSel = s;
        }
        if (pointSel) {
            const chute = editorChutes[pointSel.chuteIndex];
            if (chute) {
                const ppos = edit3dPointPos(chute, pointSel.pointIndex);
                const hpos = getChuteHandleWorldPositions(chute, pointSel.pointIndex);
                const addHandle = (key, pos, color) => {
                    if (!pos) return;
                    const line = new THREE.Line(
                        new THREE.BufferGeometry().setFromPoints([ppos, pos]),
                        new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.85 })
                    );
                    line.renderOrder = 999;
                    edit3dRoot.add(line);
                    addEdit3DMarker(pos, color, {
                        type: 'handle',
                        chuteIndex: pointSel.chuteIndex,
                        pointIndex: pointSel.pointIndex,
                        key
                    }, 3, true);
                };
                addHandle('handleIn', hpos.in, 0xff9f43);
                addHandle('handleOut', hpos.out, 0x54a0ff);
            }
        }
    } else if (editorMode === 'camera') {
        const pathPoints = getCameraPathPoints();
        if (pathPoints.length > 1) {
            const curve = makeCameraPathCurve(pathPoints.map(p => new THREE.Vector3(p.x, p.y, p.z)));
            const samples = curve.getSpacedPoints(Math.max(40, pathPoints.length * 20));
            const line = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints(samples),
                new THREE.LineBasicMaterial({ color: 0x00e5ff, depthTest: false, transparent: true, opacity: 0.9 })
            );
            line.renderOrder = 998;
            line.userData = { type: 'camPathLine' };
            edit3dRoot.add(line);
        }
        pathPoints.forEach((p, i) => {
            const pos = new THREE.Vector3(p.x, p.y, p.z);
            const manual = p.framing === 'manual';
            const col = manual ? 0xff9f43 : 0x00e5ff;
            addEdit3DMarker(pos, col, { type: 'camPath', index: i }, 5);
            if (manual) {
                const look = new THREE.Vector3();
                getCameraPathLookVec(p, i, look);
                addEdit3DCameraFrustum(pos, look, 0xff9f43);
                addEdit3DMarker(look, 0xff9f43, { type: 'camPathLook', index: i }, 4);
            }
        });
        addEdit3DCameraGizmo('preStart', getPreStartCam(), 0x51cf66);
        addEdit3DCameraGizmo('finish', getFinishCam(), 0xffd166);
    } else if (editorMode === 'items') {
        editorEnemies.forEach((en, i) => {
            const pos = edit3dEnemyPos(en.fraction, en.type, en.lateral);
            if (pos) addEdit3DMarker(pos, itemMarkerColor(en.type), { type: 'enemy', index: i }, 5, true);
        });
    }
    updateEdit3DMarkerScale();
}

function itemMarkerColor(type) {
    return (ITEM_META[type] && ITEM_META[type].color) || 0xff4d4d;
}

function edit3dEnemyPos(fraction, type, lateral) {
    if (!frames.length) return null;
    const fi = Math.min(frames.length - 1, Math.max(0, Math.floor(PATH_STEPS * fraction)));
    const f = frames[fi];
    if (!f) return null;
    return computeEnemyPosition(f, type, lateral, 0, new THREE.Vector3());
}

function closestFrameIndexToRay(ray, type, lateral) {
    if (!frames.length) return -1;
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        if (!f) continue;
        const p = computeEnemyPosition(f, type, lateral, 0, enemyPosScratch);
        const d = ray.distanceToPoint(p);
        if (d < bestDist) {
            bestDist = d;
            best = i;
        }
    }
    return best;
}

function updateEdit3DGizmo() {
    if (edit3dGizmo) {
        disposeEdit3DObject(edit3dGizmo);
        scene.remove(edit3dGizmo);
        edit3dGizmo = null;
    }
    const entries = edit3dSelectionCoordsList();
    let center = null;
    if (entries.length > 0) {
        center = new THREE.Vector3();
        entries.forEach(e => center.add(new THREE.Vector3(e.base.x, e.base.y, e.base.z)));
        center.multiplyScalar(1 / entries.length);
    } else if (editorMode === 'chutes' && edit3d && chuteTool !== 'move') {
        const chute = editorChutes[activeChuteIndex];
        if (chute && chute.points.length > 0) {
            center = new THREE.Vector3();
            chute.points.forEach((_, i) => center.add(edit3dPointPos(chute, i)));
            center.multiplyScalar(1 / chute.points.length);
        }
    }
    if (!center) return;
    const group = new THREE.Group();
    group.position.copy(center);
    const axes = [
        { key: 'x', dir: new THREE.Vector3(1, 0, 0), color: 0xff6b6b },
        { key: 'y', dir: new THREE.Vector3(0, 1, 0), color: 0x51cf66 },
        { key: 'z', dir: new THREE.Vector3(0, 0, 1), color: 0x4dabf7 }
    ];
    const useScaleCubes = editorMode === 'chutes' && chuteTool === 'scale';
    axes.forEach(a => {
        if (useScaleCubes) {
            const len = 45;
            const line = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), a.dir.clone().multiplyScalar(len)]),
                new THREE.LineBasicMaterial({ color: a.color, depthTest: false })
            );
            line.userData.axis = a.key;
            line.renderOrder = 1001;
            group.add(line);
            const cube = new THREE.Mesh(
                new THREE.BoxGeometry(7, 7, 7),
                new THREE.MeshBasicMaterial({ color: a.color, depthTest: false })
            );
            cube.position.copy(a.dir).multiplyScalar(len);
            cube.userData.axis = a.key;
            cube.renderOrder = 1001;
            group.add(cube);
        } else {
            const arrow = new THREE.ArrowHelper(a.dir, new THREE.Vector3(), 45, a.color, 12, 6);
            arrow.line.userData.axis = a.key;
            arrow.cone.userData.axis = a.key;
            arrow.line.material.depthTest = false;
            arrow.cone.material.depthTest = false;
            arrow.line.renderOrder = 1001;
            arrow.cone.renderOrder = 1001;
            group.add(arrow);
        }
    });
    group.scale.setScalar(Math.max(0.6, edit3dDistance / 500));
    edit3dGizmo = group;
    scene.add(group);
}

function updateEdit3DMarkerScale() {
    const s = Math.max(1, edit3dDistance / 500);
    edit3dPickables.forEach(m => m.scale.setScalar(s));
    edit3dLabelSprites.forEach(sp => {
        const bs = sp.userData.baseScale || 14;
        sp.scale.set(bs * s, bs * s, 1);
    });
}

function syncEdit3DChuteControls() {
    // Unified editor uses the single Chute Editor selector/controls.
    syncChuteControls();
}

function refresh3DFromEditor2D() {
    if (!edit3d) return;
    buildEdit3DOverlay();
    updateEdit3DGizmo();
    syncCameraFramingUI();
    updateCameraPreview();
}

function refreshEditor2DFrom3D() {
    if (!editorEnabled) return;
    syncChuteControls();
    syncFinishCam();
    refreshCameraPathUI();
    updateFinishCamSelectionUI();
    drawChuteEditor();
    syncCameraFramingUI();
    updateCameraPreview();
}

function syncCameraPathEdits() {
    rebuildCameraPath();
    refreshCameraPathUI();
    if (editorEnabled) drawChuteEditor();
    refresh3DFromEditor2D();
}

function renderItemPalette() {
    const palette = document.getElementById('edit3dItemPalette');
    if (!palette) return;
    palette.innerHTML = '';
    ENEMY_TYPES.forEach(type => {
        const meta = ITEM_META[type];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm text-light item-palette-btn';
        btn.dataset.type = type;
        btn.style.backgroundColor = meta.bg;
        btn.style.border = '1px solid rgba(255,255,255,0.25)';
        btn.style.fontSize = '11px';
        btn.style.padding = '4px 6px';
        btn.textContent = `${meta.emoji} ${meta.label}`;
        btn.title = `Add ${meta.label}`;
        btn.addEventListener('click', () => {
            const fraction = 0.15 + Math.random() * 0.7;
            const lateral = Math.round((Math.random() * 2 - 1) * 1000) / 1000;
            pushUndoState();
            editorEnemies.push({ type, fraction, lateral });
            renderEdit3DEnemyList();
            refreshEdit3DEnemies();
        });
        palette.appendChild(btn);
    });
}

function renderEdit3DEnemyList() {
    const list = document.getElementById('edit3dEnemyList');
    if (!list) return;
    list.innerHTML = '';
    if (!editorEnemies.length) {
        const empty = document.createElement('div');
        empty.style.cssText = 'color:#888;font-size:11px;';
        empty.textContent = 'No obstacles or powerups';
        list.appendChild(empty);
        return;
    }
    editorEnemies.forEach((en, i) => {
        const meta = ITEM_META[en.type] || ITEM_META.orbiter;
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:4px;margin-bottom:3px;';
        const badge = document.createElement('span');
        badge.style.cssText = `flex:1;background:${meta.bg};border:1px solid rgba(255,255,255,0.2);border-radius:4px;padding:3px 6px;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
        badge.textContent = `${meta.emoji} ${meta.label}`;
        const frac = document.createElement('input');
        frac.type = 'number';
        frac.className = 'form-control form-control-sm';
        frac.min = '1';
        frac.max = '99';
        frac.step = '1';
        frac.style.width = '55px';
        frac.title = 'Position along chute (%)';
        frac.value = String(Math.round(en.fraction * 100));
        frac.addEventListener('input', () => {
            const pct = Number(frac.value);
            en.fraction = Math.min(0.99, Math.max(0.01, (isFinite(pct) ? pct : 50) / 100));
            refreshEdit3DEnemies();
        });
        const del = document.createElement('button');
        del.className = 'btn btn-sm btn-outline-danger';
        del.title = 'Remove obstacle or powerup';
        del.textContent = '✕';
        del.addEventListener('click', () => {
            pushUndoState();
            editorEnemies.splice(i, 1);
            renderEdit3DEnemyList();
            refreshEdit3DEnemies();
        });
        row.append(badge, frac, del);
        list.appendChild(row);
    });
}

function refreshEdit3DEnemies() {
    levelConfig.enemies = normalizeEnemyConfig(editorEnemies);
    createEnemies();
    refresh3DFromEditor2D();
}

function applyEditorChutes() {
    levelConfig.chutes = cloneChutes(editorChutes);
    levelConfig.enemies = normalizeEnemyConfig(editorEnemies);
    buildChutes();
    createEnemies();
    renderEdit3DEnemyList();
    if (editorEnabled) {
        syncChuteControls();
        updateFinishCamSelectionUI();
        drawChuteEditor();
    }
    refresh3DFromEditor2D();
}

function setupEdit3DEditorControls() {
    const addCamPath = document.getElementById('edit3dAddCamPath');
    if (addCamPath && !addCamPath.dataset.bound) {
        addCamPath.dataset.bound = '1';
        addCamPath.addEventListener('click', () => {
            const pathPts = getCameraPathPoints();
            let p;
            if (pathPts.length > 0) {
                const last = pathPts[pathPts.length - 1];
                p = { x: last.x, y: last.y, z: last.z - 50, framing: 'auto', hold: 0 };
            } else {
                const chute = editorChutes[activeChuteIndex];
                const cp = chute && chute.points && chute.points[0];
                p = { x: cp ? cp.x : 0, y: (cp ? pointEffectiveY(chute, 0) : 100) + 100, z: cp ? cp.z - 100 : -100, framing: 'auto', hold: 0 };
            }
            pushUndoState();
            pathPts.push(p);
            selectedCameraPathIndex = pathPts.length - 1;
            if (edit3d) edit3dSelection = { type: 'camPath', index: selectedCameraPathIndex };
            syncCameraPathEdits();
        });
    }
    const delCamPath = document.getElementById('edit3dDeleteCamPath');
    if (delCamPath && !delCamPath.dataset.bound) {
        delCamPath.dataset.bound = '1';
        delCamPath.addEventListener('click', () => {
            deleteSelectedEditorItem();
        });
    }
}

function updateEdit3DCamera() {
    const cp = Math.cos(edit3dPitch);
    camera.position.set(
        edit3dTarget.x + Math.sin(edit3dYaw) * cp * edit3dDistance,
        edit3dTarget.y + Math.sin(edit3dPitch) * edit3dDistance,
        edit3dTarget.z + Math.cos(edit3dYaw) * cp * edit3dDistance
    );
    camera.lookAt(edit3dTarget);
    // No render distance in the 3D editor: keep the far plane well beyond
    // everything when zoomed out or panned far away.
    const desiredFar = Math.max(20000, edit3dDistance * 50 + 10000);
    if (camera.far !== desiredFar) {
        camera.far = desiredFar;
        camera.updateProjectionMatrix();
    }
}

function edit3dRaycaster(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    const rc = new THREE.Raycaster();
    rc.params.Line.threshold = 2;
    rc.setFromCamera(new THREE.Vector2(nx, ny), camera);
    return rc;
}

function edit3dClosestT(ray, origin, dir) {
    const w0 = origin.clone().sub(ray.origin);
    const b = dir.dot(ray.direction);
    const d = dir.dot(w0);
    const e = ray.direction.dot(w0);
    const denom = 1 - b * b;
    if (Math.abs(denom) < 1e-6) return 0;
    return (b * e - d) / denom;
}

function edit3dGizmoMeshes() {
    const out = [];
    if (edit3dGizmo) edit3dGizmo.traverse(o => { if (o.userData && o.userData.axis) out.push(o); });
    return out;
}

function edit3dApplyCoord(sel, axis, value) {
    if (sel.type === 'point') {
        const chute = editorChutes[sel.chuteIndex];
        const p = chute && chute.points[sel.pointIndex];
        if (p) p[axis] = value;
        return;
    }
    if (sel.type === 'handle') {
        const chute = editorChutes[sel.chuteIndex];
        const p = chute && chute.points[sel.pointIndex];
        if (!p) return;
        const pointY = pointEffectiveY(chute, sel.pointIndex);
        const hpos = getChuteHandleWorldPositions(chute, sel.pointIndex);
        const cur = sel.key === 'handleIn' ? hpos.in : hpos.out;
        const base = cur
            ? { x: cur.x - p.x, y: cur.y - pointY, z: cur.z - p.z }
            : { x: 0, y: 0, z: 0 };
        if (!p[sel.key]) p[sel.key] = base;
        else {
            if (p[sel.key].x == null) p[sel.key].x = base.x;
            if (p[sel.key].y == null) p[sel.key].y = base.y;
            if (p[sel.key].z == null) p[sel.key].z = base.z;
        }
        if (axis === 'x') p[sel.key].x = value - p.x;
        else if (axis === 'z') p[sel.key].z = value - p.z;
        else if (axis === 'y') p[sel.key].y = value - pointY;
        return;
    }
    if (sel.type === 'camPath') {
        const p = getCameraPathPoints()[sel.index];
        if (p) p[axis] = value;
        return;
    }
    if (sel.type === 'camPathLook') {
        const p = getCameraPathPoints()[sel.index];
        if (p && p.look) p.look[axis] = value;
        return;
    }
    const cam = sel.cam === 'preStart' ? getPreStartCam() : getFinishCam();
    cam[sel.part][axis] = value;
}

function edit3dPanBy(dx, dy) {
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const scale = edit3dDistance / Math.max(1, renderer.domElement.clientHeight) * 1.6;
    edit3dTarget.addScaledVector(right, -dx * scale);
    edit3dTarget.addScaledVector(up, dy * scale);
}

function syncEditorFrom3DSelection() {
    if (!edit3dSelection) {
        if (editorMode === 'camera') {
            selectedCameraPathIndex = -1;
            selectedCam = null;
            selectedCamPart = null;
            finishCamSelected = false;
            preStartCamSelected = false;
            if (editorEnabled) {
                refreshCameraPathUI();
                updateFinishCamSelectionUI();
            }
        }
        updateEdit3DGizmo();
        syncCameraFramingUI();
        updateCameraPreview();
        return;
    }
    if (edit3dSelection.type === 'point' || edit3dSelection.type === 'handle') {
        activeChuteIndex = edit3dSelection.chuteIndex;
        selectedPointIndex = edit3dSelection.pointIndex;
        syncChuteControls();
    } else if (edit3dSelection.type === 'camPath' || edit3dSelection.type === 'camPathLook') {
        selectedCameraPathIndex = edit3dSelection.index;
        selectedCam = null;
        selectedCamPart = null;
        finishCamSelected = false;
        preStartCamSelected = false;
        refreshCameraPathUI();
        updateFinishCamSelectionUI();
    } else if (edit3dSelection.type === 'camPos' || edit3dSelection.type === 'camLook') {
        selectedCameraPathIndex = -1;
        selectedCam = edit3dSelection.cam;
        selectedCamPart = edit3dSelection.part;
        finishCamSelected = selectedCam === 'finish';
        preStartCamSelected = selectedCam === 'preStart';
        const camSel = document.getElementById('cameraSelect');
        if (camSel) camSel.value = selectedCam;
        refreshCameraPathUI();
        updateFinishCamSelectionUI();
        syncFinishCam();
    }
    if (editorEnabled) drawChuteEditor();
    if (edit3d && editorMode === 'chutes' && !edit3dEnemyDrag) {
        buildEdit3DOverlay();
    }
    updateEdit3DGizmo();
    syncCameraFramingUI();
    updateCameraPreview();
}

function previewEditorChuteChange() {
    levelConfig.chutes = cloneChutes(editorChutes);
    buildChutes();
    repositionEnemies();
    refreshPointEditor();
    if (editorEnabled) {
        syncFinishCam();
        drawChuteEditor();
    }
    if (edit3d) {
        buildEdit3DOverlay();
        updateEdit3DGizmo();
    }
}

function onEdit3DDoubleClick(event) {
    if (!edit3d) return;
    if (editorMode === 'camera') {
        const pathPts = getCameraPathPoints();
        if (!pathPts.length) return;
        const rc = edit3dRaycaster(event);
        rc.params.Line.threshold = Math.max(2, edit3dDistance * 0.015);
        const lines = edit3dRoot ? edit3dRoot.children.filter(o => o.userData && o.userData.type === 'camPathLine') : [];
        if (!lines.length) return;
        const hits = rc.intersectObjects(lines, false);
        if (!hits.length) return;
        const wp = hits[0].point.clone();
        let insertU = 0;
        let bestD = Infinity;
        if (cameraPathCurve) {
            const samples = Math.max(200, pathPts.length * 24);
            const tmp = new THREE.Vector3();
            for (let k = 0; k <= samples; k++) {
                const u = k / samples;
                cameraPathCurve.getPointAt(u, tmp);
                const d = tmp.distanceToSquared(wp);
                if (d < bestD) { bestD = d; insertU = u; }
            }
        }
        let insertIdx = pathPts.length;
        for (let i = 1; i < pathPts.length; i++) {
            const ui = cameraPathPointU[i] != null ? cameraPathPointU[i] : i / Math.max(1, pathPts.length - 1);
            if (insertU <= ui + 1e-4) { insertIdx = i; break; }
        }
        pushUndoState();
        pathPts.splice(insertIdx, 0, {
            x: wp.x, y: wp.y, z: wp.z,
            framing: 'auto', hold: 0
        });
        selectedCameraPathIndex = insertIdx;
        edit3dSelection = { type: 'camPath', index: insertIdx };
        edit3dMultiSelection = [edit3dSelection];
        syncCameraPathEdits();
        syncEditorFrom3DSelection();
        event.preventDefault();
        return;
    }
    if (editorMode !== 'chutes') return;
    const rc = edit3dRaycaster(event);
    rc.params.Line.threshold = Math.max(2, edit3dDistance * 0.015);
    const lines = edit3dRoot ? edit3dRoot.children.filter(o => o.userData && o.userData.type === 'chuteLine') : [];
    if (!lines.length) return;
    const hits = rc.intersectObjects(lines, false);
    if (!hits.length) return;
    const hit = hits[0];
    const ci = hit.object.userData.chuteIndex;
    const chute = editorChutes[ci];
    if (!chute) return;
    const raw = chute.points && chute.points.length ? chute.points : makeDefaultChute(chute).points;
    const resolved = resolveChuteControlPoints(chute, raw);
    const segs = buildChuteSegments3D(resolved);
    if (!segs.length) return;
    const wp = hit.point;
    let bestSeg = 0;
    let bestD = Infinity;
    segs.forEach((seg, si) => {
        for (let k = 0; k <= 12; k++) {
            const p = bezierPoint(seg.p0, seg.c1, seg.c2, seg.p3, k / 12);
            const d = Math.hypot(p.x - wp.x, p.y - wp.y, p.z - wp.z);
            if (d < bestD) { bestD = d; bestSeg = si; }
        }
    });
    let insertIdx = segs[bestSeg].toIndex != null ? segs[bestSeg].toIndex : bestSeg + 1;
    insertIdx = Math.max(1, Math.min(chute.points.length, insertIdx));
    pushUndoState();
    chute.points.splice(insertIdx, 0, {
        x: wp.x, y: wp.y, z: wp.z,
        handleIn: null, handleOut: null, width: null, slope: null, roll: null
    });
    activeChuteIndex = ci;
    selectedPointIndex = insertIdx;
    edit3dSelection = { type: 'point', chuteIndex: ci, pointIndex: insertIdx };
    edit3dMultiSelection = [edit3dSelection];
    applyEditorChutes();
    syncEditorFrom3DSelection();
    event.preventDefault();
}

function pickChuteAtPointer(clientX, clientY) {
    if (!edit3dRoot) return -1;
    const rc = edit3dRaycaster({ clientX, clientY });
    rc.params.Line.threshold = Math.max(2, edit3dDistance * 0.015);
    const lines = edit3dRoot.children.filter(o => o.userData && o.userData.type === 'chuteLine');
    const lineHits = rc.intersectObjects(lines, false);
    if (lineHits.length > 0) return lineHits[0].object.userData.chuteIndex;
    const meshes = chutes.map(c => c.mesh).filter(Boolean);
    if (meshes.length > 0) {
        const meshHits = rc.intersectObjects(meshes, true);
        if (meshHits.length > 0) {
            let obj = meshHits[0].object;
            while (obj) {
                const found = chutes.findIndex(c => c.mesh === obj);
                if (found >= 0) return chutes[found].index != null ? chutes[found].index : found;
                obj = obj.parent;
            }
        }
    }
    return -1;
}

function onEdit3DPointerDown(event) {
    if (!edit3d) return;
    if (event.button === 1) {
        event.preventDefault();
        if (event.target.setPointerCapture) event.target.setPointerCapture(event.pointerId);
        edit3dPan = { x: event.clientX, y: event.clientY };
        return;
    }
    if (event.button === 2) {
        event.preventDefault();
        if (event.target.setPointerCapture) event.target.setPointerCapture(event.pointerId);
        edit3dOrbit = { x: event.clientX, y: event.clientY };
        return;
    }
    if (event.button !== 0) return;
    const rc = edit3dRaycaster(event);
    const gizmoHits = rc.intersectObjects(edit3dGizmoMeshes(), false);
    const coordEntries = edit3dSelectionCoordsList();
    const canUseToolGizmo = editorMode === 'chutes' && chuteTool !== 'move' && edit3dGizmo;
    if (gizmoHits.length > 0 && (coordEntries.length > 0 || canUseToolGizmo)) {
        const axis = gizmoHits[0].object.userData.axis;
        const origin = new THREE.Vector3();
        if (coordEntries.length > 0) {
            coordEntries.forEach(e => origin.add(new THREE.Vector3(e.base.x, e.base.y, e.base.z)));
            origin.multiplyScalar(1 / coordEntries.length);
        } else if (edit3dGizmo) {
            origin.copy(edit3dGizmo.position);
        } else {
            return;
        }
        const dir = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
        const startT = edit3dClosestT(rc.ray, origin, dir);
        if (editorMode === 'chutes' && chuteTool === 'scale') {
            const pointSels = getEdit3DSelectionList().filter(s => s.type === 'point' || s.type === 'handle');
            if (pointSels.length > 0) {
                const entries = [];
                const seen = new Set();
                for (const sel of pointSels) {
                    const key = sel.chuteIndex + ':' + sel.pointIndex;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    const chute = editorChutes[sel.chuteIndex];
                    const p = chute && chute.points[sel.pointIndex];
                    if (!p) continue;
                    entries.push({
                        chuteIndex: sel.chuteIndex,
                        pointIndex: sel.pointIndex,
                        baseWidth: p.width != null ? Number(p.width) : (Number(chute.defaultWidth) || 18)
                    });
                }
                if (!entries.length) return;
                edit3dDrag = {
                    tool: 'scalePoints',
                    axis,
                    origin,
                    dir,
                    startT,
                    entries,
                    undoCaptured: false
                };
            } else {
                const chute = editorChutes[activeChuteIndex];
                if (!chute) return;
                edit3dDrag = {
                    tool: 'scale',
                    axis,
                    origin,
                    dir,
                    startT,
                    baseWidth: Number(chute.defaultWidth) || 1,
                    undoCaptured: false
                };
            }
        } else if (editorMode === 'chutes' && chuteTool === 'roll') {
            const targets = [];
            const seen = new Set();
            const pointSels = getEdit3DSelectionList().filter(s => s.type === 'point' || s.type === 'handle');
            if (pointSels.length > 0) {
                for (const sel of pointSels) {
                    const key = sel.chuteIndex + ':' + sel.pointIndex;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    const p = editorChutes[sel.chuteIndex] && editorChutes[sel.chuteIndex].points[sel.pointIndex];
                    if (p) targets.push({ chuteIndex: sel.chuteIndex, pointIndex: sel.pointIndex, baseRoll: p.roll != null ? Number(p.roll) : 0 });
                }
            } else {
                const chute = editorChutes[activeChuteIndex];
                if (chute) {
                    chute.points.forEach((p, i) => {
                        targets.push({ chuteIndex: activeChuteIndex, pointIndex: i, baseRoll: p.roll != null ? Number(p.roll) : 0 });
                    });
                }
            }
            if (!targets.length) return;
            edit3dDrag = {
                tool: 'roll',
                axis,
                origin,
                dir,
                startT,
                entries: targets,
                undoCaptured: false
            };
        } else {
            edit3dDrag = {
                tool: 'move',
                entries: coordEntries,
                axis,
                origin,
                dir,
                startT,
                undoCaptured: false
            };
        }
        if (event.target.setPointerCapture) event.target.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
    }
    const markerHits = rc.intersectObjects(edit3dPickables, false);
    if (markerHits.length > 0) {
        let hitObj = markerHits[0].object;
        if (editorMode === 'chutes' && activeChuteIndex >= 0) {
            const activeMarkers = edit3dPickables.filter(o => o.userData && o.userData.chuteIndex === activeChuteIndex);
            if (activeMarkers.length > 0) {
                const activeHits = rc.intersectObjects(activeMarkers, false);
                if (activeHits.length > 0) hitObj = activeHits[0].object;
            }
        }
        edit3dSelection = { ...hitObj.userData };
        edit3dMultiSelection = [edit3dSelection];
        if (edit3dSelection.type === 'enemy') {
            edit3dEnemyDrag = { index: edit3dSelection.index, marker: hitObj, moved: false, undoCaptured: false };
            if (event.target.setPointerCapture) event.target.setPointerCapture(event.pointerId);
            event.preventDefault();
        }
        syncEditorFrom3DSelection();
    } else {
        edit3dSelection = null;
        edit3dMultiSelection = [];
        if (editorMode === 'camera') {
            selectedCameraPathIndex = -1;
            selectedCam = null;
            selectedCamPart = null;
            finishCamSelected = false;
            preStartCamSelected = false;
            if (editorEnabled) {
                refreshCameraPathUI();
                updateFinishCamSelectionUI();
            }
        }
        updateEdit3DGizmo();
        syncCameraFramingUI();
        updateCameraPreview();
        edit3dBoxSelect = {
            x0: event.clientX, y0: event.clientY,
            x1: event.clientX, y1: event.clientY,
            moved: false
        };
        if (event.target.setPointerCapture) event.target.setPointerCapture(event.pointerId);
        updateEdit3DBoxRect(edit3dBoxSelect);
    }
}

function onEdit3DPointerMove(event) {
    if (!edit3d) return;
    if (edit3dBoxSelect) {
        const dx = event.clientX - edit3dBoxSelect.x0;
        const dy = event.clientY - edit3dBoxSelect.y0;
        if (!edit3dBoxSelect.moved && Math.hypot(dx, dy) > 4) edit3dBoxSelect.moved = true;
        edit3dBoxSelect.x1 = event.clientX;
        edit3dBoxSelect.y1 = event.clientY;
        updateEdit3DBoxRect(edit3dBoxSelect);
        return;
    }
    if (edit3dEnemyDrag) {
        const en = editorEnemies[edit3dEnemyDrag.index];
        if (en) {
            const rc = edit3dRaycaster(event);
            const idx = closestFrameIndexToRay(rc.ray, en.type, en.lateral);
            if (idx >= 0) {
                const frac = Math.max(0.01, Math.min(0.99, idx / Math.max(1, PATH_STEPS)));
                if (frac !== en.fraction) {
                    if (!edit3dEnemyDrag.undoCaptured) {
                        pushUndoState();
                        edit3dEnemyDrag.undoCaptured = true;
                    }
                    en.fraction = frac;
                    edit3dEnemyDrag.moved = true;
                    const pos = edit3dEnemyPos(en.fraction, en.type, en.lateral);
                    if (pos) {
                        if (edit3dEnemyDrag.marker) edit3dEnemyDrag.marker.position.copy(pos);
                        const runtimeEnemy = enemies[edit3dEnemyDrag.index];
                        if (runtimeEnemy && runtimeEnemy.group) runtimeEnemy.group.position.copy(pos);
                    }
                    const inputs = document.querySelectorAll('#edit3dEnemyList input');
                    if (inputs[edit3dEnemyDrag.index]) inputs[edit3dEnemyDrag.index].value = String(Math.round(en.fraction * 100));
                }
            }
        }
        return;
    }
    if (edit3dDrag) {
        const rc = edit3dRaycaster(event);
        const t = edit3dClosestT(rc.ray, edit3dDrag.origin, edit3dDrag.dir);
        const delta = t - edit3dDrag.startT;
        if (delta !== 0 && !edit3dDrag.undoCaptured) {
            pushUndoState();
            edit3dDrag.undoCaptured = true;
        }
        if (edit3dDrag.tool === 'scalePoints') {
            for (const entry of edit3dDrag.entries) {
                const chute = editorChutes[entry.chuteIndex];
                const p = chute && chute.points[entry.pointIndex];
                if (!p) continue;
                const newWidth = Math.max(1, Math.min(1000, entry.baseWidth + delta));
                p.width = Math.round(newWidth * 100) / 100;
            }
            refreshPointEditor();
            previewEditorChuteChange();
            return;
        }
        if (edit3dDrag.tool === 'scale') {
            const chute = editorChutes[activeChuteIndex];
            if (chute) {
                const newWidth = Math.max(1, Math.min(1000, edit3dDrag.baseWidth + delta));
                chute.defaultWidth = Math.round(newWidth * 100) / 100;
                const widthEl = document.getElementById('chuteWidth');
                if (widthEl) widthEl.value = String(chute.defaultWidth);
                previewEditorChuteChange();
            }
            return;
        }
        if (edit3dDrag.tool === 'roll') {
            for (const entry of edit3dDrag.entries) {
                const chute = editorChutes[entry.chuteIndex];
                const p = chute && chute.points[entry.pointIndex];
                if (p) p.roll = Math.round((entry.baseRoll + delta) * 10) / 10;
            }
            refreshPointEditor();
            previewEditorChuteChange();
            return;
        }
        for (const entry of edit3dDrag.entries) {
            if (!entry.base) continue;
            edit3dApplyCoord(entry.sel, edit3dDrag.axis, entry.base[edit3dDrag.axis] + delta);
        }
        buildEdit3DOverlay();
        updateEdit3DGizmo();
        if (editorEnabled) {
            const sels = edit3dDrag.entries.map(e => e.sel);
            if (sels.some(s => s.type === 'point')) refreshPointEditor();
            if (sels.some(s => s.type === 'camPath' || s.type === 'camPathLook')) {
                refreshCameraPathUI();
                syncCameraFramingUI();
            }
            if (sels.some(s => s.type === 'camPos' || s.type === 'camLook')) syncFinishCam();
            drawChuteEditor();
        }
        return;
    }
    if (edit3dPan) {
        edit3dPanBy(event.clientX - edit3dPan.x, event.clientY - edit3dPan.y);
        edit3dPan = { x: event.clientX, y: event.clientY };
        return;
    }
    if (edit3dOrbit) {
        edit3dYaw -= (event.clientX - edit3dOrbit.x) * 0.005;
        edit3dPitch = Math.max(0.05, Math.min(1.4, edit3dPitch + (event.clientY - edit3dOrbit.y) * 0.005));
        edit3dOrbit = { x: event.clientX, y: event.clientY };
    }
}

function onEdit3DPointerUp(event) {
    const dragged = edit3dDrag;
    const enemyDrag = edit3dEnemyDrag;
    const boxSel = edit3dBoxSelect;
    edit3dDrag = null;
    edit3dEnemyDrag = null;
    edit3dBoxSelect = null;
    edit3dPan = null;
    edit3dOrbit = null;
    if (boxSel) {
        hideEdit3DBoxRect();
        if (boxSel.moved) {
            const selected = selectMarkersInBox(boxSel.x0, boxSel.y0, boxSel.x1, boxSel.y1);
            setEdit3DSelectionList(selected);
            syncEditorFrom3DSelection();
        } else {
            if (edit3d && editorMode === 'chutes') {
                const clickX = event && typeof event.clientX === 'number' ? event.clientX : boxSel.x1;
                const clickY = event && typeof event.clientY === 'number' ? event.clientY : boxSel.y1;
                const pickedChute = pickChuteAtPointer(clickX, clickY);
                if (pickedChute >= 0 && pickedChute < editorChutes.length) {
                    activeChuteIndex = pickedChute;
                    selectedPointIndex = -1;
                    edit3dSelection = null;
                    edit3dMultiSelection = [];
                    syncChuteControls();
                    refreshPointEditor();
                    const sel = document.getElementById('chuteSelect');
                    if (sel) sel.value = String(activeChuteIndex);
                }
            }
            updateEdit3DGizmo();
        }
    }
    if (dragged) {
        if (dragged.tool === 'scale' || dragged.tool === 'scalePoints' || dragged.tool === 'roll') {
            applyEditorChutes();
            updateEdit3DGizmo();
        } else {
            const types = new Set(dragged.entries.map(e => e.sel.type));
            if (types.has('point') || types.has('handle')) applyEditorChutes();
            if (types.has('camPath')) syncCameraPathEdits();
            if (types.has('camPos') || types.has('camLook')) {
                syncFinishCam();
                updateFinishCamSelectionUI();
                if (editorEnabled) drawChuteEditor();
                refresh3DFromEditor2D();
            }
        }
    }
    if (enemyDrag && enemyDrag.moved) {
        refreshEdit3DEnemies();
        renderEdit3DEnemyList();
        edit3dSelection = { type: 'enemy', index: enemyDrag.index };
        edit3dMultiSelection = [edit3dSelection];
        updateEdit3DGizmo();
    }
    syncCameraFramingUI();
    updateCameraPreview();
}

function onEdit3DWheel(event) {
    if (!edit3d) return;
    event.preventDefault();
    edit3dDistance = Math.max(60, Math.min(6000, edit3dDistance * Math.exp(event.deltaY * 0.001)));
}

async function persist3DEditor() {
    await persistLevelConfig();
}

async function enter3DEdit() {
    if (edit3d) return;
    if (!canEditLevel) {
        alert('You can only edit your own levels. Fork this level to make an editable copy.');
        return;
    }
    edit3d = true;
    camera.fov = 75;
    camera.updateProjectionMatrix();
    const modeBar = document.getElementById('editorModeBar');
    if (modeBar) modeBar.style.display = 'block';
    setEditorMode(editorMode);
    setupEdit3DEditorControls();
    syncChuteControls();
    renderEdit3DEnemyList();
    document.getElementById('lineupScreen').classList.add('hidden');
    document.getElementById('leaderboardScreen').classList.add('hidden');
    document.getElementById('preRaceScreen').classList.add('hidden');
    const exitBtn = document.getElementById('exit3dEditBtn');
    if (exitBtn) exitBtn.style.display = 'inline-block';
    const rp = document.getElementById('rightPanel');
    if (rp) rp.style.display = 'none';
    const ev = document.getElementById('eventViewer');
    if (ev) ev.style.display = 'none';
    const pc = document.getElementById('physicsControls');
    if (pc) pc.style.display = 'none';
    const controls = document.getElementById('controls');
    if (controls) controls.style.display = '';
    const fps = document.getElementById('fpsPanel');
    if (fps) fps.style.display = 'none';
    const endBtn = document.getElementById('endRaceBtn');
    if (endBtn) endBtn.style.display = 'none';
    const svg = document.getElementById('linesOverlay');
    if (svg) svg.innerHTML = '';
    nameSprites.forEach(sp => scene.remove(sp));
    nameSprites.clear();
    marbles.forEach(m => {
        try { scene.remove(m.mesh); } catch (e) {}
        try { world.removeBody(m.body); } catch (e) {}
    });
    marbles = [];
    edit3dSelection = null;
    edit3dMultiSelection = [];
    edit3dDrag = null;
    edit3dEnemyDrag = null;
    edit3dBoxSelect = null;
    hideEdit3DBoxRect();
    edit3dPan = null;
    edit3dOrbit = null;

    const all = [];
    editorChutes.forEach((chute, ci) => {
        chute.points.forEach((p, pi) => { all.push(edit3dPointPos(chute, pi)); });
    });
    getCameraPathPoints().forEach(p => { all.push(new THREE.Vector3(p.x, p.y, p.z)); });
    if (all.length > 0) {
        const box = new THREE.Box3().setFromPoints(all);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        edit3dTarget.copy(center);
        edit3dDistance = Math.max(250, size.length() * 0.95);
    }
    edit3dYaw = 0.7;
    edit3dPitch = 0.5;
    buildEdit3DOverlay();
    updateEdit3DGizmo();
    syncCameraFramingUI();
    updateCameraPreview();
}

async function exit3DEdit() {
    if (!edit3d) return true;
    let failed = false;
    let failMessage = 'Failed to save 3D edits';
    try { await persist3DEditor(); } catch (e) { failed = true; failMessage = e.message || failMessage; }
    edit3d = false;
    if (edit3dGizmo) {
        disposeEdit3DObject(edit3dGizmo);
        scene.remove(edit3dGizmo);
        edit3dGizmo = null;
    }
    if (edit3dRoot) {
        disposeEdit3DObject(edit3dRoot);
        scene.remove(edit3dRoot);
        edit3dRoot = null;
    }
    edit3dSelection = null;
    edit3dMultiSelection = [];
    edit3dDrag = null;
    edit3dEnemyDrag = null;
    edit3dBoxSelect = null;
    hideEdit3DBoxRect();
    edit3dPan = null;
    edit3dOrbit = null;
    const modeBar = document.getElementById('editorModeBar');
    if (modeBar) modeBar.style.display = 'none';
    const exitBtn = document.getElementById('exit3dEditBtn');
    if (exitBtn) exitBtn.style.display = 'none';
    const rp = document.getElementById('rightPanel');
    if (rp) rp.style.display = '';
    const ev = document.getElementById('eventViewer');
    if (ev) ev.style.display = '';
    const pc = document.getElementById('physicsControls');
    if (pc) pc.style.display = '';
    const controls = document.getElementById('controls');
    if (controls) controls.style.display = '';
    const fps = document.getElementById('fpsPanel');
    if (fps) fps.style.display = '';
    camera.far = 20000;
    camera.updateProjectionMatrix();
    resetToPregame();
    if (editorEnabled) {
        syncChuteControls();
        syncFinishCam();
        refreshCameraPathUI();
        updateFinishCamSelectionUI();
        renderEdit3DEnemyList();
        drawChuteEditor();
    }
    syncCameraFramingUI();
    syncCameraTravelUI();
    updateCameraPreview();
    applyLevelPermissionsUI();
    if (failed) alert(failMessage);
    return !failed;
}

function adjustRenderScale() {
    if (currentFps < 45 && renderScale > MIN_RENDER_SCALE) {
        renderScale = Math.max(MIN_RENDER_SCALE, renderScale - 0.15);
        renderer.setPixelRatio(renderScale);
    } else if (currentFps > 58 && renderScale < MAX_RENDER_SCALE) {
        renderScale = Math.min(MAX_RENDER_SCALE, renderScale + 0.05);
        renderer.setPixelRatio(renderScale);
    }
}

function animate() {
    requestAnimationFrame(animate);
    frameCount++;
    const now = performance.now();
    fpsSamples.push(now - lastFpsTime);
    lastFpsTime = now;
    if (fpsSamples.length > 60) fpsSamples.shift();
    if (frameCount % 10 === 0) {
        const avg = fpsSamples.reduce((a,b)=>a+b,0)/fpsSamples.length;
        currentFps = Math.round(1000/avg);
        const t = document.getElementById('fpsText');
        if (t) t.textContent = 'FPS: ' + currentFps;
        const c = document.getElementById('fpsGraph');
        if (c) {
            const ctx = c.getContext('2d');
            ctx.clearRect(0,0,c.width,c.height);
            ctx.fillStyle = '#0f0';
            const w = c.width / fpsSamples.length;
            for (let i=0;i<fpsSamples.length;i++) {
                const h = Math.min(c.height, (1000/fpsSamples[i])/60 * c.height);
                ctx.fillRect(i*w, c.height-h, w-1, h);
            }
        }
    }
    if (frameCount % 60 === 0 && raceStarted && !raceFinished) adjustRenderScale();

    if (edit3d) {
        updateEdit3DCamera();
        updateEdit3DMarkerScale();
        if (edit3dGizmo) edit3dGizmo.scale.setScalar(Math.max(0.6, edit3dDistance / 500));
        renderer.render(scene, camera);
        if (cameraPreviewVisible) renderCameraPreviewFrame(now, false);
        return;
    }

    // Update explosions (spritesheet playback)
    for (let i = explosions.length - 1; i >= 0; i--) {
        const ex = explosions[i];
        ex.timer += 1 / 60;
        ex.life -= 1 / 60;
        const frameDur = 1.0 / EXPLOSION_FRAMES.length;
        const fi = Math.min(EXPLOSION_FRAMES.length - 1, Math.floor(ex.timer / frameDur));
        if (fi !== ex.frameIndex) {
            ex.frameIndex = fi;
            const f = EXPLOSION_FRAMES[fi];
            const x = f[0] / EXPLOSION_IMG_SIZE;
            const y = f[1] / EXPLOSION_IMG_SIZE;
            const w = f[2] / EXPLOSION_IMG_SIZE;
            const h = f[3] / EXPLOSION_IMG_SIZE;
            ex.tex.offset.set(x, 1 - (y + h));
            ex.tex.repeat.set(w, h);
        }
        ex.sprite.material.opacity = Math.max(0, ex.life);
        if (ex.life <= 0) {
            scene.remove(ex.sprite);
            explosions.splice(i, 1);
        }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.userData.velocity.y -= 0.05;
        p.position.add(p.userData.velocity);
        p.userData.velocity.multiplyScalar(0.95);
        p.userData.life -= 0.02;
        p.scale.multiplyScalar(0.98);
        if (p.userData.life <= 0) {
            scene.remove(p);
            particles.splice(i, 1);
        }
    }

    if (raceStarted && !raceFinished) {
        const dt = (1 / 60) * params.timeScale;
        updateMarbleStatusEffects(now);
        applyBoostAccelerations(now, dt);
        // Fast big drops can move a marble more than its radius per physics
        // step, letting it tunnel through the thin chute trimesh. Choose the
        // substep count so per-step travel stays below the marble radius.
        let maxSpeed = 0;
        for (const m of marbles) {
            if (m.userData.finished || !m.body) continue;
            const speed = m.body.velocity.length();
            if (speed > maxSpeed) maxSpeed = speed;
        }
        const maxStepTravel = MARBLE_R * 0.75;
        const neededSubSteps = maxSpeed > 0 ? Math.ceil((maxSpeed * dt) / maxStepTravel) : 1;
        const subSteps = Math.min(20, Math.max(Math.ceil(params.timeScale), 1, neededSubSteps));
        const h = dt / subSteps;
        for (let i = 0; i < subSteps; i++) {
            world.step(h);
        }

        // Update obstacles and powerups
        enemies.forEach(en => {
            if (en.collected) return;
            const baseFi = Math.floor(PATH_STEPS * (en.fraction || 0.5));
            const baseF = frames[baseFi];
            if (!baseF) return;
            en.phase += 0.05;

            computeEnemyPosition(baseF, en.type, en.lateral, en.phase, enemyPosScratch);
            const zigCycle = en.phase % (Math.PI * 4);
            const zigStep = Math.floor(zigCycle / (Math.PI / 2));

            if (en.type === 'orbiter') {
                en.group.position.copy(enemyPosScratch);
            } else if (en.type === 'reciprocator') {
                en.group.position.copy(enemyPosScratch);
            } else if (en.type === 'zigzag') {
                en.group.position.copy(enemyPosScratch);
                if (zigStep >= 6) en.group.rotation.y += 0.1;
            } else if (isPowerupType(en.type)) {
                en.group.position.copy(enemyPosScratch);
                if (en.type === 'boost') {
                    // Boost and Magnet Rail are stationary, persistent pads.
                    en.group.scale.setScalar(2);
                } else if (en.type === 'magnetrail') {
                    en.group.scale.setScalar(4);
                } else {
                    en.group.rotation.y += 0.05;
                }
            } else if (en.type === 'icecube') {
                if (en.melted) return;
                en.group.position.copy(enemyPosScratch);
                if (en.meltAt && now >= en.meltAt) {
                    if (!en.meltLogged) {
                        en.meltLogged = true;
                        logEvent('Ice Cube melted');
                    }
                    const meltProgress = Math.min(1, (now - en.meltAt) / 1000);
                    const scale = Math.max(0.001, 1 - meltProgress);
                    en.group.scale.setScalar(scale);
                    en.group.rotation.y += 0.08;
                    en.group.rotation.x += 0.06;
                    if (meltProgress >= 1) {
                        en.melted = true;
                        en.group.visible = false;
                    }
                } else {
                    en.group.scale.setScalar(1);
                    en.group.rotation.y += 0.02;
                    en.group.rotation.x += 0.015;
                }
            } else if (en.type === 'bouncer') {
                en.group.position.copy(enemyPosScratch);
                en.group.rotation.y += 0.04;
            }
        });

        marbles.forEach(m => {
            if (m.userData.finished) return;

            m.mesh.position.set(m.body.position.x, m.body.position.y, m.body.position.z);
            m.mesh.quaternion.set(m.body.quaternion.x, m.body.quaternion.y, m.body.quaternion.z, m.body.quaternion.w);

            const fi = nearestFrameIndex(m.mesh.position, m.userData.frameIdx);
            m.userData.frameIdx = fi;

            if (now < m.userData.magnetUntil) {
                applyMagnetRailForMarble(m, now);
                m.mesh.position.set(m.body.position.x, m.body.position.y, m.body.position.z);
            }
            const sp = nameSprites.get(m);
            if (sp) sp.position.copy(m.mesh.position).add(new THREE.Vector3(0, MARBLE_R + 1.5, 0));

            // Obstacles and powerups
            for (const en of enemies) {
                if (en.collected) continue;
                const dist = en.group.position.distanceTo(m.mesh.position);

                if (isPowerupType(en.type)) {
                    const pickupDist = en.type === 'magnetrail' ? 12.8 : (en.type === 'boost' ? 6.4 : 3.2); // Boost 2x, Magnet Rail 4x hitbox.
                    if (dist < pickupDist) {
                        if (en.type === 'boost') {
                            // Persistent boost pad: not consumed, applies to every
                            // marble that touches it during the whole match.
                            if (now >= m.userData.boostUntil) {
                                applyPowerup(m, en.type, now);
                            } else {
                                m.userData.boostUntil = now + STATUS_DURATIONS.boost;
                            }
                        } else if (en.type === 'magnetrail') {
                            // Persistent magnet rail pad: not consumed.
                            if (now >= m.userData.magnetUntil) {
                                applyPowerup(m, en.type, now);
                            } else {
                                m.userData.magnetUntil = now + STATUS_DURATIONS.magnetrail;
                            }
                        } else {
                            en.collected = true;
                            en.group.visible = false;
                            applyPowerup(m, en.type, now);
                        }
                    }
                    continue;
                }

                if (en.type === 'icecube') {
                    if (en.melted || (en.meltAt && now >= en.meltAt)) continue;
                    if (dist < 3.4 && now >= m.userData.frozenUntil && now >= m.userData.iceCooldownUntil) {
                        m.userData.frozenUntil = now + STATUS_DURATIONS.icecube;
                        m.userData.iceCooldownUntil = now + STATUS_DURATIONS.icecube + 1500;
                        if (!en.meltAt) en.meltAt = now + 5000;
                        logEvent(`${m.userData.player.username} frozen by Ice Cube`);
                    }
                    continue;
                }

                if (en.type === 'bouncer') {
                    if (dist < 3.4 && now >= m.userData.bouncyUntil) {
                        m.userData.bouncyUntil = now + STATUS_DURATIONS.bouncer;
                        const f = frames[Math.max(0, Math.min(frames.length - 1, fi))];
                        const dir = m.mesh.position.clone().sub(en.group.position);
                        if (dir.lengthSq() < 1e-4) dir.set(0, 1, 0);
                        dir.normalize().multiplyScalar(30);
                        if (f) dir.addScaledVector(f.up, 15);
                        m.body.velocity.x += dir.x;
                        m.body.velocity.y += dir.y;
                        m.body.velocity.z += dir.z;
                        m.body.wakeUp();
                        logEvent(`${m.userData.player.username} bounced by Bouncer`);
                    }
                    continue;
                }

                // Lethal obstacles
                if (dist < 3) {
                    const label = itemLabel(en.type);
                    logEvent(`${label} eliminated ${m.userData.player.username}`);
                    splatMarble(m, 'eliminated by ' + label);
                    return;
                }
            }

            // Finish only when the marble crosses/touches the finish line mesh
            if (checkFinishContact(m, fi)) return;

            // Only splat when well below the finish line, not merely below a higher chute in a drop
            const finishY = finishPlaneInfo ? finishPlaneInfo.pos.y : (frames.length ? frames[frames.length - 1].pos.y : 0);
            if (m.mesh.position.y < finishY - FALL_BELOW_FINISH) {
                splatMarble(m);
                return;
            }
        });

        checkSpikeCollisions(now);

        // Switch to the finish camera only near the very end of the track.
        // frameIdx alone can run ahead through gaps/drops, so also require the
        // marble to be close to the finish plane along the final tangent,
        // with enough lead distance for the 1.5s blend based on its speed.
        const finishCamStartFrame = Math.max(PATH_STEPS * 0.95, PATH_STEPS - 12);
        const nearFinish = marbles.some(m => {
            if (m.userData.finished) return false;
            if ((m.userData.frameIdx || 0) < finishCamStartFrame) return false;
            if (!finishPlaneInfo) return true;
            const t = finishPlaneInfo.tangent;
            const p = m.mesh.position;
            const fp = finishPlaneInfo.pos;
            const along = (p.x - fp.x) * t.x + (p.y - fp.y) * t.y + (p.z - fp.z) * t.z;
            const v = m.body ? m.body.velocity : null;
            const speedAlong = v ? v.x * t.x + v.y * t.y + v.z * t.z : 0;
            const lead = Math.max(40, Math.max(0, speedAlong) * 1.8);
            return along >= -lead;
        });
        if (nearFinish && !finishCamTriggered) {
            finishCamTriggered = true;
            // Capture the current run-camera view, then blend smoothly to the finish camera.
            finishCamBlendFromPos.copy(camera.position);
            finishCamBlendFromFov = camera.fov;
            if (cameraTransitionActive) finishCamBlendFromLook.copy(cameraRenderLook);
            else finishCamBlendFromLook.copy(camSmoothLook);
            const fc = (levelConfig && levelConfig.finishCamera) || { pos: { x: 0, y: 200, z: 120 }, look: { x: 0, y: 90, z: 0 } };
            finishCamBlendToPos.set(fc.pos.x, fc.pos.y, fc.pos.z);
            finishCamBlendToLook.set(fc.look.x, fc.look.y, fc.look.z);
            finishCamBlendStart = performance.now();
            finishCamBlendActive = true;
            cameraTransitionActive = false;
            camSmoothPos.copy(finishCamBlendToPos);
            camSmoothLook.copy(finishCamBlendToLook);
        }
        if (!finishCamTriggered) updateCamera();
        if (frameCount % 10 === 0) updateNameList();
        if (frameCount % 3 === 0) drawNameLines();
        checkGameOver();
    } else if (raceFinished && !finishCamTriggered) {
        cameraAngle += params.camSpeed * 0.5;
        const midIdx = Math.floor(frames.length / 2);
        const centerZ = frames[midIdx] ? frames[midIdx].pos.z : -525;
        const camRadius = 300;
        const desiredPos = new THREE.Vector3(
            Math.sin(cameraAngle) * camRadius,
            200,
            centerZ + Math.cos(cameraAngle) * camRadius
        );
        const desiredLook = new THREE.Vector3(0, 90, centerZ);
        if (finishCamTransitioning) {
            const t = Math.min(1, (performance.now() - finishCamStartTime) / (FINISH_CAM_DURATION * 1000));
            const e = easeInSine(t);
            camSmoothPos.lerpVectors(finishCamStartPos, desiredPos, e);
            camSmoothLook.lerpVectors(finishCamStartLook, desiredLook, e);
            if (t >= 1) finishCamTransitioning = false;
        } else {
            camSmoothPos.lerp(desiredPos, 0.08);
            camSmoothLook.lerp(desiredLook, 0.08);
        }
        camera.position.copy(camSmoothPos);
        camera.lookAt(camSmoothLook);
    }

    updateFinishCamBlend(performance.now());
    updateChatBubble();
    renderer.render(scene, camera);
}

function resetToPregame() {
    clearChatBubbles();
    raceStarted = false;
    raceFinished = false;
    finishTime = 0;
    finishedPlayers = [];
    cameraAngle = 0;
    cameraPathDistance = 0;
    cameraHoldRemaining = 0;
    cameraHoldsTriggered.clear();
    cameraLookInitialized = false;
    cameraTransitionActive = false;
    cameraLookRetargetActive = false;
    finishCamBlendActive = false;
    lastCameraTime = performance.now();
    finishCamTransitioning = false;
    finishCamTriggered = false;
    const pc2 = (levelConfig && levelConfig.preStartCamera) || { pos: { x: 0, y: 220, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    camera.position.set(pc2.pos.x, pc2.pos.y, pc2.pos.z);
    camera.lookAt(pc2.look.x, pc2.look.y, pc2.look.z);
    camera.fov = 75;
    camera.updateProjectionMatrix();

    explosions.forEach(ex => scene.remove(ex.sprite));
    explosions = [];
    particles.forEach(p => scene.remove(p));
    particles = [];
    enemies.forEach(en => scene.remove(en.group));
    enemies = [];

    marbles.forEach(m => {
        try { scene.remove(m.mesh); } catch (e) {}
        try { world.removeBody(m.body); } catch (e) {}
    });
    marbles = [];

    const endBtn = document.getElementById('endRaceBtn');
    if (endBtn) endBtn.style.display = 'none';
    const rp = document.getElementById('rightPanel');
    if (rp) rp.style.display = '';
    const ev = document.getElementById('eventViewer');
    if (ev) ev.style.display = '';
    setRaceInProgressPanelsHidden(false);
    const eventList = document.getElementById('eventList');
    if (eventList) eventList.innerHTML = '';
    const svg = document.getElementById('linesOverlay');
    if (svg) svg.innerHTML = '';

    document.getElementById('leaderboardScreen').classList.add('hidden');
    document.getElementById('preRaceScreen').classList.add('hidden');
    document.getElementById('lineupScreen').classList.remove('hidden');

    createEnemies();
    refreshNameSprites();
    showLineup();
    createMarbles();
}

function endRaceEarly() {
    clearChatBubbles();
    setRaceInProgressPanelsHidden(true);
    const endBtn = document.getElementById('endRaceBtn');
    if (endBtn) endBtn.style.display = 'none';
    const rp = document.getElementById('rightPanel');
    if (rp) rp.style.display = 'none';
    const ev = document.getElementById('eventViewer');
    if (ev) ev.style.display = 'none';
    const svg = document.getElementById('linesOverlay');
    if (svg) svg.innerHTML = '';
    document.getElementById('leaderboardScreen').classList.remove('hidden');
    const list = document.getElementById('leaderboardList');
    list.innerHTML = '<div class="item"><span>Officially ended</span><span></span></div>';
}

function endRace() {
    clearChatBubbles();
    raceFinished = true;
    setRaceInProgressPanelsHidden(true);
    const endBtn = document.getElementById('endRaceBtn');
    if (endBtn) endBtn.style.display = 'none';
    const rp = document.getElementById('rightPanel');
    if (rp) rp.style.display = 'none';
    const ev = document.getElementById('eventViewer');
    if (ev) ev.style.display = 'none';
    const svg = document.getElementById('linesOverlay');
    if (svg) svg.innerHTML = '';
    finishedPlayers.sort((a, b) => {
        if (a.dnf && b.dnf) return 0;
        if (a.dnf) return 1;
        if (b.dnf) return -1;
        return a.finishTime - b.finishTime;
    });

    document.getElementById('leaderboardScreen').classList.remove('hidden');
    const list = document.getElementById('leaderboardList');
    list.innerHTML = '';
    finishedPlayers.forEach((fp, i) => {
        const div = document.createElement('div');
        div.className = 'item';
        const time = fp.dnf ? 'DNF' : `${(fp.finishTime / 1000).toFixed(2)}s`;
        const cookie = (!fp.dnf && i === 0) ? ' <img src="/cookie.png" class="cookie-spin" alt="cookie">' : '';
        div.innerHTML = `<span>${i + 1}. ${fp.player.username}</span><span>${time}${cookie}</span>`;
        list.appendChild(div);
    });
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    updateNameList();
});

init();

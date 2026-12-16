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
const ENEMY_TYPES = ['orbiter', 'reciprocator', 'zigzag'];
const MAX_RENDER_SCALE = Math.min(window.devicePixelRatio || 1, 1.5);
const MIN_RENDER_SCALE = 0.75;
let renderScale = MAX_RENDER_SCALE;
let currentFps = 60;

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
        p.handleIn = p.handleIn ? { x: Number(p.handleIn.x) || 0, z: Number(p.handleIn.z) || 0 } : null;
        p.handleOut = p.handleOut ? { x: Number(p.handleOut.x) || 0, z: Number(p.handleOut.z) || 0 } : null;
        p.width = p.width == null || p.width === '' ? null : Number(p.width);
        p.slope = p.slope == null || p.slope === '' ? null : Number(p.slope);
        p.roll = p.roll == null || p.roll === '' ? null : Number(p.roll);
    });
    if (c.points.length === 0) c.points = [{ x: 0, y: null, z: 0, handleIn: null, handleOut: null, width: null, slope: null, roll: null }];
    return c;
}

function normalizeEnemyConfig(list) {
    if (!Array.isArray(list)) return [];
    return list.map(e => {
        const type = e && ENEMY_TYPES.includes(e.type) ? e.type : 'orbiter';
        let fraction = Number(e && e.fraction);
        if (!isFinite(fraction)) fraction = 0.5;
        fraction = Math.min(0.99, Math.max(0.01, fraction));
        return { type, fraction };
    });
}

function makeDefaultEnemies() {
    const types = [...ENEMY_TYPES].sort(() => Math.random() - 0.5);
    return types.map(type => ({ type, fraction: 0.1 + Math.random() * 0.75 }));
}

function normalizeCameraPath(list) {
    if (!Array.isArray(list)) return [];
    return list.map(p => ({
        x: Number(p && p.x) || 0,
        y: Number(p && p.y) || 0,
        z: Number(p && p.z) || 0
    }));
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
    const speed = Number(merged.cameraPathSpeed);
    merged.cameraPathSpeed = isFinite(speed) && speed > 0 ? speed : 45;
    return merged;
}

function applyLevelConfig(cfg) {
    levelConfig = ensureLevelConfig(cfg);
    LCFG = levelConfig;
    PATH_STEPS = Math.max(80, Math.round(840 * LCFG.lengthScale));
    R_OUTER = LCFG.radius * (20/18) + 6;
    R_INNER = LCFG.radius * (16/18);
    rebuildCameraPath();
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

    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const dir = new THREE.DirectionalLight(0xffffff, 0.85);
    dir.position.set(80, 200, 80);
    scene.add(dir);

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
    const save3dBtn = document.getElementById('save3dEditBtn');
    if (save3dBtn) save3dBtn.addEventListener('click', async () => {
        try { await persist3DEditor(); save3dBtn.textContent = 'Saved'; setTimeout(() => { save3dBtn.textContent = 'Save'; }, 900); }
        catch (e) { alert('Failed to save'); }
    });
    const exit3dBtn = document.getElementById('exit3dEditBtn');
    if (exit3dBtn) exit3dBtn.addEventListener('click', exit3DEdit);
    const canvas3d = document.getElementById('canvas');
    if (canvas3d) {
        canvas3d.addEventListener('pointerdown', onEdit3DPointerDown);
        canvas3d.addEventListener('pointermove', onEdit3DPointerMove);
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
    if (editBtn) editBtn.addEventListener('click', resetToPregame);
    animate();
}

function bezierPoint(p0, c1, c2, p3, t) {
    const mt = 1 - t;
    const a = mt * mt * mt;
    const b = 3 * mt * mt * t;
    const c = 3 * mt * t * t;
    const d = t * t * t;
    return {
        x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
        z: a * p0.z + b * c1.z + c * c2.z + d * p3.z
    };
}

function segmentControls(points, i) {
    const p0 = points[i];
    const p3 = points[i + 1];
    const prev = points[i - 1] || p0;
    const next = points[i + 2] || p3;
    const c1 = p0.handleOut
        ? { x: p0.x + p0.handleOut.x, z: p0.z + p0.handleOut.z }
        : { x: p0.x + (p3.x - prev.x) / 6, z: p0.z + (p3.z - prev.z) / 6 };
    const c2 = p3.handleIn
        ? { x: p3.x + p3.handleIn.x, z: p3.z + p3.handleIn.z }
        : { x: p3.x - (next.x - p0.x) / 6, z: p3.z - (next.z - p0.z) / 6 };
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

function sampleChute(chute) {
    let pts = chute.points;
    const samples = [];
    if (!pts || pts.length === 0) {
        // Fallback to a default chute based on level config
        const defChute = makeDefaultChute(chute);
        pts = defChute.points;
    }
    let y = chute.startY;
    let prev = null;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p3 = pts[i + 1];
        const { c1, c2 } = segmentControls(pts, i);
        const segLen = Math.hypot(p3.x - p0.x, p3.z - p0.z) + Math.hypot(c1.x - p0.x, c1.z - p0.z) + Math.hypot(c2.x - p3.x, c2.z - p3.z);
        const steps = Math.max(6, Math.min(80, Math.round(segLen / 6)));
        const slopeA = p0.slope != null ? p0.slope : chute.defaultSlope;
        const slopeB = p3.slope != null ? p3.slope : chute.defaultSlope;
        const widthA = p0.width != null ? p0.width : chute.defaultWidth;
        const widthB = p3.width != null ? p3.width : chute.defaultWidth;
        const rollA = p0.roll != null ? p0.roll : 0;
        const rollB = p3.roll != null ? p3.roll : 0;
        const yStart = p0.y != null ? Number(p0.y) : y;
        const yEndOverride = p3.y != null ? Number(p3.y) : null;
        y = yStart;
        for (let k = 0; k <= steps; k++) {
            if (i > 0 && k === 0) continue;
            const t = k / steps;
            const p = bezierPoint(p0, c1, c2, p3, t);
            const slope = slopeA + (slopeB - slopeA) * t;
            const width = widthA + (widthB - widthA) * t;
            const roll = rollA + (rollB - rollA) * t;
            if (yEndOverride != null) {
                y = yStart + (yEndOverride - yStart) * t;
            } else if (prev) {
                const horiz = Math.hypot(p.x - prev.x, p.z - prev.z);
                y -= horiz * Math.tan((slope * Math.PI) / 180);
            }
            samples.push({ x: p.x, y, z: p.z, width, roll });
            prev = { x: p.x, z: p.z };
        }
    }
    if (samples.length === 0) {
        samples.push({ x: pts[0].x, y: chute.startY, z: pts[0].z, width: chute.defaultWidth, roll: 0 });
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
        if (tangent.lengthSq() < 1e-8) tangent.set(0, 0, -1);
        tangent.normalize();

        // Build each frame from world up so banking/roll never accumulates.
        const right = new THREE.Vector3().crossVectors(tangent, worldUp);
        if (right.lengthSq() < 1e-6) {
            // Near-vertical tangent: fall back to the previous frame's right vector.
            if (prevRight) {
                right.copy(prevRight).sub(tangent.clone().multiplyScalar(prevRight.dot(tangent)));
            }
            if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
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
    } else {
        // reciprocator: spiky polyhedron
        const geo = new THREE.IcosahedronGeometry(2, 0);
        const mat = new THREE.MeshPhongMaterial({ color, flatShading: true });
        const mesh = new THREE.Mesh(geo, mat);
        group.add(mesh);
    }

    return group;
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
        group.position.copy(f.pos);
        group.position.y += 2;
        scene.add(group);

        enemies.push({
            type: cfg.type, group, fraction: cfg.fraction, frameIdx: fi,
            velocity: new THREE.Vector3(0, 0, -0.5),
            phase: Math.random() * Math.PI * 2,
            dir: 1
        });
    });
}

async function loadLevelConfig() {
    let cfg = null;
    try {
        const res = await fetch('/api/level/' + LEVEL);
        const data = await res.json();
        if (data.level) cfg = data.level.config;
    } catch (e) {}
    applyLevelConfig(cfg);
    if (!levelConfig.physics) levelConfig.physics = { ...params };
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
            lineup.innerHTML = '<div style="text-align:center;"><h1>No players!</h1><p>Please add players first.</p><a href="/players" style="padding:10px 20px;background:#00d4ff;color:#1a1a2e;border-radius:8px;text-decoration:none;">Add Players</a><br><button id="edit3dBtn" class="btn btn-warning btn-lg mt-3">Edit</button></div>';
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

        marbles.push({
            mesh, body,
            userData: { player, finished: false, dnf: false, finishTime: 0, frameIdx: startIndex, finishSide: null }
        });
    });

    marbles.forEach(m => {
        chutes.forEach(c => {
            if (!c.body) return;
            const cm = new CANNON.ContactMaterial(c.body.material, m.body.material, {
                friction: params.friction,
                restitution: params.restitution
            });
            world.addContactMaterial(cm);
        });
    });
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
    if (name) name.textContent = String(activeChat.player.username || '').toUpperCase() + ':';
    if (text) text.textContent = activeChat.text;
    bubble.style.display = 'flex';
    chatShownAt = performance.now();
}

const chatVecScratch = new THREE.Vector3();

function updateChatBubble() {
    const bubble = document.getElementById('chatBubble');
    if (!bubble || !raceStarted || raceFinished) return;
    while (activeChat && activeChat.marble.userData.finished) showNextChat();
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

window.startRace = function() {
    document.getElementById('lineupScreen').classList.add('hidden');
    document.getElementById('preRaceScreen').classList.remove('hidden');

    // Position camera for the race during pre-race
    cameraPathDistance = 0;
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
let cameraPathDistance = 0;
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

const cameraAvgScratch = new THREE.Vector3();
const cameraDesiredScratch = new THREE.Vector3();

function updateCamera() {
    if (marbles.length === 0) return;
    const avg = cameraAvgScratch;
    if (getMarbleAverage(avg) === 0) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - lastCameraTime) / 1000));
    lastCameraTime = now;
    if (raceStarted && cameraPathLength > 0) {
        const speed = Number(levelConfig.cameraPathSpeed) || 45;
        cameraPathDistance = Math.min(cameraPathLength, cameraPathDistance + speed * dt);
    }
    const desiredPos = cameraDesiredScratch;
    if (!sampleCameraPath(cameraPathDistance, desiredPos)) {
        const pc = getPreStartCam();
        desiredPos.set(pc.pos.x, pc.pos.y, pc.pos.z);
    }
    camSmoothPos.copy(desiredPos);
    if (!cameraLookInitialized) {
        camSmoothLook.copy(avg);
        cameraLookInitialized = true;
    } else {
        camSmoothLook.lerp(avg, 0.12);
    }
    camera.position.copy(camSmoothPos);
    camera.lookAt(camSmoothLook);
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
let editorEnabled = false;
const MIN_EDITOR_SPAN = 400;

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
    editorEnabled = localStorage.getItem('editorMode') === '1';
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
    finishCamSelected = false;
    activeChuteIndex = 0;
    selectedPointIndex = -1;
    setupEditorControls();
    setupEditorCanvas();
    syncChuteControls();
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
            syncChuteControls();
            fitEditorView();
            drawChuteEditor();
        });
    }
    const addBtn = document.getElementById('addChute');
    if (addBtn && !addBtn.dataset.bound) {
        addBtn.dataset.bound = '1';
        addBtn.addEventListener('click', () => {
            editorChutes.push(makeNextChute());
            activeChuteIndex = editorChutes.length - 1;
            selectedPointIndex = -1;
            syncChuteControls();
            fitEditorView();
            drawChuteEditor();
        });
    }
    const dupBtn = document.getElementById('duplicateChute');
    if (dupBtn && !dupBtn.dataset.bound) {
        dupBtn.dataset.bound = '1';
        dupBtn.addEventListener('click', () => {
            const src = editorChutes[activeChuteIndex];
            if (!src) return;
            const copy = cloneChutes([src])[0];
            copy.id = 'chute-' + (Date.now());
            copy.points = copy.points.map(p => ({ ...p, x: p.x + 40 }));
            editorChutes.push(copy);
            activeChuteIndex = editorChutes.length - 1;
            selectedPointIndex = -1;
            syncChuteControls();
            fitEditorView();
            drawChuteEditor();
        });
    }
    const delBtn = document.getElementById('deleteChute');
    if (delBtn && !delBtn.dataset.bound) {
        delBtn.dataset.bound = '1';
        delBtn.addEventListener('click', () => {
            if (editorChutes.length <= 1) { alert('A level needs at least one chute'); return; }
            editorChutes.splice(activeChuteIndex, 1);
            activeChuteIndex = Math.max(0, activeChuteIndex - 1);
            selectedPointIndex = -1;
            syncChuteControls();
            fitEditorView();
            drawChuteEditor();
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
            drawChuteEditor();
        });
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
        });
    });
    const reset = document.getElementById('resetHandles');
    if (reset && !reset.dataset.bound) {
        reset.dataset.bound = '1';
        reset.addEventListener('click', () => {
            const p = activePoint();
            if (!p) return;
            p.handleIn = null;
            p.handleOut = null;
            drawChuteEditor();
        });
    }
    const saveChute = document.getElementById('saveChute');
    if (saveChute && !saveChute.dataset.bound) {
        saveChute.dataset.bound = '1';
        saveChute.addEventListener('click', () => { saveSettings(); });
    }
    const cameraSelect = document.getElementById('cameraSelect');
    if (cameraSelect && !cameraSelect.dataset.bound) {
        cameraSelect.dataset.bound = '1';
        cameraSelect.addEventListener('change', () => {
            selectedCam = cameraSelect.value === 'preStart' ? 'preStart' : 'finish';
            selectedCamPart = 'pos';
            finishCamSelected = selectedCam === 'finish';
            preStartCamSelected = selectedCam === 'preStart';
            updateFinishCamSelectionUI();
            syncFinishCam();
            drawChuteEditor();
        });
    }
    const delPoint = document.getElementById('deletePoint');
    if (delPoint && !delPoint.dataset.bound) {
        delPoint.dataset.bound = '1';
        delPoint.addEventListener('click', () => {
            const chute = editorChutes[activeChuteIndex];
            if (!chute) return;
            if (selectedPointIndex < 0) selectedPointIndex = chute.points.length - 1;
            if (selectedPointIndex < 0) return;
            if (chute.points.length <= 2) { alert('A chute needs at least two points'); return; }
            chute.points.splice(selectedPointIndex, 1);
            selectedPointIndex = -1;
            refreshPointEditor();
            drawChuteEditor();
        });
    }
    const pathMode = document.getElementById('cameraPathMode');
    if (pathMode && !pathMode.dataset.bound) {
        pathMode.dataset.bound = '1';
        pathMode.addEventListener('change', () => {
            selectedCameraPathIndex = -1;
            refreshCameraPathUI();
            drawChuteEditor();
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
            rebuildCameraPath();
            drawChuteEditor();
        });
    }
    const clearPath = document.getElementById('clearCameraPath');
    if (clearPath && !clearPath.dataset.bound) {
        clearPath.dataset.bound = '1';
        clearPath.addEventListener('click', () => {
            getCameraPathPoints().length = 0;
            selectedCameraPathIndex = -1;
            rebuildCameraPath();
            refreshCameraPathUI();
            drawChuteEditor();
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
            }
            return;
        }
        const cam = getSelectedCam();
        const part = selectedCamPart === 'look' ? 'look' : 'pos';
        cam[part].y = Number(fcHeight.value) || 0;
        syncFinishCam();
        drawChuteEditor();
    });
}

function activePoint() {
    const chute = editorChutes[activeChuteIndex];
    if (!chute || selectedPointIndex < 0) return null;
    return chute.points[selectedPointIndex] || null;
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
}

function setupEditorCanvas() {
    const canvas = document.getElementById('chuteCanvas');
    if (!canvas || canvas.dataset.bound) return;
    canvas.dataset.bound = '1';
    canvas.addEventListener('mousedown', onEditorMouseDown);
    canvas.addEventListener('mousemove', onEditorMouseMove);
    window.addEventListener('mouseup', () => { dragState = null; });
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
            pathPts.push({ x: world.x, y: last ? last.y : 150, z: world.z });
            selectedCameraPathIndex = pathPts.length - 1;
            dragState = { type: 'camPathPoint', index: selectedCameraPathIndex, offsetX: 0, offsetZ: 0 };
        }
        refreshCameraPathUI();
        rebuildCameraPath();
        drawChuteEditor();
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
        updateFinishCamSelectionUI();
        dragState = { type: 'preStartCam' };
        drawChuteEditor();
        return;
    }
    if (Math.hypot(lookPt2.x - cx, lookPt2.y - cy) < 12) {
        preStartCamSelected = true;
        finishCamSelected = false;
        selectedCam = 'preStart';
        selectedCamPart = 'look';
        const camSelB = document.getElementById('cameraSelect');
        if (camSelB) camSelB.value = 'preStart';
        updateFinishCamSelectionUI();
        dragState = { type: 'preStartLook' };
        drawChuteEditor();
        return;
    }
    if (Math.hypot(camPt.x - cx, camPt.y - cy) < 12) {
        finishCamSelected = true;
        preStartCamSelected = false;
        selectedCam = 'finish';
        selectedCamPart = 'pos';
        const camSelC = document.getElementById('cameraSelect');
        if (camSelC) camSelC.value = 'finish';
        updateFinishCamSelectionUI();
        dragState = { type: 'finishCam' };
        drawChuteEditor();
        return;
    }
    if (Math.hypot(lookPt.x - cx, lookPt.y - cy) < 12) {
        finishCamSelected = true;
        preStartCamSelected = false;
        selectedCam = 'finish';
        selectedCamPart = 'look';
        const camSelD = document.getElementById('cameraSelect');
        if (camSelD) camSelD.value = 'finish';
        updateFinishCamSelectionUI();
        dragState = { type: 'finishLook' };
        drawChuteEditor();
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
        refreshPointEditor();
        drawChuteEditor();
        return;
    }
    const world = canvasToWorld(cx, cy);
    chute.points.push({ x: world.x, y: null, z: world.z, handleIn: null, handleOut: null, width: null, slope: null, roll: null });
    selectedPointIndex = chute.points.length - 1;
    dragState = { type: 'point', offsetX: 0, offsetZ: 0 };
    refreshPointEditor();
    drawChuteEditor();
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
            rebuildCameraPath();
            refreshCameraPathUI();
            drawChuteEditor();
        }
        return;
    }
    const idx = closestPointIndex(chute, cx, cy);
    if (idx < 0) return;
    if (chute.points.length <= 2) { alert('A chute needs at least two points'); return; }
    chute.points.splice(idx, 1);
    if (selectedPointIndex === idx) selectedPointIndex = -1;
    else if (selectedPointIndex > idx) selectedPointIndex--;
    refreshPointEditor();
    drawChuteEditor();
}

async function saveSettings() {
    try {
        const config = {
            ...levelConfig,
            physics: { ...params },
            chutes: editorEnabled ? cloneChutes(editorChutes) : levelConfig.chutes
        };
        const res = await fetch('/api/level/' + LEVEL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ config })
        });
        if (!res.ok) throw new Error('save failed');
        applyLevelConfig(config);
        applyPhysics();
        if (!raceStarted) {
            marbles.forEach(m => { scene.remove(m.mesh); world.removeBody(m.body); });
            marbles = [];
            buildChutes();
            createEnemies();
            createMarbles();
        }
        alert('Settings saved');
    } catch (e) {
        alert('Failed to save');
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
let edit3dSelection = null;
let edit3dDrag = null;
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

function edit3dSelectionCoords(sel) {
    if (!sel) return null;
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
    const cam = sel.cam === 'preStart' ? getPreStartCam() : getFinishCam();
    const v = cam[sel.part];
    return { x: v.x, y: v.y, z: v.z };
}

function edit3dSelectionPos(sel) {
    const c = edit3dSelectionCoords(sel);
    return c ? new THREE.Vector3(c.x, c.y, c.z) : null;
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

function addEdit3DCameraGizmo(camKey, cam, color) {
    const pos = new THREE.Vector3(cam.pos.x, cam.pos.y, cam.pos.z);
    const look = new THREE.Vector3(cam.look.x, cam.look.y, cam.look.z);
    const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([pos, look]),
        new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.75 })
    );
    line.renderOrder = 999;
    edit3dRoot.add(line);
    addEdit3DMarker(pos, color, { type: 'camPos', cam: camKey, part: 'pos' }, 6);
    addEdit3DMarker(look, color, { type: 'camLook', cam: camKey, part: 'look' }, 4);
}

function buildEdit3DOverlay() {
    clearEdit3DOverlay();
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
            edit3dRoot.add(line);
        }
        chute.points.forEach((p, i) => {
            addEdit3DMarker(edit3dPointPos(chute, i), chute.color || '#6b46c1', { type: 'point', chuteIndex: ci, pointIndex: i }, 4);
        });
    });
    const pathPoints = getCameraPathPoints();
    if (pathPoints.length > 1) {
        const curve = makeCameraPathCurve(pathPoints.map(p => new THREE.Vector3(p.x, p.y, p.z)));
        const samples = curve.getSpacedPoints(Math.max(40, pathPoints.length * 20));
        const line = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(samples),
            new THREE.LineBasicMaterial({ color: 0x00e5ff, depthTest: false, transparent: true, opacity: 0.9 })
        );
        line.renderOrder = 998;
        edit3dRoot.add(line);
    }
    pathPoints.forEach((p, i) => {
        addEdit3DMarker(new THREE.Vector3(p.x, p.y, p.z), 0x00e5ff, { type: 'camPath', index: i }, 5);
    });
    editorEnemies.forEach(en => {
        const pos = edit3dEnemyPos(en.fraction);
        const color = en.type === 'orbiter' ? 0xff4d4d : en.type === 'reciprocator' ? 0xffa94d : 0xda77f2;
        if (pos) addEdit3DMarker(pos, color, { type: 'enemy' }, 5, false);
    });
    addEdit3DCameraGizmo('preStart', getPreStartCam(), 0x51cf66);
    addEdit3DCameraGizmo('finish', getFinishCam(), 0xffd166);
    updateEdit3DMarkerScale();
}

function edit3dEnemyPos(fraction) {
    if (!frames.length) return null;
    const fi = Math.min(frames.length - 1, Math.max(0, Math.floor(PATH_STEPS * fraction)));
    const f = frames[fi];
    if (!f) return null;
    return f.pos.clone().add(new THREE.Vector3(0, 2, 0));
}

function updateEdit3DGizmo() {
    if (edit3dGizmo) {
        disposeEdit3DObject(edit3dGizmo);
        scene.remove(edit3dGizmo);
        edit3dGizmo = null;
    }
    if (!edit3dSelection) return;
    const pos = edit3dSelectionPos(edit3dSelection);
    if (!pos) return;
    const group = new THREE.Group();
    group.position.copy(pos);
    const axes = [
        { key: 'x', dir: new THREE.Vector3(1, 0, 0), color: 0xff6b6b },
        { key: 'y', dir: new THREE.Vector3(0, 1, 0), color: 0x51cf66 },
        { key: 'z', dir: new THREE.Vector3(0, 0, 1), color: 0x4dabf7 }
    ];
    axes.forEach(a => {
        const arrow = new THREE.ArrowHelper(a.dir, new THREE.Vector3(), 45, a.color, 12, 6);
        arrow.line.userData.axis = a.key;
        arrow.cone.userData.axis = a.key;
        arrow.line.material.depthTest = false;
        arrow.cone.material.depthTest = false;
        arrow.line.renderOrder = 1001;
        arrow.cone.renderOrder = 1001;
        group.add(arrow);
    });
    group.scale.setScalar(Math.max(0.6, edit3dDistance / 500));
    edit3dGizmo = group;
    scene.add(group);
}

function updateEdit3DMarkerScale() {
    const s = Math.max(1, edit3dDistance / 500);
    edit3dPickables.forEach(m => m.scale.setScalar(s));
}

function syncEdit3DChuteControls() {
    const select = document.getElementById('edit3dChuteSelect');
    if (!select) return;
    if (activeChuteIndex >= editorChutes.length) activeChuteIndex = Math.max(0, editorChutes.length - 1);
    select.innerHTML = '';
    editorChutes.forEach((c, i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = 'Chute ' + (i + 1);
        select.appendChild(opt);
    });
    select.value = String(activeChuteIndex);
}

function renderEdit3DEnemyList() {
    const list = document.getElementById('edit3dEnemyList');
    if (!list) return;
    list.innerHTML = '';
    if (!editorEnemies.length) {
        const empty = document.createElement('div');
        empty.style.cssText = 'color:#888;font-size:11px;';
        empty.textContent = 'No enemies';
        list.appendChild(empty);
        return;
    }
    editorEnemies.forEach((en, i) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:4px;margin-bottom:3px;';
        const typeSel = document.createElement('select');
        typeSel.className = 'form-select form-select-sm';
        typeSel.style.width = '110px';
        ENEMY_TYPES.forEach(type => {
            const opt = document.createElement('option');
            opt.value = type;
            opt.textContent = type === 'zigzag' ? 'Zig-Zag' : type.charAt(0).toUpperCase() + type.slice(1);
            typeSel.appendChild(opt);
        });
        typeSel.value = en.type;
        typeSel.addEventListener('change', () => {
            en.type = typeSel.value;
            refreshEdit3DEnemies();
        });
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
        del.title = 'Remove enemy';
        del.textContent = '✕';
        del.addEventListener('click', () => {
            editorEnemies.splice(i, 1);
            renderEdit3DEnemyList();
            refreshEdit3DEnemies();
        });
        row.append(typeSel, frac, del);
        list.appendChild(row);
    });
}

function refreshEdit3DEnemies() {
    levelConfig.enemies = normalizeEnemyConfig(editorEnemies);
    createEnemies();
    buildEdit3DOverlay();
    updateEdit3DGizmo();
}

function applyEditorChutes() {
    levelConfig.chutes = cloneChutes(editorChutes);
    buildChutes();
    levelConfig.enemies = normalizeEnemyConfig(editorEnemies);
    createEnemies();
    syncEdit3DChuteControls();
    renderEdit3DEnemyList();
    buildEdit3DOverlay();
    updateEdit3DGizmo();
}

function setupEdit3DEditorControls() {
    const select = document.getElementById('edit3dChuteSelect');
    if (select && !select.dataset.bound) {
        select.dataset.bound = '1';
        select.addEventListener('change', () => {
            activeChuteIndex = Number(select.value) || 0;
            selectedPointIndex = -1;
            edit3dSelection = null;
            updateEdit3DGizmo();
        });
    }
    const addChute = document.getElementById('edit3dAddChute');
    if (addChute && !addChute.dataset.bound) {
        addChute.dataset.bound = '1';
        addChute.addEventListener('click', () => {
            editorChutes.push(makeNextChute());
            activeChuteIndex = editorChutes.length - 1;
            selectedPointIndex = -1;
            applyEditorChutes();
        });
    }
    const delChute = document.getElementById('edit3dDeleteChute');
    if (delChute && !delChute.dataset.bound) {
        delChute.dataset.bound = '1';
        delChute.addEventListener('click', () => {
            if (editorChutes.length <= 1) { alert('A level needs at least one chute'); return; }
            editorChutes.splice(activeChuteIndex, 1);
            activeChuteIndex = Math.max(0, activeChuteIndex - 1);
            selectedPointIndex = -1;
            edit3dSelection = null;
            applyEditorChutes();
        });
    }
    const addCamPath = document.getElementById('edit3dAddCamPath');
    if (addCamPath && !addCamPath.dataset.bound) {
        addCamPath.dataset.bound = '1';
        addCamPath.addEventListener('click', () => {
            const pathPts = getCameraPathPoints();
            pathPts.push({ x: edit3dTarget.x, y: edit3dTarget.y, z: edit3dTarget.z });
            selectedCameraPathIndex = pathPts.length - 1;
            edit3dSelection = { type: 'camPath', index: selectedCameraPathIndex };
            rebuildCameraPath();
            buildEdit3DOverlay();
            updateEdit3DGizmo();
        });
    }
    const delCamPath = document.getElementById('edit3dDeleteCamPath');
    if (delCamPath && !delCamPath.dataset.bound) {
        delCamPath.dataset.bound = '1';
        delCamPath.addEventListener('click', () => {
            if (!edit3dSelection || edit3dSelection.type !== 'camPath') { alert('Select a camera path point first'); return; }
            getCameraPathPoints().splice(edit3dSelection.index, 1);
            edit3dSelection = null;
            selectedCameraPathIndex = -1;
            rebuildCameraPath();
            buildEdit3DOverlay();
            updateEdit3DGizmo();
        });
    }
    const camPathSpeed = document.getElementById('edit3dCamPathSpeed');
    if (camPathSpeed && !camPathSpeed.dataset.bound) {
        camPathSpeed.dataset.bound = '1';
        camPathSpeed.value = levelConfig.cameraPathSpeed;
        camPathSpeed.addEventListener('change', () => {
            const v = Number(camPathSpeed.value);
            levelConfig.cameraPathSpeed = isFinite(v) && v > 0 ? v : 45;
        });
    }
    const addEnemy = document.getElementById('edit3dAddEnemy');
    if (addEnemy && !addEnemy.dataset.bound) {
        addEnemy.dataset.bound = '1';
        addEnemy.addEventListener('click', () => {
            const typeSel = document.getElementById('edit3dEnemyType');
            const type = typeSel && ENEMY_TYPES.includes(typeSel.value) ? typeSel.value : 'orbiter';
            const fraction = 0.15 + Math.random() * 0.7;
            editorEnemies.push({ type, fraction });
            renderEdit3DEnemyList();
            refreshEdit3DEnemies();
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
    if (sel.type === 'camPath') {
        const p = getCameraPathPoints()[sel.index];
        if (p) p[axis] = value;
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
    if (gizmoHits.length > 0 && edit3dSelection) {
        const axis = gizmoHits[0].object.userData.axis;
        const origin = edit3dSelectionPos(edit3dSelection);
        const dir = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
        const base = edit3dSelectionCoords(edit3dSelection);
        edit3dDrag = {
            sel: edit3dSelection,
            axis,
            origin,
            dir,
            startT: edit3dClosestT(rc.ray, origin, dir),
            base
        };
        if (event.target.setPointerCapture) event.target.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
    }
    const markerHits = rc.intersectObjects(edit3dPickables, false);
    if (markerHits.length > 0) {
        edit3dSelection = { ...markerHits[0].object.userData };
        if (edit3dSelection.type === 'point') {
            activeChuteIndex = edit3dSelection.chuteIndex;
            selectedPointIndex = edit3dSelection.pointIndex;
            syncEdit3DChuteControls();
        }
        updateEdit3DGizmo();
    } else {
        edit3dSelection = null;
        updateEdit3DGizmo();
    }
}

function onEdit3DPointerMove(event) {
    if (!edit3d) return;
    if (edit3dDrag) {
        const rc = edit3dRaycaster(event);
        const t = edit3dClosestT(rc.ray, edit3dDrag.origin, edit3dDrag.dir);
        const value = edit3dDrag.base[edit3dDrag.axis] + (t - edit3dDrag.startT);
        edit3dApplyCoord(edit3dDrag.sel, edit3dDrag.axis, value);
        buildEdit3DOverlay();
        updateEdit3DGizmo();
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

function onEdit3DPointerUp() {
    const dragged = edit3dDrag;
    edit3dDrag = null;
    edit3dPan = null;
    edit3dOrbit = null;
    if (dragged && dragged.sel && dragged.sel.type === 'point') {
        levelConfig.chutes = cloneChutes(editorChutes);
        buildChutes();
    }
    if (dragged && dragged.sel && dragged.sel.type === 'camPath') rebuildCameraPath();
}

function onEdit3DWheel(event) {
    if (!edit3d) return;
    event.preventDefault();
    edit3dDistance = Math.max(60, Math.min(6000, edit3dDistance * Math.exp(event.deltaY * 0.001)));
}

async function persist3DEditor() {
    levelConfig.chutes = cloneChutes(editorChutes);
    levelConfig.enemies = normalizeEnemyConfig(editorEnemies);
    const config = { ...levelConfig, physics: { ...params }, chutes: cloneChutes(editorChutes), enemies: levelConfig.enemies };
    const res = await fetch('/api/level/' + LEVEL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config })
    });
    if (!res.ok) throw new Error('save failed');
    applyLevelConfig(config);
    buildChutes();
    createEnemies();
}

async function enter3DEdit() {
    if (edit3d) return;
    edit3d = true;
    editorChutes = cloneChutes(levelConfig.chutes);
    editorEnemies = normalizeEnemyConfig(levelConfig.enemies || []);
    setupEdit3DEditorControls();
    syncEdit3DChuteControls();
    renderEdit3DEnemyList();
    document.getElementById('lineupScreen').classList.add('hidden');
    document.getElementById('leaderboardScreen').classList.add('hidden');
    document.getElementById('preRaceScreen').classList.add('hidden');
    document.getElementById('edit3dUI').style.display = 'block';
    const rp = document.getElementById('rightPanel');
    if (rp) rp.style.display = 'none';
    const ev = document.getElementById('eventViewer');
    if (ev) ev.style.display = 'none';
    const pc = document.getElementById('physicsControls');
    if (pc) pc.style.display = 'none';
    const controls = document.getElementById('controls');
    if (controls) controls.style.display = 'none';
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
    edit3dDrag = null;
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
}

async function exit3DEdit() {
    if (!edit3d) return;
    let failed = false;
    try { await persist3DEditor(); } catch (e) { failed = true; }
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
    edit3dDrag = null;
    edit3dPan = null;
    edit3dOrbit = null;
    document.getElementById('edit3dUI').style.display = 'none';
    const pc = document.getElementById('physicsControls');
    if (pc) pc.style.display = '';
    const controls = document.getElementById('controls');
    if (controls) controls.style.display = '';
    camera.far = 20000;
    camera.updateProjectionMatrix();
    resetToPregame();
    if (editorEnabled) {
        syncChuteControls();
        syncFinishCam();
        drawChuteEditor();
    }
    if (failed) alert('Failed to save 3D edits');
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

        // Update enemies
        enemies.forEach(en => {
            const baseFi = Math.floor(PATH_STEPS * (en.fraction || 0.5));
            const baseF = frames[baseFi];
            en.phase += 0.05;

            if (en.type === 'orbiter') {
                // Orbit around the chute tube (perpendicular to tangent)
                const r = 8;
                en.group.position.copy(baseF.pos);
                en.group.position.addScaledVector(baseF.right, Math.cos(en.phase) * r);
                en.group.position.addScaledVector(baseF.up, Math.sin(en.phase) * r);
                en.group.position.y -= 4;
            } else if (en.type === 'reciprocator') {
                // Bob down into the tube
                const bob = Math.abs(Math.sin(en.phase * 1.5)) * 18;
                en.group.position.copy(baseF.pos);
                en.group.position.y = baseF.pos.y + 2 - bob;
            } else {
                // Zig-zag: move, pause, move, pause x3, then rotate for show
                const cycle = en.phase % (Math.PI * 4);
                const step = Math.floor(cycle / (Math.PI / 2));
                if (step < 6) {
                    const moving = (step % 2 === 0);
                    const amt = moving ? Math.sin(en.phase * 6) * 6 : 0;
                    en.group.position.copy(baseF.pos);
                    en.group.position.x += amt;
                    en.group.position.y = baseF.pos.y - 4;
                } else {
                    en.group.rotation.y += 0.1;
                    en.group.position.copy(baseF.pos);
                    en.group.position.y = baseF.pos.y + 2;
                }
            }
        });

        marbles.forEach(m => {
            if (m.userData.finished) return;

            m.mesh.position.set(m.body.position.x, m.body.position.y, m.body.position.z);
            m.mesh.quaternion.set(m.body.quaternion.x, m.body.quaternion.y, m.body.quaternion.z, m.body.quaternion.w);
            const sp = nameSprites.get(m);
            if (sp) sp.position.copy(m.mesh.position).add(new THREE.Vector3(0, MARBLE_R + 1.5, 0));

            const fi = nearestFrameIndex(m.mesh.position, m.userData.frameIdx);
            m.userData.frameIdx = fi;

            // Splat if hits an enemy
            for (const en of enemies) {
                if (en.group.position.distanceTo(m.mesh.position) < 3) {
                    const label = en.type === 'orbiter' ? 'Orbiter' : en.type === 'zigzag' ? 'Zig-Zag' : 'Reciprocater';
                    logEvent(`${label} killed ${m.userData.player.username}`);
                    splatMarble(m, 'killed by ' + label);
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

        const nearFinish = marbles.some(m => !m.userData.finished && (m.userData.frameIdx || 0) >= PATH_STEPS * 0.9);
        if (nearFinish && !finishCamTriggered) {
            finishCamTriggered = true;
            const fc = (levelConfig && levelConfig.finishCamera) || { pos: { x: 0, y: 200, z: 120 }, look: { x: 0, y: 90, z: 0 } };
            const finishPos = new THREE.Vector3(fc.pos.x, fc.pos.y, fc.pos.z);
            const finishLook = new THREE.Vector3();
            if (getMarbleAverage(finishLook) === 0) finishLook.set(fc.look.x, fc.look.y, fc.look.z);
            camSmoothPos.copy(finishPos);
            camSmoothLook.copy(finishLook);
            camera.position.copy(finishPos);
            camera.lookAt(finishLook);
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
    cameraLookInitialized = false;
    lastCameraTime = performance.now();
    finishCamTransitioning = false;
    finishCamTriggered = false;
    const pc2 = (levelConfig && levelConfig.preStartCamera) || { pos: { x: 0, y: 220, z: 120 }, look: { x: 0, y: 90, z: 0 } };
    camera.position.set(pc2.pos.x, pc2.pos.y, pc2.pos.z);
    camera.lookAt(pc2.look.x, pc2.look.y, pc2.look.z);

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

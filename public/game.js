import * as THREE from 'https://unpkg.com/three@0.170.0/build/three.module.js';
import { OrbitControls } from 'https://unpkg.com/three@0.170.0/examples/jsm/controls/OrbitControls.js';

let scene, camera, renderer, controls;
let players = [];
let marbles = [];
let chute;
let raceStarted = false;
let raceFinished = false;
let finishTime = 0;
let finishedPlayers = [];

function init() {
    const canvas = document.getElementById('canvas');
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87CEEB);
    
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 30, 50);
    
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enabled = false;
    
    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(50, 100, 50);
    directionalLight.castShadow = true;
    scene.add(directionalLight);
    
    // Create chute
    createChute();
    
    // Setup event listeners
    document.getElementById('saveConfigBtn').addEventListener('click', saveConfig);
    document.getElementById('fetchPlayersBtn').addEventListener('click', fetchPlayers);
    document.getElementById('startRaceBtn').addEventListener('click', startRace);
    document.getElementById('restartBtn').addEventListener('click', restart);
    
    // Start with config screen
    checkConfig();
    
    animate();
}

function createChute() {
    // Simple curved chute
    const points = [];
    for (let i = 0; i < 20; i++) {
        const t = i / 19;
        const x = Math.sin(t * Math.PI * 3) * 10;
        const y = (1 - t) * 40; // Going down
        const z = -t * 100;
        points.push(new THREE.Vector3(x, y, z));
    }
    
    const curve = new THREE.CatmullRomCurve3(points);
    
    // Create halfpipe geometry
    const tubeGeometry = new THREE.TubeGeometry(curve, 100, 2, 8, false);
    const tubeMaterial = new THREE.MeshPhongMaterial({ 
        color: 0x8B4513,
        side: THREE.DoubleSide 
    });
    chute = new THREE.Mesh(tubeGeometry, tubeMaterial);
    chute.receiveShadow = true;
    scene.add(chute);
    
    // Create finish line
    const finishGeometry = new THREE.PlaneGeometry(10, 10);
    const finishMaterial = new THREE.MeshPhongMaterial({ color: 0x00ff00 });
    const finishLine = new THREE.Mesh(finishGeometry, finishMaterial);
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.position.copy(points[points.length - 1]);
    finishLine.position.y += 0.1;
    scene.add(finishLine);
}

async function checkConfig() {
    try {
        const res = await fetch('/api/config');
        const data = await res.json();
        
        if (!localStorage.getItem('youtubeApiKey') && !data.hasApiKey) {
            document.getElementById('configScreen').classList.remove('d-none');
        } else {
            document.getElementById('configScreen').classList.add('d-none');
            document.getElementById('playerConfigScreen').classList.remove('d-none');
        }
    } catch (e) {
        document.getElementById('configScreen').classList.remove('d-none');
    }
}

async function saveConfig() {
    const apiKey = document.getElementById('apiKey').value;
    localStorage.setItem('youtubeApiKey', apiKey);
    
    try {
        await fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey })
        });
    } catch (e) {
        // Continue anyway
    }
    
    document.getElementById('configScreen').classList.add('d-none');
    document.getElementById('playerConfigScreen').classList.remove('d-none');
}

async function fetchPlayers() {
    const urlsText = document.getElementById('playerUrls').value;
    const urls = urlsText.split('\n').filter(u => u.trim());
    
    if (urls.length === 0) {
        alert('Please enter at least one URL');
        return;
    }
    
    try {
        const res = await fetch('/api/players', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ urls })
        });
        
        const data = await res.json();
        players = data.players || [];
        
        if (players.length === 0) {
            alert('No players found');
            return;
        }
        
        showLineup();
    } catch (e) {
        alert('Failed to fetch players');
    }
};

function showLineup() {
    document.getElementById('playerConfigScreen').classList.add('d-none');
    document.getElementById('lineupScreen').classList.remove('d-none');
    
    const playerList = document.getElementById('playerList');
    playerList.innerHTML = '';
    
    players.forEach(player => {
        const card = document.createElement('div');
        card.className = 'card text-center';
        card.style.width = '150px';
        card.innerHTML = `
            <img src="${player.avatar_url}" alt="${player.username}" class="card-img-top rounded-circle p-2">
            <div class="card-body p-2">${player.username}</div>
        `;
        playerList.appendChild(card);
    });
    
    createMarbles();
}

function createMarbles() {
    players.forEach((player, i) => {
        const geometry = new THREE.SphereGeometry(0.5, 32, 32);
        const material = new THREE.MeshPhongMaterial({ 
            color: new THREE.Color().setHSL(i / players.length, 0.7, 0.5)
        });
        const marble = new THREE.Mesh(geometry, material);
        
        // Position at start
        marble.position.set((i - players.length/2) * 2, 40, 0);
        marble.castShadow = true;
        marble.userData = { player, finished: false, finishTime: 0 };
        
        scene.add(marble);
        marbles.push(marble);
    });
}

function startRace() {
    document.getElementById('lineupScreen').classList.add('d-none');
    document.getElementById('preRaceScreen').classList.remove('d-none');
    
    controls.enabled = true;
    
    setTimeout(() => {
        document.getElementById('preRaceScreen').classList.add('d-none');
        raceStarted = true;
        finishTime = Date.now();
        startRacePhysics();
    }, 2000);
};

function startRacePhysics() {
    // Simple physics - marbles roll down
    marbles.forEach((marble, i) => {
        marble.userData.velocity = new THREE.Vector3(
            (Math.random() - 0.5) * 0.5,
            0,
            0.1 + Math.random() * 0.1
        );
    });
}

function animate() {
    requestAnimationFrame(animate);
    
    if (raceStarted && !raceFinished) {
        marbles.forEach(marble => {
            if (marble.userData.finished) return;
            
            // Apply gravity and move
            marble.userData.velocity.y -= 0.01;
            marble.position.add(marble.userData.velocity);
            marble.userData.velocity.multiplyScalar(0.98);
            
            // Check if finished (reached near end)
            if (marble.position.z < -90) {
                marble.userData.finished = true;
                marble.userData.finishTime = Date.now() - finishTime;
                
                if (finishedPlayers.length === 0) {
                    finishTime = Date.now();
                }
                
                finishedPlayers.push(marble.userData);
                
                // Check if we should start scoring timer (5 seconds of silence)
                setTimeout(() => {
                    if (Date.now() - finishTime > 5000 && !raceFinished) {
                        endRace();
                    }
                }, 5000);
            }
        });
    }
    
    controls.update();
    renderer.render(scene, camera);
}

function endRace() {
    raceFinished = true;
    
    // Sort by finish time
    finishedPlayers.sort((a, b) => a.finishTime - b.finishTime);
    
    showLeaderboard();
}

function showLeaderboard() {
    document.getElementById('leaderboardScreen').classList.remove('d-none');
    
    const leaderboard = document.getElementById('leaderboard');
    leaderboard.innerHTML = '';
    
    finishedPlayers.forEach((fp, i) => {
        const item = document.createElement('div');
        item.className = 'list-group-item d-flex justify-content-between align-items-center bg-dark text-light';
        item.innerHTML = `
            <span>${i + 1}. ${fp.player.username}</span>
            <span>${(fp.finishTime / 1000).toFixed(2)}s</span>
        `;
        leaderboard.appendChild(item);
    });
}

function restart() {
    location.reload();
};

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

init();

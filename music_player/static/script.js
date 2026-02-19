// --- STATE MANAGEMENT ---
let db;
let currentTracks = [];
let currentIndex = 0;
let isPlaying = false;
let currentMode = 'audio'; // 'audio' or 'video'
let repeatMode = 'none'; // 'none', 'one', 'all'
let currentLibraryTab = 'library';

// --- DOM ELEMENTS ---
const views = {
    home: document.getElementById('homeView'),
    library: document.getElementById('libraryView'),
    settings: document.getElementById('settingsView')
};
const fullPlayer = document.getElementById('fullPlayer');
const miniPlayer = document.getElementById('miniPlayer');
const audioElement = document.getElementById('audioElement');
const videoElement = document.getElementById('videoPlayer');
const progressBar = document.getElementById('progressBar');
const currentTimeEl = document.getElementById('currentTime');
const totalTimeEl = document.getElementById('totalTime');
const trackList = document.getElementById('trackList');

// --- INITIALIZATION ---
window.addEventListener('DOMContentLoaded', async () => {
    await initDB();
    setupEventListeners();
    showHome();
    loadQuickPicks(); // Should verify quick picks are clickable
});

async function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("MusicPlayerDB", 2);

        request.onupgradeneeded = function(event) {
            db = event.target.result;
            if (!db.objectStoreNames.contains("tracks")) {
                db.createObjectStore("tracks", { keyPath: "id" });
            }
            if (!db.objectStoreNames.contains("favorites")) {
                db.createObjectStore("favorites", { keyPath: "id" });
            }
        };

        request.onsuccess = function(event) {
            db = event.target.result;
            console.log("DB Initialized");
            resolve(db);
        };

        request.onerror = function(event) {
            console.error("DB Error", event);
            reject(event);
        };
    });
}

function setupEventListeners() {
    // Search
    document.getElementById('homeSearchBtn').onclick = () => performSearch(document.getElementById('homeSearchInput').value);
    document.getElementById('homeSearchInput').onkeypress = (e) => { if(e.key === 'Enter') performSearch(e.target.value) };

    document.getElementById('libSearchInput').oninput = (e) => filterLibrary(e.target.value);

    // Audio Events
    audioElement.addEventListener('timeupdate', updateProgress);
    audioElement.addEventListener('ended', playNext);
    audioElement.addEventListener('loadedmetadata', () => {
        totalTimeEl.textContent = formatTime(audioElement.duration);
        progressBar.max = audioElement.duration;
    });

    videoElement.addEventListener('timeupdate', updateProgress);
    videoElement.addEventListener('ended', playNext);
    videoElement.addEventListener('loadedmetadata', () => {
        totalTimeEl.textContent = formatTime(videoElement.duration);
        progressBar.max = videoElement.duration;
    });

    // Seek
    progressBar.addEventListener('input', (e) => {
        const time = e.target.value;
        if (currentMode === 'audio') audioElement.currentTime = time;
        else videoElement.currentTime = time;
    });
}

// --- NAVIGATION ---
function hideAllViews() {
    Object.values(views).forEach(v => v.classList.add('hidden'));
}

window.showHome = function() {
    hideAllViews();
    views.home.classList.remove('hidden');
    highlightNav(0);
}

window.showLibrary = function(fromSearch = false) {
    hideAllViews();
    views.library.classList.remove('hidden');
    highlightNav(1);
    if (!fromSearch) {
        loadLibraryTracks();
    }
}

window.showSettings = function() {
    hideAllViews();
    views.settings.classList.remove('hidden');
    highlightNav(2);
}

function highlightNav(index) {
    const btns = document.querySelectorAll('.bottom-0 button');
    btns.forEach((b, i) => {
        if (i === index) b.classList.add('text-primary');
        else b.classList.remove('text-primary');
    });
}

window.openPlayer = function() {
    fullPlayer.classList.remove('translate-y-full');
}

window.closePlayer = function() {
    fullPlayer.classList.add('translate-y-full');
}

// --- SEARCH & LIBRARY ---
window.performSearch = async function(query) {
    if (!query) return;

    showLibrary(true);
    document.getElementById('loading').classList.remove('hidden');
    trackList.innerHTML = '';

    try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const results = await res.json();

        currentTracks = results; // Update playlist context
        renderTrackList(results, 'search');
    } catch (e) {
        console.error(e);
        trackList.innerHTML = '<div class="text-error text-center">Search failed</div>';
    } finally {
        document.getElementById('loading').classList.add('hidden');
    }
}

window.switchLibraryTab = function(tab) {
    currentLibraryTab = tab;

    // Update UI tabs
    ['Library', 'Favorites', 'Downloads'].forEach(t => {
        const el = document.getElementById('tab' + t);
        if (t.toLowerCase() === tab) {
            el.classList.add('border-primary', 'text-primary');
            el.classList.remove('border-transparent');
        } else {
            el.classList.remove('border-primary', 'text-primary');
            el.classList.add('border-transparent');
        }
    });

    loadLibraryTracks();
}

async function loadLibraryTracks() {
    trackList.innerHTML = '';
    let tracks = [];

    const tx = db.transaction(['tracks', 'favorites'], 'readonly');

    if (currentLibraryTab === 'library' || currentLibraryTab === 'downloads') {
        // For simplicity, we treat Library and Downloads as mostly the same (offline tracks)
        // But strictly, library could include metadata only if we synced.
        // Here we just pull from 'tracks' store which has blobs.
        const store = tx.objectStore('tracks');
        const req = store.getAll();
        req.onsuccess = () => {
            tracks = req.result;
            currentTracks = tracks;
            renderTrackList(tracks, 'library');
        };
    } else if (currentLibraryTab === 'favorites') {
        const store = tx.objectStore('favorites');
        const req = store.getAll();
        req.onsuccess = () => {
            tracks = req.result;
            currentTracks = tracks; // Playlist is favorites
            renderTrackList(tracks, 'favorites');
        };
    }
}

function renderTrackList(tracks, context) {
    trackList.innerHTML = '';
    if (tracks.length === 0) {
        trackList.innerHTML = '<div class="text-gray-500 text-center mt-10">No tracks found</div>';
        return;
    }

    tracks.forEach((track, index) => {
        const div = document.createElement('div');
        div.className = 'flex items-center gap-3 p-2 bg-surface rounded-lg hover:bg-white/5 transition';
        div.onclick = (e) => {
            // Prevent click if button was clicked
            if (e.target.closest('button')) return;
            playTrackAtIndex(index);
        };

        const thumb = track.thumbnail || 'https://via.placeholder.com/50';

        // Action Buttons based on context
        let actionBtns = '';
        if (context === 'search') {
            actionBtns = `
                <button onclick="downloadTrack('${track.id}', this)" class="p-2 text-primary">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                </button>
            `;
        } else if (context === 'library') {
             actionBtns = `
                <button onclick="deleteTrack('${track.id}')" class="p-2 text-error">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                </button>
            `;
        }

        div.innerHTML = `
            <img src="${thumb}" class="w-12 h-12 rounded object-cover bg-gray-800">
            <div class="flex-1 min-w-0">
                <div class="font-bold truncate text-sm">${track.title}</div>
                <div class="text-xs text-gray-400 truncate">${track.uploader || 'Unknown'}</div>
            </div>
            ${actionBtns}
            <button onclick="toggleFavorite('${track.id}')" class="p-2 text-gray-400 hover:text-red-500">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg>
            </button>
        `;
        trackList.appendChild(div);
    });
}

// --- PLAYBACK LOGIC ---
window.playTrackAtIndex = function(index) {
    currentIndex = index;
    const track = currentTracks[index];
    playTrack(track);
}

async function playTrack(track) {
    // Update UI
    document.getElementById('miniTitle').textContent = track.title;
    document.getElementById('miniArtist').textContent = track.uploader || 'Unknown';
    document.getElementById('miniCover').src = track.thumbnail || '';

    document.getElementById('fpTitle').textContent = track.title;
    document.getElementById('fpArtist').textContent = track.uploader || 'Unknown';
    document.getElementById('fpCover').src = track.thumbnail || '';

    // Check if offline
    const tx = db.transaction(['tracks'], 'readonly');
    const store = tx.objectStore('tracks');
    const req = store.get(track.id);

    req.onsuccess = async function() {
        const offlineTrack = req.result;

        if (offlineTrack && offlineTrack.blob) {
            // PLAY OFFLINE
            console.log("Playing Offline");
            const url = URL.createObjectURL(offlineTrack.blob);
            currentMode = 'audio';
            playSource(url, 'audio');
        } else {
            // PLAY ONLINE (Stream)
            console.log("Playing Online");
            // Here we can ask for video/audio preference if metadata suggests it's a video
            // For now, default to audio stream via proxy
            const streamUrl = `/api/download_proxy/${track.id}`;
            // Or use redirect endpoint: /api/stream/ID
            // But prompt says: "Se não existir (Online): Usa o endpoint /api/download_proxy/ como fonte"

            // Check if we want to show dialog for video
            // Simple heuristic: always ask if we haven't decided?
            // Or just play audio by default. Let's play audio by default for smooth UX,
            // but show a button to switch to video if available (implemented later).

            currentMode = 'audio';
            playSource(streamUrl, 'audio');
        }
    };
}

function playSource(url, mode) {
    // Reset players
    audioElement.pause();
    videoElement.pause();
    videoElement.classList.add('hidden');
    document.getElementById('fpCover').classList.remove('hidden');

    if (mode === 'audio') {
        audioElement.src = url;
        audioElement.play().catch(e => console.error("Play failed", e));
        currentMode = 'audio';
    } else {
        videoElement.src = url;
        videoElement.classList.remove('hidden');
        document.getElementById('fpCover').classList.add('hidden');
        videoElement.play();
        currentMode = 'video';
    }

    isPlaying = true;
    updatePlayIcons();
}

window.togglePlay = function() {
    const el = currentMode === 'audio' ? audioElement : videoElement;
    if (el.paused) {
        el.play();
        isPlaying = true;
    } else {
        el.pause();
        isPlaying = false;
    }
    updatePlayIcons();
}

function updatePlayIcons() {
    const iconPath = isPlaying
        ? "M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z" // Pause
        : "M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"; // Play (simple)

    // Simplification for icons SVG path d strings
    const pauseD = "M10 9v6m4-6v6";
    const playD = "M8 5v14l11-7z"; // Full triangle

    const d = isPlaying ? pauseD : playD;

    document.getElementById('miniPlayIcon').querySelector('path').setAttribute('d', d);
    document.getElementById('fpPlayIcon').querySelector('path').setAttribute('d', d);
}

window.playNext = function() {
    if (currentIndex < currentTracks.length - 1) {
        playTrackAtIndex(currentIndex + 1);
    } else {
        // Loop?
        playTrackAtIndex(0);
    }
}

window.playPrev = function() {
    if (currentIndex > 0) {
        playTrackAtIndex(currentIndex - 1);
    }
}

function updateProgress() {
    const el = currentMode === 'audio' ? audioElement : videoElement;
    if (!el.duration) return;

    const percent = (el.currentTime / el.duration) * 100;
    progressBar.value = el.currentTime;
    currentTimeEl.textContent = formatTime(el.currentTime);
    document.getElementById('miniProgressBar').style.width = percent + '%';
}

function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// --- DOWNLOAD LOGIC ---
window.downloadTrack = async function(id, btnEl) {
    // Find track metadata
    const track = currentTracks.find(t => t.id === id);
    if (!track) return;

    // UI Update
    const originalIcon = btnEl.innerHTML;
    btnEl.innerHTML = '<div class="animate-spin h-5 w-5 border-2 border-primary rounded-full border-t-transparent"></div>';

    try {
        const response = await fetch(`/api/download_proxy/${id}`);
        if (!response.ok) throw new Error("Download failed");

        const reader = response.body.getReader();
        const contentLength = +response.headers.get('Content-Length');
        let receivedLength = 0;
        let chunks = [];

        while(true) {
            const {done, value} = await reader.read();
            if (done) break;
            chunks.push(value);
            receivedLength += value.length;
            // Can calculate percentage here if content-length is known
        }

        const blob = new Blob(chunks, {type: 'audio/mp4'}); // Or webm

        // Save to DB
        const tx = db.transaction(['tracks'], 'readwrite');
        const store = tx.objectStore('tracks');
        store.put({
            id: track.id,
            title: track.title,
            thumbnail: track.thumbnail,
            uploader: track.uploader,
            blob: blob,
            mimeType: blob.type
        });

        btnEl.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" /></svg>`;

    } catch (e) {
        console.error(e);
        btnEl.innerHTML = originalIcon;
        alert("Download failed");
    }
}

window.deleteTrack = function(id) {
    if(!confirm("Delete this track?")) return;
    const tx = db.transaction(['tracks'], 'readwrite');
    tx.objectStore('tracks').delete(id);
    tx.oncomplete = () => loadLibraryTracks();
}

window.toggleFavorite = function(id) {
    // Add to favorite store
    const track = currentTracks.find(t => t.id === id);
    if (!track) return; // Or fetch from DB if not in current list

    const tx = db.transaction(['favorites'], 'readwrite');
    const store = tx.objectStore('favorites');

    // Check if exists
    const req = store.get(id);
    req.onsuccess = () => {
        if (req.result) {
            store.delete(id);
            console.log("Removed from favorites");
        } else {
            store.put({
                id: track.id,
                title: track.title,
                thumbnail: track.thumbnail,
                uploader: track.uploader
            });
            console.log("Added to favorites");
        }
    };
}

// --- HELPERS ---
function loadQuickPicks() {
    // Done in HTML via onclick
}

window.clearDatabase = function() {
    if(!confirm("Clear all data?")) return;
    const req = indexedDB.deleteDatabase("MusicPlayerDB");
    req.onsuccess = () => location.reload();
}

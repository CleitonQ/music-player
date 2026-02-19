const searchBtn = document.getElementById('searchBtn');
const searchInput = document.getElementById('searchInput');
const resultsContainer = document.getElementById('results');
const libraryContainer = document.getElementById('library');
const audioPlayer = document.getElementById('audioPlayer');
const nowPlaying = document.getElementById('nowPlaying');
const loading = document.getElementById('loading');

// IndexedDB setup
let db;
const request = indexedDB.open("MusicPlayerDB", 1);

request.onupgradeneeded = function(event) {
    db = event.target.result;
    const objectStore = db.createObjectStore("tracks", { keyPath: "id" });
};

request.onsuccess = function(event) {
    db = event.target.result;
    loadLibrary();
};

request.onerror = function(event) {
    console.error("Database error: " + event.target.errorCode);
};

searchBtn.addEventListener('click', performSearch);
searchInput.addEventListener('keypress', function (e) {
    if (e.key === 'Enter') {
        performSearch();
    }
});

async function performSearch() {
    const query = searchInput.value;
    if (!query) return;

    loading.classList.remove('hidden');
    resultsContainer.innerHTML = '';

    try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const results = await response.json();

        loading.classList.add('hidden');

        if (results.length === 0) {
            resultsContainer.innerHTML = '<div>No results found.</div>';
            return;
        }

        results.forEach(track => {
            const div = document.createElement('div');
            div.className = 'track-item';

            // Escape single quotes for the onclick attribute
            const safeTitle = track.title.replace(/'/g, "\\'");
            const safeThumbnail = (track.thumbnail || '').replace(/'/g, "\\'");

            div.innerHTML = `
                <img src="${track.thumbnail || 'placeholder.png'}" alt="Thumb">
                <div class="track-info">
                    <div class="track-title">${track.title}</div>
                    <div class="track-uploader">${track.uploader}</div>
                </div>
                <button onclick="downloadTrack('${track.id}', '${safeTitle}', '${safeThumbnail}')">Download</button>
            `;
            resultsContainer.appendChild(div);
        });
    } catch (error) {
        console.error('Search failed:', error);
        loading.classList.add('hidden');
        resultsContainer.innerHTML = 'Error searching.';
    }
}

async function downloadTrack(id, title, thumbnail) {
    console.log(`Downloading ${title}...`);
    alert(`Starting download for: ${title}`);

    try {
        // Fetch from the proxy endpoint
        const response = await fetch(`/api/download_proxy/${id}`);
        if (!response.ok) throw new Error('Download failed with status ' + response.status);

        const blob = await response.blob();

        const transaction = db.transaction(["tracks"], "readwrite");
        const objectStore = transaction.objectStore("tracks");
        const track = {
            id: id,
            title: title,
            thumbnail: thumbnail,
            blob: blob,
            mimeType: blob.type
        };

        const request = objectStore.add(track);
        request.onsuccess = function() {
            console.log("Track saved to library");
            alert(`Download complete: ${title}`);
            loadLibrary();
        };
        request.onerror = function(e) {
            console.error("Error saving track", e);
            alert("Error saving track (maybe it already exists?)");
        };
    } catch (error) {
        console.error('Download error:', error);
        alert('Download failed: ' + error.message);
    }
}

function loadLibrary() {
    libraryContainer.innerHTML = '';
    const transaction = db.transaction(["tracks"], "readonly");
    const objectStore = transaction.objectStore("tracks");

    objectStore.openCursor().onsuccess = function(event) {
        const cursor = event.target.result;
        if (cursor) {
            const track = cursor.value;
            const div = document.createElement('div');
            div.className = 'track-item';
            div.innerHTML = `
                <img src="${track.thumbnail || 'placeholder.png'}" alt="Thumb">
                <div class="track-info">
                    <div class="track-title">${track.title}</div>
                </div>
                <button onclick="playTrack('${track.id}')">Play</button>
                <button style="background-color: #cf6679; margin-left: 5px;" onclick="deleteTrack('${track.id}')">Delete</button>
            `;
            libraryContainer.appendChild(div);
            cursor.continue();
        }
    };
}

function playTrack(id) {
    const transaction = db.transaction(["tracks"], "readonly");
    const objectStore = transaction.objectStore("tracks");
    const request = objectStore.get(id);

    request.onsuccess = function(event) {
        const track = event.target.result;
        if (track) {
            const url = URL.createObjectURL(track.blob);
            audioPlayer.src = url;
            audioPlayer.play();
            nowPlaying.textContent = `Playing: ${track.title}`;
        }
    };
}

function deleteTrack(id) {
    if (!confirm('Are you sure you want to delete this track?')) return;

    const transaction = db.transaction(["tracks"], "readwrite");
    const objectStore = transaction.objectStore("tracks");
    const request = objectStore.delete(id);

    request.onsuccess = function() {
        console.log("Track deleted");
        loadLibrary();
    };
}

// Make functions global so inline onclick works
window.downloadTrack = downloadTrack;
window.playTrack = playTrack;
window.deleteTrack = deleteTrack;

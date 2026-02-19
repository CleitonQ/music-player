from flask import Flask, jsonify, request, Response, send_file, redirect
import yt_dlp
import subprocess
import json

app = Flask(__name__, static_url_path='', static_folder='static')

class MyLogger:
    def debug(self, msg):
        pass
    def warning(self, msg):
        pass
    def error(self, msg):
        print(msg)

@app.route('/')
def index():
    return app.send_static_file('index.html')

@app.route('/api/search')
def search():
    query = request.args.get('q')
    if not query:
        return jsonify({'error': 'Query parameter required'}), 400

    ydl_opts = {
        'logger': MyLogger(),
        'quiet': True,
        'extract_flat': True,
        'force_generic_extractor': False,
        'default_search': 'ytsearch10',
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        try:
            # ytsearch10:query handles the search logic better than passing query directly if it's not a URL
            result = ydl.extract_info(f"ytsearch10:{query}", download=False)
            if 'entries' in result:
                # Filter results to include only necessary fields to reduce payload
                entries = []
                seen_ids = set()
                for entry in result['entries']:
                    if not entry or 'id' not in entry:
                        continue
                    if entry['id'] in seen_ids:
                        continue
                    seen_ids.add(entry['id'])

                    entries.append({
                        'id': entry.get('id'),
                        'title': entry.get('title'),
                        'thumbnail': entry.get('thumbnail'),
                        'duration': entry.get('duration'),
                        'uploader': entry.get('uploader'),
                        'view_count': entry.get('view_count')
                    })
                return jsonify(entries)
            return jsonify([])
        except Exception as e:
            return jsonify({'error': str(e)}), 500

@app.route('/api/stream/<video_id>')
def stream(video_id):
    ydl_opts = {
        'logger': MyLogger(),
        'quiet': True,
        'format': 'bestaudio/best',
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        try:
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
            url = info.get('url')
            if url:
                return redirect(url)
            return jsonify({'error': 'Could not get stream URL'}), 500
        except Exception as e:
            return jsonify({'error': str(e)}), 500

@app.route('/api/stream_video/<video_id>')
def stream_video(video_id):
    ydl_opts = {
        'logger': MyLogger(),
        'quiet': True,
        'format': 'best[ext=mp4]/best', # Prioritize mp4 for broad compatibility
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        try:
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
            url = info.get('url')
            if url:
                return jsonify({'url': url})
            return jsonify({'error': 'Could not get stream URL'}), 500
        except Exception as e:
            return jsonify({'error': str(e)}), 500

@app.route('/api/download_proxy/<video_id>')
def download_proxy(video_id):
    # Use yt-dlp directly to stream to avoid 403s
    def generate():
        # -o - means output to stdout
        # -f bestaudio will pick best available.
        # This streams the raw audio. The client (browser) will receive chunks.
        cmd = [
            'yt-dlp',
            '-f', 'bestaudio',
            '-o', '-',
            '--quiet',
            f'https://www.youtube.com/watch?v={video_id}'
        ]

        # We need to make sure we don't block the server if yt-dlp hangs, but
        # for a simple implementation, subprocess.Popen is fine.
        process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        while True:
            # Read in chunks of 4KB
            chunk = process.stdout.read(4096)
            if not chunk:
                break
            yield chunk

        process.wait()
        if process.returncode != 0:
            err = process.stderr.read()
            print(f"yt-dlp error: {err.decode('utf-8', errors='ignore')}")

    # We set mimetype to audio/webm or audio/mp4 depending on what yt-dlp usually grabs (webm/opus is common)
    # Ideally we'd know, but generic audio works for browsers mostly.
    return Response(generate(), mimetype='audio/webm')

if __name__ == '__main__':
    # Listen on all interfaces
    app.run(debug=True, host='0.0.0.0', port=5000)

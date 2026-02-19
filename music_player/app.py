from flask import Flask, jsonify, request, Response, send_file, redirect
import yt_dlp
import requests

app = Flask(__name__, static_url_path='', static_folder='static')

@app.route('/')
def index():
    return app.send_static_file('index.html')

@app.route('/api/search')
def search():
    query = request.args.get('q')
    if not query:
        return jsonify({'error': 'Query parameter required'}), 400

    ydl_opts = {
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
                for entry in result['entries']:
                    entries.append({
                        'id': entry.get('id'),
                        'title': entry.get('title'),
                        'thumbnail': entry.get('thumbnail'),
                        'duration': entry.get('duration'),
                        'uploader': entry.get('uploader')
                    })
                return jsonify(entries)
            return jsonify([])
        except Exception as e:
            return jsonify({'error': str(e)}), 500

@app.route('/api/stream/<video_id>')
def stream(video_id):
    ydl_opts = {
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

import subprocess

@app.route('/api/download_proxy/<video_id>')
def download_proxy(video_id):
    # Use yt-dlp directly to stream to avoid 403s
    def generate():
        # -o - means output to stdout
        # -f bestaudio will pick best available. Without ffmpeg, we can't convert.
        cmd = [
            'yt-dlp',
            '-f', 'bestaudio',
            '-o', '-',
            '--quiet',
            f'https://www.youtube.com/watch?v={video_id}'
        ]

        process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        while True:
            chunk = process.stdout.read(4096)
            if not chunk:
                break
            yield chunk

        process.wait()
        if process.returncode != 0:
            err = process.stderr.read()
            print(f"yt-dlp error: {err.decode('utf-8', errors='ignore')}")

    return Response(generate(), mimetype='audio/webm')

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)

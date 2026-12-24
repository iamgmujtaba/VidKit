# VidKit

A small local video & GIF editor in the spirit of ezgif.com. It runs in your browser,
but all processing is done on your own computer by **ffmpeg**, so nothing is uploaded anywhere.

## Run

Double-click `run.bat`, or:

```
pip install -r requirements.txt
python app.py
```

The app opens at <http://127.0.0.1:8765>. You need `ffmpeg` and `ffprobe` on your PATH
(or set the `FFMPEG` / `FFPROBE` environment variables). Set `PORT` to use another port.

## Tools

| Tool | What it does |
|---|---|
| Trim | Keep a start–end range (frame-accurate re-encode, or fast lossless copy) |
| Crop | Draw the crop box on the preview, with aspect-ratio presets |
| Resize | Exact size, percentage, or width presets |
| Video to GIF | Palette-optimised GIF with fps, width, colors, dithering, loop settings |
| Remove audio | Drops the audio track (lossless, instant) |
| Extract audio | MP3 / M4A / WAV / FLAC |
| Speed | 0.25× – 4×, audio keeps its pitch |
| Rotate / Flip | 90° steps, mirror |
| Reverse | Plays backwards |
| Convert | MP4, WebM, MOV, MKV |
| Compress | CRF quality, max width, audio bitrate |
| Snapshot | Save one frame as PNG/JPG |

Every result can be downloaded or used as the input to the next tool, so you can chain
edits (e.g. trim → crop → GIF). The **Versions** list lets you return to any earlier step.

Working files live in `workspace/` and are deleted 24 hours after they were created,
the next time the app starts.

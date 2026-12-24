"""VidKit - a small local video & GIF editor powered by ffmpeg.

Run:  python app.py   (then open http://127.0.0.1:8765 - it opens automatically)
"""
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import webbrowser
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_from_directory
from werkzeug.exceptions import RequestEntityTooLarge

BASE = Path(__file__).resolve().parent
WORK = BASE / "workspace"
WORK.mkdir(exist_ok=True)

FFMPEG = os.environ.get("FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("FFPROBE", "ffprobe")
PORT = int(os.environ.get("PORT", "8765"))
KEEP_HOURS = 24  # workspace files older than this are deleted on startup

# Windows' registry can map these to odd types; make previews and scripts reliable.
for ext, typ in {".js": "application/javascript", ".css": "text/css", ".mp4": "video/mp4",
                 ".m4v": "video/mp4", ".mov": "video/mp4", ".webm": "video/webm",
                 ".mkv": "video/x-matroska", ".gif": "image/gif", ".mp3": "audio/mpeg",
                 ".m4a": "audio/mp4", ".wav": "audio/wav", ".flac": "audio/flac"}.items():
    mimetypes.add_type(typ, ext)

INPUT_EXT = {"mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", "flv", "mpg", "mpeg",
             "ts", "mts", "m2ts", "3gp", "ogv", "gif"}
AUDIO_EXT = {"mp3", "m4a", "wav", "flac", "aac", "ogg", "opus"}
STILL_EXT = {"png", "jpg", "jpeg"}
NAME_RE = re.compile(r"^[a-f0-9]{32}\.[a-z0-9]{2,4}$")
NO_WINDOW = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 ** 3  # 8 GB

meta = {}   # file name -> {"stem": download name stem, "info": probe result}
jobs = {}   # job id -> job dict


class ToolError(Exception):
    pass


@app.errorhandler(ToolError)
def _tool_error(e):
    return jsonify(error=str(e)), 400


@app.errorhandler(RequestEntityTooLarge)
def _too_large(_e):
    return jsonify(error="File is too large (limit 8 GB)."), 413


# ---------------------------------------------------------------- helpers
def resolve(name):
    if not isinstance(name, str) or not NAME_RE.match(name):
        raise ToolError("Invalid file reference.")
    path = WORK / name
    if not path.is_file():
        raise ToolError("File not found - it may have been cleaned up. Please upload it again.")
    return path


def _fps(stream):
    for key in ("avg_frame_rate", "r_frame_rate"):
        num, _, den = (stream.get(key) or "0/0").partition("/")
        try:
            if float(den or 1):
                val = float(num) / float(den or 1)
                if val > 0:
                    return round(val, 3)
        except ValueError:
            pass
    return 0


def _rotation(stream):
    for sd in stream.get("side_data_list") or []:
        if "rotation" in sd:
            return int(float(sd["rotation"]))
    try:
        return int(stream.get("tags", {}).get("rotate", 0))
    except ValueError:
        return 0


def probe(path):
    r = subprocess.run([FFPROBE, "-v", "error", "-show_format", "-show_streams", "-of", "json", str(path)],
                       capture_output=True, text=True, creationflags=NO_WINDOW)
    if r.returncode != 0:
        raise ToolError("Could not read this file: " + (r.stderr.strip()[-300:] or "unknown format"))
    data = json.loads(r.stdout or "{}")
    fmt = data.get("format", {})
    streams = data.get("streams", [])
    v = next((s for s in streams if s.get("codec_type") == "video"
              and not s.get("disposition", {}).get("attached_pic")), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    ext = path.suffix.lower().lstrip(".")
    try:
        duration = float(fmt.get("duration") or (v or {}).get("duration") or 0)
    except ValueError:
        duration = 0.0
    if ext == "gif":
        kind = "gif"
    elif ext in STILL_EXT:
        kind = "still"
    elif not v or ext in AUDIO_EXT:
        kind = "audio"
    else:
        kind = "video"
    info = {"kind": kind, "ext": ext, "size": path.stat().st_size, "duration": round(duration, 3),
            "format": fmt.get("format_name", ""), "has_video": bool(v), "has_audio": bool(a)}
    if v:
        w, h = int(v.get("width") or 0), int(v.get("height") or 0)
        if abs(_rotation(v)) % 180 == 90:  # ffmpeg & browsers auto-rotate, so report display size
            w, h = h, w
        info.update(width=w, height=h, fps=_fps(v), vcodec=v.get("codec_name", ""))
    if a:
        info["acodec"] = a.get("codec_name", "")
    return info


def file_info(name):
    m = meta.setdefault(name, {"stem": "video"})
    if "info" not in m:
        m["info"] = probe(resolve(name))
    return m["info"]


def describe(name):
    return {"name": name, "url": f"/media/{name}", "info": file_info(name), "filename": download_name(name)}


def ptime(value, default):
    """Seconds from a number or 'h:mm:ss.xx' / 'm:ss.xx' / 'ss.xx' string."""
    if value is None or value == "":
        return float(default)
    if isinstance(value, (int, float)):
        return float(value)
    try:
        total = 0.0
        for part in str(value).strip().split(":"):
            total = total * 60 + float(part)
        return total
    except ValueError:
        raise ToolError(f"Invalid time: {value!r}")


def num(p, key, default, lo, hi, cast=float):
    try:
        val = cast(p.get(key, default) if p.get(key) not in (None, "") else default)
    except (TypeError, ValueError):
        raise ToolError(f"Invalid value for {key}.")
    return max(lo, min(hi, val))


def choice(p, key, options, default):
    val = str(p.get(key, default))
    return val if val in options else default


def even(n):
    return max(2, int(n) // 2 * 2)


def gif_filter(vf, colors=256, dither="sierra2_4a"):
    dith = {"bayer": "bayer:bayer_scale=3"}.get(dither, dither)
    chain = ",".join(vf + ["split[s0][s1]"])
    return (f"{chain};[s0]palettegen=max_colors={colors}:stats_mode=diff[p];"
            f"[s1][p]paletteuse=dither={dith}:diff_mode=rectangle")


def encode_args(ext, vf=None, af=None, keep_audio=True, crf=20, preset="veryfast", gif=None, abitrate="160k"):
    """Output encoding arguments for a re-encode to `ext`."""
    vf = list(vf or [])
    if ext == "gif":
        g = gif or {}
        return ["-vf", gif_filter(vf, g.get("colors", 256), g.get("dither", "sierra2_4a")),
                "-an", "-sn", "-dn", "-loop", str(g.get("loop", 0))]
    vf.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")  # yuv420p needs even dimensions
    args = ["-vf", ",".join(vf), "-sn", "-dn"]
    if ext == "webm":
        args += ["-c:v", "libvpx-vp9", "-crf", str(min(63, int(crf) + 12)), "-b:v", "0",
                 "-row-mt", "1", "-deadline", "good", "-cpu-used", "4", "-pix_fmt", "yuv420p"]
    else:
        args += ["-c:v", "libx264", "-preset", preset, "-crf", str(int(crf)), "-pix_fmt", "yuv420p"]
        if ext in ("mp4", "mov"):
            args += ["-movflags", "+faststart"]
    if keep_audio:
        if af:
            args += ["-af", ",".join(af)]
        args += ["-c:a", "libopus", "-b:a", "128k"] if ext == "webm" else ["-c:a", "aac", "-b:a", abitrate]
    else:
        args += ["-an"]
    return args


def atempo_chain(factor):
    parts = []
    while factor > 2.0:
        parts.append("atempo=2.0")
        factor /= 2.0
    while factor < 0.5:
        parts.append("atempo=0.5")
        factor /= 0.5
    parts.append(f"atempo={factor:.4f}")
    return parts


# ---------------------------------------------------------------- tools
def build(tool, src, info, p):
    """Return (output extension, ffmpeg args without output path, expected output duration)."""
    kind, ext_in, dur = info["kind"], info["ext"], info["duration"]
    if kind not in ("video", "gif"):
        raise ToolError("This tool needs a video or GIF as input.")
    vext = ext_in if ext_in in ("mp4", "mov", "mkv", "webm", "gif") else "mp4"
    has_a = info["has_audio"]
    W, H = info.get("width", 0), info.get("height", 0)
    inp = ["-i", str(src)]

    def span():
        s = max(0.0, ptime(p.get("start"), 0))
        e = ptime(p.get("end"), dur)
        if dur:
            e = min(e, dur)
        if e - s < 0.05:
            raise ToolError("End must be after Start.")
        return s, e - s

    if tool == "trim":
        s, d = span()
        cut = ["-ss", f"{s:.3f}", *inp, "-t", f"{d:.3f}"]
        if p.get("mode") == "copy" and kind == "video":
            return ext_in, cut + ["-c", "copy", "-sn", "-dn", "-avoid_negative_ts", "make_zero"], d
        return vext, cut + encode_args(vext, keep_audio=has_a, crf=18), d

    if tool == "crop":
        w = even(num(p, "w", W, 2, W, int))
        h = even(num(p, "h", H, 2, H, int))
        x = num(p, "x", 0, 0, max(0, W - w), int)
        y = num(p, "y", 0, 0, max(0, H - h), int)
        return vext, inp + encode_args(vext, [f"crop={w}:{h}:{x}:{y}"], keep_audio=has_a, crf=18), dur

    if tool == "mute":
        if kind == "gif":
            raise ToolError("GIFs have no audio.")
        return ext_in, inp + ["-map", "0:v:0", "-c:v", "copy", "-an", "-sn", "-dn"], dur

    if tool == "audio":
        if not has_a:
            raise ToolError("This file has no audio track.")
        fmt = choice(p, "format", ("mp3", "m4a", "wav", "flac"), "mp3")
        br = choice(p, "bitrate", ("320k", "256k", "192k", "128k", "96k"), "192k")
        codec = {"mp3": ["-c:a", "libmp3lame", "-b:a", br], "m4a": ["-c:a", "aac", "-b:a", br],
                 "wav": ["-c:a", "pcm_s16le"], "flac": ["-c:a", "flac"]}[fmt]
        return fmt, inp + ["-vn", "-sn", "-dn", *codec], dur

    if tool == "resize":
        w = num(p, "width", 0, 0, 8192, int)
        h = num(p, "height", 0, 0, 8192, int)
        if not w and not h:
            raise ToolError("Enter a width and/or height.")
        vf = [f"scale={w or -2}:{h or -2}:flags=lanczos"]
        return vext, inp + encode_args(vext, vf, keep_audio=has_a), dur

    if tool == "speed":
        f = num(p, "factor", 1, 0.25, 4)
        keep = has_a and not p.get("mute")
        args = inp + encode_args(vext, [f"setpts=PTS/{f:.4f}"], atempo_chain(f), keep_audio=keep)
        return vext, args, dur / f

    if tool == "rotate":
        ops = {"cw": ["transpose=1"], "ccw": ["transpose=2"], "180": ["hflip", "vflip"],
               "hflip": ["hflip"], "vflip": ["vflip"]}
        vf = ops[choice(p, "op", tuple(ops), "cw")]
        return vext, inp + encode_args(vext, vf, keep_audio=has_a, crf=18), dur

    if tool == "reverse":
        keep = has_a and not p.get("mute")
        return vext, inp + encode_args(vext, ["reverse"], ["areverse"], keep_audio=keep), dur

    if tool == "convert":
        fmt = choice(p, "format", ("mp4", "webm", "mov", "mkv"), "mp4")
        crf = num(p, "crf", 22, 14, 40, int)
        return fmt, inp + encode_args(fmt, keep_audio=has_a, crf=crf), dur

    if tool == "compress":
        if kind == "gif":
            raise ToolError("To shrink a GIF, use the GIF tool with fewer colors, lower fps or a smaller width.")
        crf = num(p, "crf", 28, 18, 45, int)
        preset = choice(p, "preset", ("ultrafast", "veryfast", "medium", "slow"), "medium")
        maxw = num(p, "maxw", 0, 0, 8192, int)
        audio = choice(p, "audio", ("160k", "128k", "96k", "64k", "none"), "128k")
        vf = [f"scale='min({maxw},iw)':-2:flags=lanczos"] if maxw else []
        out = "webm" if ext_in == "webm" else "mp4"
        args = inp + encode_args(out, vf, keep_audio=has_a and audio != "none", crf=crf,
                                 preset=preset, abitrate=audio if audio != "none" else "128k")
        return out, args, dur

    if tool == "gif":
        s, d = span()
        fps = num(p, "fps", 12, 1, 50)
        width = num(p, "width", 0, 0, 4096, int)
        vf = [f"fps={fps:g}"] + ([f"scale={width}:-1:flags=lanczos"] if width else [])
        g = {"colors": num(p, "colors", 256, 2, 256, int),
             "dither": choice(p, "dither", ("sierra2_4a", "floyd_steinberg", "bayer", "none"), "sierra2_4a"),
             "loop": num(p, "loop", 0, -1, 100, int)}
        return "gif", ["-ss", f"{s:.3f}", *inp, "-t", f"{d:.3f}"] + encode_args("gif", vf, gif=g), d

    if tool == "frame":
        t = max(0.0, min(ptime(p.get("time"), 0), max(0.0, dur - 0.04)))
        fmt = choice(p, "format", ("png", "jpg"), "png")
        return fmt, ["-ss", f"{t:.3f}", *inp, "-frames:v", "1", "-update", "1"] + \
            (["-q:v", "2"] if fmt == "jpg" else []), 0

    raise ToolError(f"Unknown tool: {tool}")


def run_job(job, cmd, out, expected, stem):
    with tempfile.TemporaryFile() as errf:
        try:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=errf, stdin=subprocess.DEVNULL,
                                    text=True, creationflags=NO_WINDOW)
        except OSError as e:
            job.update(status="error", error=f"Could not start ffmpeg: {e}")
            return
        job["proc"] = proc
        for line in proc.stdout:
            key, _, val = line.strip().partition("=")
            if key == "out_time_us" and val.isdigit() and expected > 0:
                job["progress"] = round(min(99.0, int(val) / 1e6 / expected * 100), 1)
        proc.wait()
        if job.get("cancelled"):
            out.unlink(missing_ok=True)
            job["status"] = "cancelled"
        elif proc.returncode != 0 or not out.exists():
            errf.seek(0)
            msg = errf.read().decode("utf-8", "replace").strip()
            out.unlink(missing_ok=True)
            job.update(status="error", error=msg[-1500:] or f"ffmpeg failed (exit code {proc.returncode}).")
        else:
            meta[out.name] = {"stem": stem}
            try:
                job.update(status="done", progress=100, output=describe(out.name))
            except ToolError as e:
                job.update(status="error", error=str(e))
        job.pop("proc", None)


# ---------------------------------------------------------------- routes
@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.post("/api/upload")
def upload():
    f = request.files.get("file")
    if not f or not f.filename:
        raise ToolError("No file received.")
    ext = Path(f.filename).suffix.lower().lstrip(".")
    if ext not in INPUT_EXT:
        raise ToolError(f"Unsupported file type '.{ext}'. Use a video (mp4, mov, mkv, webm, avi …) or a GIF.")
    name = f"{uuid.uuid4().hex}.{ext}"
    path = WORK / name
    f.save(path)
    stem = re.sub(r"[^\w\-. ]", "_", Path(f.filename).stem).strip() or "video"
    meta[name] = {"stem": stem[:60]}
    try:
        return jsonify(describe(name))
    except ToolError:
        path.unlink(missing_ok=True)
        meta.pop(name, None)
        raise


@app.post("/api/process")
def process():
    d = request.get_json(silent=True) or {}
    tool, name, params = d.get("tool"), d.get("file"), d.get("params") or {}
    src = resolve(name)
    info = file_info(name)
    ext, args, expected = build(tool, src, info, params)
    out = WORK / f"{uuid.uuid4().hex}.{ext}"
    cmd = [FFMPEG, "-hide_banner", "-nostdin", "-y", "-loglevel", "error",
           "-progress", "pipe:1", "-nostats", *args, str(out)]
    job_id = uuid.uuid4().hex
    job = jobs[job_id] = {"status": "running", "progress": 0, "tool": tool}
    stem = (meta.get(name, {}).get("stem", "video") + "_" + tool)[-80:]
    threading.Thread(target=run_job, args=(job, cmd, out, expected, stem), daemon=True).start()
    return jsonify(job_id=job_id)


@app.get("/api/job/<job_id>")
def job_status(job_id):
    job = jobs.get(job_id)
    if not job:
        abort(404)
    return jsonify({k: v for k, v in job.items() if k != "proc"})


@app.post("/api/job/<job_id>/cancel")
def job_cancel(job_id):
    job = jobs.get(job_id)
    if not job:
        abort(404)
    proc = job.get("proc")
    if proc and proc.poll() is None:
        job["cancelled"] = True
        proc.terminate()
    return jsonify(ok=True)


@app.get("/media/<name>")
def media(name):
    path = resolve(name)
    if request.args.get("dl"):
        return send_from_directory(WORK, name, as_attachment=True, download_name=download_name(name))
    return send_from_directory(WORK, name)


def download_name(name):
    return meta.get(name, {}).get("stem", "video") + (WORK / name).suffix


@app.post("/api/save/<name>")
def save_copy(name):
    """Copy a file straight into the user's Downloads folder (bypasses the browser / download managers)."""
    src = resolve(name)
    dest_dir = Path(os.environ.get("VIDKIT_SAVE_DIR") or Path.home() / "Downloads")
    dest_dir.mkdir(parents=True, exist_ok=True)
    base = Path(download_name(name))
    dest = dest_dir / base.name
    n = 1
    while dest.exists():
        dest = dest_dir / f"{base.stem} ({n}){base.suffix}"
        n += 1
    shutil.copyfile(src, dest)
    return jsonify(path=str(dest))


@app.post("/api/reveal")
def reveal():
    """Open the folder containing a file we saved, with the file selected."""
    path = Path((request.get_json(silent=True) or {}).get("path", ""))
    save_dir = Path(os.environ.get("VIDKIT_SAVE_DIR") or Path.home() / "Downloads").resolve()
    try:
        path = path.resolve(strict=True)
        path.relative_to(save_dir)
    except (OSError, ValueError):
        raise ToolError("File not found.")
    if os.name == "nt":
        subprocess.Popen(["explorer", "/select,", str(path)])
    elif sys.platform == "darwin":
        subprocess.Popen(["open", "-R", str(path)])
    else:
        subprocess.Popen(["xdg-open", str(path.parent)])
    return jsonify(ok=True)


def cleanup_workspace():
    cutoff = time.time() - KEEP_HOURS * 3600
    for f in WORK.iterdir():
        if f.is_file() and f.stat().st_mtime < cutoff:
            f.unlink(missing_ok=True)


if __name__ == "__main__":
    if not shutil.which(FFMPEG) or not shutil.which(FFPROBE):
        sys.exit("ffmpeg/ffprobe not found. Install ffmpeg and add it to PATH (or set FFMPEG / FFPROBE).")
    cleanup_workspace()
    url = f"http://127.0.0.1:{PORT}"
    print(f"VidKit running at {url}  (Ctrl+C to stop)")
    if not os.environ.get("NO_BROWSER"):
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    app.run(host="127.0.0.1", port=PORT, threaded=True)

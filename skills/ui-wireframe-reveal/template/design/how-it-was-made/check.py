"""Checks a delivered clip: its size, frame rate, length, and that no frame stands apart from its neighbours.

usage: python3 check.py <video> [<most seconds allowed: unless given, the length the cut beside this file keeps>]

A frame that stands apart (a flash, a piece missing for one frame, a text that jumps) is far from the mean of the frame
before it and the frame after it; steady motion is not. For every frame that distance is taken on a small grey copy
(192 x 108) and compared with the same distance in the ten frames either side. Prints the frames that stand out, or
that none does, and ends with "ok" only if the file is 1920 x 1080 at 60 frames a second, no longer than allowed,
and has no such frame.
"""
import json
import statistics
import subprocess
import sys

BW, BH = 192, 108

if len(sys.argv) < 2:
    sys.exit(__doc__)
def kept():
    """The seconds the cut beside this file keeps (render-all.sh writes it for the clip as the page has it); 4 without one."""
    try:
        pieces = json.load(open(__import__("pathlib").Path(__file__).with_name("cut-clip3.json")))
        return sum(p["out"] - p["in"] for p in pieces if not p.get("off")) / 60
    except (OSError, ValueError, KeyError):
        return 4.0


video, most = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else kept()
probe = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                                   "stream=width,height,r_frame_rate,nb_read_frames,pix_fmt,codec_name", "-of", "json", video],
                                  capture_output=True, text=True).stdout)["streams"][0]
frames, rate = int(probe["nb_read_frames"]), probe["r_frame_rate"]
num, den = (int(v) for v in rate.split("/"))
seconds = frames * den / num
print(f"{video}: {probe['width']} x {probe['height']}, {rate} fps, {frames} frames = {seconds:.3f} s, {probe['codec_name']} {probe['pix_fmt']}")

raw = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", video, "-vf", f"scale={BW}:{BH}:flags=area,format=gray",
                      "-f", "rawvideo", "-"], capture_output=True).stdout
n = len(raw) // (BW * BH)
fr = [raw[i * BW * BH:(i + 1) * BW * BH] for i in range(n)]
apart = [0.0] * n
for i in range(1, n - 1):
    p, c, q = fr[i - 1], fr[i], fr[i + 1]
    apart[i] = sum(abs(c[k] - (p[k] + q[k]) / 2) for k in range(0, BW * BH, 2)) / (BW * BH / 2)
odd = []
for i in range(1, n - 1):
    near = [apart[j] for j in range(max(1, i - 10), min(n - 1, i + 11)) if j != i]
    base = statistics.median(near)
    if apart[i] > .35 and apart[i] > 3.5 * max(base, .05):
        odd.append((i, apart[i], base))
print(f"frames apart from their neighbours: median {statistics.median(apart[1:-1]):.3f} levels, most {max(apart):.3f} at frame {apart.index(max(apart))}")
for i, v, b in odd:
    print(f"  frame {i} ({i / 60:.3f} s): {v:.2f} levels, where its neighbours are at {b:.2f}")
ok = probe["width"] == 1920 and probe["height"] == 1080 and (num, den) == (60, 1) and seconds <= most + 1e-6 and not odd and n == frames
print("ok" if ok else "NOT ok")
sys.exit(0 if ok else 1)

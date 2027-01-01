# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "soundfile"]
#
# [tool.uv]
# exclude-newer = "3d"
# no-build = true
# ///
"""Optional: recut mx-brown.wav and .flac from Mechvibes' cherrymx-brown-pbt directory.

See credits.txt for the source revision and licence. The viewer builds from
the checked-in FLAC; only this editing tool needs Python and the original pack.

uv run --locked prepare.py /path/to/cherrymx-brown-pbt
"""
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

here = Path(__file__).parent
pack = Path(sys.argv[1])
keys = json.loads((here / "keys.json").read_text())
definitions = json.loads((pack / "config.json").read_text())["definitions"]
stereo, rate = sf.read(pack / "sound.ogg")
mono = stereo.mean(axis=1)

# Remove desk rumble, give the case more weight and soften the microphone's
# bright top end. Filter before cutting so the first impact has no edge click.
def filtered(kind, hz):
    sos = signal.butter(2, hz, kind, fs=rate, output="sos")
    return signal.sosfiltfilt(sos, mono)


mono = filtered("highpass", 100)
mono = .37 * mono + .34 * filtered("lowpass", 3900) + .62 * filtered("lowpass", 1400)
mono = filtered("lowpass", 8200)
out_rate = 24000
duration = .064


def strike(start, end):
    # The supplied splits include different amounts of room tone and
    # pre-travel. Keep 8 ms before the impact, including the stem sliding.
    lo, hi = round(start * rate / 1000), round(end * rate / 1000)
    peak = lo + np.argmax(np.abs(mono[lo:hi]))
    left = peak - round(rate * .008)
    wave = mono[left:left + round(rate * duration)]
    wave = signal.resample_poly(wave, out_rate, rate)[:round(out_rate * duration)]
    wave[:36] *= np.sin(np.linspace(0, np.pi / 2, 36)) ** 2
    wave[-360:] *= np.cos(np.linspace(0, np.pi / 2, 360)) ** 2
    # Match impact energy while keeping some of the original dynamic range.
    rms = np.sqrt(np.mean(wave ** 2))
    wave *= min(.062 / rms, .98 / np.max(np.abs(wave)))
    return wave


clips = []
for key in keys:
    # The pack maps C and V to the same recording and has no Fn key.
    code = {"Fn": "F4", "KeyV": "F7"}.get(key, key)
    (start, mid), (_, end) = definitions[code]["timing"]
    # The Z marker is late in the original pack.
    clips.append(strike(start - (35 if key == "KeyZ" else 8), mid))
    clips.append(strike(mid, end + 10))

bank_samples = np.concatenate(clips)
# The viewer ships the FLAC. It holds exactly the same samples as the WAV.
for name, kind in [("mx-brown.wav", "WAV"), ("mx-brown.flac", "FLAC")]:
    with sf.SoundFile(here / name, "w", out_rate, 1, format=kind, subtype="PCM_16") as bank:
        bank.comment = (here / "credits.txt").read_text(encoding="utf-8").strip()
        bank.write(bank_samples)

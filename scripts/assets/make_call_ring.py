#!/usr/bin/env python3
"""Generates the in-app incoming-call ringtone, assets/sounds/call_ring.wav.

Our own sound, synthesised here from sine tones: no sample, no recording,
nothing downloaded. CC0 1.0 like the reward sounds (assets/sounds/LICENSE.md).
Re-running writes the same bytes.

    /usr/bin/python3 -I scripts/assets/make_call_ring.py

One 3-second loop: two short two-tone bursts (a classic phone ring), then a
pause, so it loops as "brr-brr ... brr-brr ...". Loud enough to hear in a room
(peak -2 dBFS), 22.05 kHz 16-bit mono.
"""
import math
import struct
import wave
from pathlib import Path

RATE = 22050
PEAK = 0.794  # -2 dBFS
LOOP_SECONDS = 3.0
OUT = Path(__file__).resolve().parents[2] / 'assets' / 'sounds' / 'call_ring.wav'


def burst(t: float, start: float, length: float) -> float:
    """A two-tone ring (480 + 620 Hz, with a 20 Hz tremolo) with soft edges, so it never clicks."""
    u = t - start
    if u < 0 or u > length:
        return 0.0
    edge = min(1.0, u / 0.015, (length - u) / 0.03)
    tremolo = 0.75 + 0.25 * math.sin(2 * math.pi * 20 * u)
    tone = math.sin(2 * math.pi * 480 * u) + math.sin(2 * math.pi * 620 * u)
    return edge * tremolo * tone / 2


def main() -> None:
    samples = []
    for n in range(int(RATE * LOOP_SECONDS)):
        t = n / RATE
        v = burst(t, 0.0, 0.40) + burst(t, 0.6, 0.40)
        samples.append(max(-1.0, min(1.0, v)) * PEAK)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', int(s * 32767)) for s in samples))


if __name__ == '__main__':
    main()

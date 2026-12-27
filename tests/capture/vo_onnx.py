# Voice-over with Kokoro v1.0 (Apache-2.0 open weights) via kokoro-onnx. One WAV per line.
import json, sys, soundfile as sf
from kokoro_onnx import Kokoro
k = Kokoro("kokoro-v1.0.onnx", "voices-v1.0.bin")
lines = json.load(open(sys.argv[1])); out = sys.argv[2]
for key, spec in lines.items():
    voice, text = spec[0], spec[1]
    speed = spec[2] if len(spec) > 2 else 0.95
    audio, sr = k.create(text, voice=voice, speed=speed, lang="en-us")
    sf.write(f"{out}/{key}.wav", audio, sr)
    print(key, round(len(audio) / sr, 2), flush=True)

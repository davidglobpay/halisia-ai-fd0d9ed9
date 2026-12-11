# Voice-over with Kokoro (Apache-2.0 open-weight TTS). One WAV per line.
import json, sys, soundfile as sf, numpy as np
from kokoro import KPipeline
lines = json.load(open(sys.argv[1]))
out = sys.argv[2]
pipes = {}
for key, spec in lines.items():
    voice, text = spec[0], spec[1]
    speed = spec[2] if len(spec) > 2 else 0.95
    lang = voice[0]
    if lang not in pipes:
        pipes[lang] = KPipeline(lang_code=lang)
    audio = np.concatenate([a for _, _, a in pipes[lang](text, voice=voice, speed=speed)])
    sf.write(f"{out}/{key}.wav", audio, 24000)
    print(key, round(len(audio) / 24000, 2))

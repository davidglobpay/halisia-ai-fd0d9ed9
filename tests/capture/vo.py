# Voice-over with Kokoro (Apache-2.0 open-weight TTS). Writes one WAV per line.
import json, sys, soundfile as sf, numpy as np
from kokoro import KPipeline
lines = json.load(open(sys.argv[1]))
out = sys.argv[2]
pipe = KPipeline(lang_code='b')  # British English pronunciation
for key, (voice, text) in lines.items():
    chunks = [a for _, _, a in pipe(text, voice=voice, speed=0.92)]
    audio = np.concatenate(chunks)
    sf.write(f"{out}/{key}.wav", audio, 24000)
    print(key, len(audio) / 24000)

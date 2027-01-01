"""Narration for Clipify shorts.

voice.py speak <video> [voice]  script.json -> one WAV per line (a named voice only writes a listening sample)
voice.py words <video>          WAVs -> words.json with measured word times, used by the captions
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public/clipify-shorts"
MODELS = ROOT / "out/clipify-shorts/models"
CLIPIFY = "klˈɪpᵻfˌaɪ"  # the model mispronounces the product name without this

command, video = sys.argv[1:3]
source = ROOT / "src/compositions/clipify-shorts" / video
script = json.loads((source / "script.json").read_text("utf-8"))
lines = script["lines"]
sample = sys.argv[3] if len(sys.argv) > 3 else None
wavs = ROOT / "out/clipify-shorts/voices" / sample / video if sample else PUBLIC / "voice" / video


def speak():
    from kokoro_onnx import Kokoro

    model = Kokoro(str(MODELS / "kokoro-v1.0.onnx"), str(MODELS / "voices-v1.0.bin"))
    wavs.mkdir(parents=True, exist_ok=True)
    # "af_heart+am_puck" blends voices in equal parts
    parts = (sample or script["voice"]).split("+")
    voice = np.mean([model.get_voice_style(part) for part in parts], axis=0) if len(parts) > 1 else parts[0]
    for name, _caption, spoken in lines:
        phonemes = model.tokenizer.phonemize(spoken, "en-us")
        if "clipify" in spoken.lower():
            phonemes = re.sub(r"kl\S*?f\S*", CLIPIFY, phonemes)
        audio, rate = model.create(phonemes, voice=voice, speed=script.get("speed", 1.12), lang="en-us", is_phonemes=True)
        loud = np.flatnonzero(np.abs(audio) > 0.012)
        audio = audio[max(0, loud[0] - 600) : loud[-1] + 1501]
        sf.write(wavs / f"{name}.wav", audio, rate)
        print(f"{video}/{name}: {len(audio) / rate:.2f} s")


def words():
    from faster_whisper import WhisperModel

    model = WhisperModel("small.en", device="cpu", compute_type="int8")
    result = {}
    for name, _caption, _spoken in lines:
        audio, rate = sf.read(wavs / f"{name}.wav", dtype="float32")
        audio = np.interp(np.arange(int(len(audio) * 16000 / rate)) * rate / 16000, np.arange(len(audio)), audio).astype("float32")
        segments, _ = model.transcribe(audio, word_timestamps=True, beam_size=5)
        result[name] = [[w.word.strip(), round(w.start, 3), round(w.end, 3), round(w.probability, 2)] for s in segments for w in s.words]
        print(f"{name}: {' '.join(w[0] for w in result[name])} (lowest confidence {min(w[3] for w in result[name])})")
    (source / "words.json").write_text(json.dumps(result), "utf-8")


{"speak": speak, "words": words}[command]()

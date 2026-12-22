# Voices clips with Chatterbox Turbo for ptah: one JSON request a line on stdin, one JSON answer a line on stdout.
# Usage: chatterbox-worker.py [--sample <wav>] [--load-only]

import argparse
import contextlib
import json
import sys

import torch
import torchaudio
from chatterbox.tts_turbo import ChatterboxTurboTTS


def main():
    arguments = parse_arguments()
    device = choose_device()
    with contextlib.redirect_stdout(sys.stderr):
        model = ChatterboxTurboTTS.from_pretrained(device=device)
        if arguments.sample:
            model.prepare_conditionals(arguments.sample)
    answer({"ready": True, "device": device})
    if arguments.load_only:
        return
    for line in sys.stdin:
        answer(voice_request(model, json.loads(line)))


def parse_arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sample")
    parser.add_argument("--load-only", action="store_true")
    return parser.parse_args()


def choose_device():
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def voice_request(model, request):
    try:
        with contextlib.redirect_stdout(sys.stderr):
            waveforms = [model.generate(text) for text in request["texts"]]
        joined = torch.cat(waveforms, dim=-1)
        torchaudio.save(request["wavFile"], joined, model.sr)
        return {"spokenSeconds": joined.shape[-1] / model.sr}
    # Any failure goes back to Node as an answer, so the worker stays up for the next clip.
    except Exception as error:
        return {"error": f"{type(error).__name__}: {error}"}


def answer(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()

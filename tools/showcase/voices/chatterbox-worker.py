# Voices clips with Chatterbox Turbo for ptah: one JSON request a line on stdin, one JSON answer a line on stdout.
# Usage: chatterbox-worker.py [--sample <wav>] [--send-audio] [--load-only]
# With --send-audio, for a worker reached over SSH, each answer carries its wav instead of saving it.

import argparse
import base64
import contextlib
import io
import json
import signal
import sys

import torch
import torchaudio
from chatterbox.tts_turbo import ChatterboxTurboTTS

# A connection that drops without closing would otherwise leave the worker holding the card.
SECONDS_WITHOUT_A_REQUEST_AT_MOST = 120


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
    if arguments.send_audio:
        stop_when_forgotten()
    for line in sys.stdin:
        signal.alarm(0)
        answer(voice_request(model, json.loads(line)))
        if arguments.send_audio:
            stop_when_forgotten()


def stop_when_forgotten():
    signal.alarm(SECONDS_WITHOUT_A_REQUEST_AT_MOST)


def parse_arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sample")
    parser.add_argument("--send-audio", action="store_true")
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
        return {
            "spokenSeconds": joined.shape[-1] / model.sr,
            **deliver_audio(request, joined, model.sr),
        }
    # Any failure goes back to Node as an answer, so the worker stays up for the next clip.
    except Exception as error:
        return {"error": f"{type(error).__name__}: {error}"}


def deliver_audio(request, waveform, sample_rate):
    if "wavFile" in request:
        torchaudio.save(request["wavFile"], waveform, sample_rate)
        return {}
    wav = io.BytesIO()
    torchaudio.save(wav, waveform, sample_rate, format="wav")
    return {"wavBase64": base64.b64encode(wav.getvalue()).decode("ascii")}


def answer(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()

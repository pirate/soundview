#!/usr/bin/env python3
"""Assemble the pinned public caption weights without adding binaries to Git."""

import hashlib
import json
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
from urllib.request import urlretrieve
import zipfile

BASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
ASR = "sherpa-onnx-wasm-simd-v1.12.32-en-asr-zipformer"
MODEL = (
    "sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05"
)
FA = "sherpa-onnx-v2.0.1-wasm-fa-english-mfa-v3.1.0"

SOURCES = [
    (
        "v1.12.32",
        ASR,
        ".tar.bz2",
        "32e1ecfec964b97026d36ddc13a72bc0f51ff24e2379a46de3d2fc43b7120176",
        (
            "sherpa-onnx-asr.js",
            "sherpa-onnx-wasm-main-asr.js",
            "sherpa-onnx-wasm-main-asr.wasm",
        ),
    ),
    (
        "asr-models",
        MODEL,
        ".tar.bz2",
        "8a6fca056e1a342546edd78be4d50274e2c01898e7b8ae8fc336f6410319c399",
        (
            "encoder.int8.onnx",
            "decoder.onnx",
            "joiner.int8.onnx",
            "tokens.txt",
            "bpe.model",
        ),
    ),
    (
        "v2.0.1",
        FA,
        ".zip",
        "52a870349a8ec6a6dcb31da4b5cc8c1b577903ca42a65cdc94f1f8db194ab19f",
        (
            "sherpa-onnx-forced-aligner.js",
            "sherpa-onnx-wasm-main-fa.js",
            "sherpa-onnx-wasm-main-fa.wasm",
            "sherpa-onnx-wasm-main-fa.data",
        ),
    ),
]


def main(out: Path, local: Path | None = None) -> None:
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for i, (tag, name, ext, digest, members) in enumerate(SOURCES):
            archive = Path(tmp) / (name + ext)
            if local is None:
                urlretrieve(f"{BASE}/{tag}/{name}{ext}", archive)
            else:
                archive = (
                    local / ("browser.tar.bz2", "x-asr.tar.bz2", "browser-fa.zip")[i]
                )
            with archive.open("rb") as file:
                if hashlib.file_digest(file, "sha256").hexdigest() != digest:
                    raise ValueError(f"Unexpected checksum for {name}")

            def copy(member):
                stream = (
                    source.open(member) if ext == ".zip" else source.extractfile(member)
                )
                with stream, (out / member.rsplit("/", 1)[-1]).open("wb") as target:
                    shutil.copyfileobj(stream, target)

            if ext == ".zip":
                with zipfile.ZipFile(archive) as source:
                    for member in members:
                        copy(f"{name}/{member}")
            else:
                with tarfile.open(archive, "r:bz2") as source:
                    for member in source:
                        if member.isfile() and member.name.removeprefix("./").split(
                            "/"
                        ) == [name, Path(member.name).name]:
                            if Path(member.name).name in members:
                                copy(member.name)
            if any(not (out / member).is_file() for member in members):
                raise ValueError(f"Missing expected files in {name}")

    # The browser runtime is independent of the demo's unrelated default weights.
    script = out / "sherpa-onnx-wasm-main-asr.js"
    text = script.read_text()
    first = text.index("if(!Module.expectedDataFileDownloads)")
    last = text.index("var moduleOverrides", first)
    if 'loadPackage({"files":' not in text[first:last]:
        raise ValueError("Unexpected compiled demo preload format")
    script.write_text(text[:first] + text[last:])

    # Loaded together by the worker. Keep old JS and WASM browser cache
    # entries from mixing with this runtime without invalidating model weights.
    for name in SOURCES[0][4]:
        stem, suffix = name.rsplit(".", 1)
        (out / name).rename(out / f"{stem}-v1.12.32.{suffix}")

    # The alignment helper's exports otherwise assume a DOM window.
    script = out / "sherpa-onnx-forced-aligner.js"
    text = script.read_text().replace(
        "window.ForcedAligner", "globalThis.ForcedAligner"
    )
    script.write_text(text.replace("window.OfflineStream", "globalThis.OfflineStream"))

    files = {p.name: p.stat().st_size for p in out.iterdir() if p.is_file()}
    (out / "manifest.json").write_text(
        json.dumps({"revision": "x-asr-160-mfa-3.1.0", "files": files}) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)

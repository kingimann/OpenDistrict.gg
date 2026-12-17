"""Verify and extract the OpenDistrict client update without installing it."""
import argparse
from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

NAME = "OpenDistrict-Volume"
SIZE = 312740402
SHA256 = "2fdde695280019e96beeceab8ba0948d7f1415b7126765ef23153b2fd436429a"
FILES = 1770
URL = "https://raw.githubusercontent.com/kingimann/OpenDistrict.gg/refs/heads/assets/opendistrict-volume/volume-pack/"
LOCAL = Path(__file__).resolve().parent / "parts"


@contextmanager
def part(source, index):
    name = f"{index:04d}.bin"
    if source == "git":
        with subprocess.Popen(["git", "cat-file", "blob", "FETCH_HEAD:volume-pack/parts/" + name],
                              stdout=subprocess.PIPE) as proc:
            yield proc.stdout
            if proc.wait():
                raise ValueError(f"Missing {name} in FETCH_HEAD. Fetch the delivery branch first.")
    elif source == "web":
        with urllib.request.urlopen(URL + "parts/" + name, timeout=90) as stream:
            yield stream
    else:
        with (LOCAL / name).open("rb") as stream:
            yield stream


def assemble(archive, source):
    digest = hashlib.sha256()
    index = 0
    while archive.tell() < SIZE:
        before = archive.tell()
        with part(source, index) as stream:
            while True:
                data = stream.read(1024 * 1024)
                if not data:
                    break
                if archive.tell() + len(data) > SIZE:
                    raise ValueError("Extra bytes in archive")
                digest.update(data)
                archive.write(data)
        if archive.tell() == before:
            raise ValueError(f"Empty part {index:04d}")
        index += 1
    if digest.hexdigest() != SHA256:
        raise ValueError("SHA-256 mismatch. Check the source and try again.")
    print(f"Verified {archive.tell()} bytes, SHA-256 {SHA256}")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("parent", type=Path, help="Existing directory outside the game")
    args.add_argument("--source", choices=["git", "local", "web"],
                      default="local" if LOCAL.is_dir() else "git",
                      help="Read from FETCH_HEAD, the adjacent parts directory, or GitHub")
    opt = args.parse_args()
    parent = opt.parent.resolve(strict=True)
    dest = parent / NAME
    if not parent.is_dir() or os.path.lexists(dest):
        raise ValueError(f"Need an existing parent and a fresh destination at {dest}")
    with tempfile.TemporaryDirectory(dir=parent) as stage:
        with tempfile.TemporaryFile(dir=stage) as archive:
            assemble(archive, opt.source)
            with zipfile.ZipFile(archive) as pack:
                entries = pack.infolist()
                if len(entries) != FILES or len(set(pack.namelist())) != FILES:
                    raise ValueError("Unexpected file count or duplicate entry")
                for info in entries:
                    pieces = info.filename.split("/")
                    if (pieces[0] != NAME or len(pieces) < 2 or "\\" in info.filename
                            or ":" in info.filename or any(p in ("", ".", "..") for p in pieces)
                            or not stat.S_ISREG(info.external_attr >> 16)):
                        raise ValueError("Unexpected ZIP path or file type")
                pack.extractall(stage)
        if os.path.lexists(dest):
            raise ValueError(f"Destination already exists at {dest}")
        (Path(stage) / NAME).rename(dest)
    print(f"Extracted {FILES} files to {dest}. No game files changed.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        sys.exit(f"Stopped. {error}")

# Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
# SPDX-License-Identifier: MIT
"""piistrip on the command line.

    piistrip strip   letter.txt --key key.json > stripped.txt
    piistrip restore answer.txt --key key.json > restored.txt

The text comes from the file, or from standard input when the file is "-" or
left out. `strip` writes the key file; if the key file is already there, the
details in it keep their labels and new ones are added.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import sys
from pathlib import Path

from . import __version__, parse_key, restore_text, strip_text
from .pseudonymise import Key


def _read(path: str) -> str:
    if path == "-":
        return sys.stdin.read()
    return Path(path).read_text(encoding="utf-8")


def _write(path: str, text: str) -> None:
    if path == "-":
        sys.stdout.write(text)
    else:
        Path(path).write_text(text, encoding="utf-8")


# Windows keeps no owner-only mode on a file: a file there is as private as its folder.
_NO_FILE_MODES = os.name == "nt"

_FOLDER_NOTE = (
    "Note: on Windows the key file gets the permissions of its folder. "
    "Keep it in a folder only you can read: it holds the real details."
)


def _save_key(path: Path, key: Key) -> None:
    """Write the key so only this user can read it: it holds the real details."""
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(key, handle, ensure_ascii=False, indent=1)
    # A file system without permissions (Windows) refuses: the file is still written.
    with contextlib.suppress(OSError):
        os.chmod(path, 0o600)
    if _NO_FILE_MODES:
        print(_FOLDER_NOTE, file=sys.stderr)


def _lines(path: str | None) -> list[str]:
    """The lines of a word-list file that are not empty."""
    if not path:
        return []
    return [line.strip() for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="piistrip", description="Take the personal details out of text, and put them back from a key.")
    parser.add_argument("--version", action="version", version=f"piistrip {__version__}")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, words in (("strip", "replace the personal details with labels"), ("restore", "turn the labels back into the details")):
        command = commands.add_parser(name, help=words)
        command.add_argument("file", nargs="?", default="-", help='the text file, or "-" for standard input (the default)')
        command.add_argument("--key", required=True, help="the key file: written by strip, read by restore")
        command.add_argument("-o", "--output", default="-", help='where to write the result, or "-" for standard output (the default)')
    strip_command = commands.choices["strip"]
    strip_command.add_argument("--dates", action="store_true", help="also take out every date, not only a date of birth")
    strip_command.add_argument("--urls", action="store_true", help="also take out every web address")
    strip_command.add_argument(
        "--companies", action="store_true", help="also take out company names that end in a legal form, such as (Pty) Ltd or Inc."
    )
    strip_command.add_argument(
        "--always", metavar="FILE", help="a file of your own words to take out wherever they appear, one on each line"
    )
    strip_command.add_argument("--never", metavar="FILE", help="a file of words to leave alone, one on each line")
    args = parser.parse_args(argv)

    key_path = Path(args.key)
    try:
        text = _read(args.file)
        earlier = parse_key(key_path.read_text(encoding="utf-8")) if key_path.exists() else None
        always = _lines(args.always) if args.command == "strip" else []
        never = _lines(args.never) if args.command == "strip" else []
    except (OSError, ValueError) as error:
        print(f"piistrip: {error}", file=sys.stderr)
        return 1

    if args.command == "strip":
        done = strip_text(text, earlier, dates=args.dates, urls=args.urls, companies=args.companies, always=always, never=never)
        _save_key(key_path, done.key)
        _write(args.output, done.text)
        print(
            f"piistrip: {sum(done.counts.values())} places replaced, {len(done.key['entries'])} details in {key_path}."
            " Read the result before you send it: not every detail is found.",
            file=sys.stderr,
        )
        return 0

    if earlier is None:
        print(f"piistrip: no key file at {key_path}", file=sys.stderr)
        return 1
    back = restore_text(text, earlier)
    _write(args.output, back.text)
    note = f" Not in this key, left as they are: {', '.join(back.unknown)}." if back.unknown else ""
    print(f"piistrip: {back.restored} labels turned back.{note}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())

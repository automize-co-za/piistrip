# Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
# SPDX-License-Identifier: MIT
"""Find names.

A name has no shape, so it is found from the words around it ("Mr", "Dear",
"Name:", "My name is", "Kind regards"), from who speaks in a chat, from the
name lists and scorer in names.py, and from the names in email addresses.
The patterns are in rules.json.

Kept line for line with web/engine/find-names.mjs.
"""

from __future__ import annotations

import re
from typing import Optional

from ._base import NOT_NAMES, PLACES, Finding, Span, pattern, spans, tail_spans
from ._jsre import compile_js, split_ws
from .names import name_kind, name_likeness


def find_names(text: str) -> list[Finding]:
    """Names: after a title, a label, "Dear" or a sign-off, in an email address, and runs the name lists back up."""
    found = [
        *_context_names(text), *_intro_names(text), *_speaker_names(text), *_listed_names(text), *_email_names(text),
        *_lone_names(text),
    ]
    found.extend(_list_neighbours(text, found))

    out: list[Finding] = []
    for start, _end, run in found:
        name = _trim_name(run)
        if not name:
            continue
        at = text.find(name, start)
        if at < 0:
            continue
        out.append(Finding(at, at + len(name), "name", name))
    return out


# ------------------------------------------------------------- the finders


def _context_names(text: str) -> list[Span]:
    """A name where the words before it say one comes: "Mr", "Name:", "Dear", "From:", a sign-off."""
    return [
        *tail_spans(text, pattern("name_titled")),
        *tail_spans(text, pattern("name_labelled")),
        *tail_spans(text, pattern("name_greeted")),
        *[s for s in tail_spans(text, pattern("name_header")) if _looks_like_a_name(s[2])],
        *[s for s in tail_spans(text, pattern("name_sign_off")) if _looks_like_a_name(s[2])],
    ]


def _intro_names(text: str) -> list[Span]:
    """A name after words that introduce one.

    After "My name is" any capitalised words count; after weaker words
    ("this is", "by", "thanks") the lists must be sure of one of them, so
    "by Friday" stays; after "I am", two words that both look like
    names count too, and "I am Happy" stays.
    """

    def listed(run: str) -> bool:
        return _looks_like_a_name(run) and _has_sure_name(run)

    def full_name(run: str) -> bool:
        # Two or more words that all look like names are a full name, known to the lists or not: "I'm Abelardo Trevisano".
        parts = _name_words(run)
        return len(parts) >= 2 and all(w.lower() not in NOT_NAMES and name_likeness(w) >= 0.5 for w in parts)

    return [
        *tail_spans(text, pattern("name_intro_strong")),
        *(s for s in tail_spans(text, pattern("name_intro_self")) if listed(s[2]) or full_name(s[2])),
        *(s for s in tail_spans(text, pattern("name_intro_weak")) if listed(s[2])),
    ]


def _speaker_names(text: str) -> list[Span]:
    """Who speaks, in a script or a chat: "Lisa: Remember me?".

    Only a first name the lists are sure of, so "Note:" and "Subject:" stay.
    """
    return [s for s in tail_spans(text, pattern("name_speaker")) if _sure_first(s[2])]


def _lone_names(text: str) -> list[Span]:
    """A first name on its own, with nothing around it to say so: "Remember me, Nathan?".

    Only one the lists are sure of: not also an everyday word ("Will",
    "Grace") and not also a place ("Georgia", "Florence").
    """
    return [
        s for s in spans(text, pattern("name_lone"))
        if _sure_first(s[2]) and s[2].lower() not in NOT_NAMES and s[2].lower() not in PLACES
        and not _is_place(text, s)
    ]


def _listed_names(text: str) -> list[Span]:
    """Names with nothing around them to say so: "Jennifer Martinez", "J. Miller", "JOHN SMITH", "Smith, John"."""
    out: list[Span] = []
    for span in spans(text, pattern("name_run")):
        out.extend(s for s in map(_without_lead_word, _without_titles(span)) if _is_name_run(s[2]) and not _is_place(text, s))
    out.extend(s for s in spans(text, pattern("name_initials")) if _is_initialled_name(s[2]))
    out.extend(s for s in spans(text, pattern("name_capitals")) if _is_capitals_name(s[2]))
    out.extend(s for s in _reversed_spans(text) if _is_reversed_name(s[2]))
    return out


# How far back to look for the capitalised word that rules out "Smith, John".
_BEFORE = 200


def _reversed_spans(text: str) -> list[Span]:
    """ "Smith, John", but not inside a list of full names: "Emily Johnson, Emily Davis" has "Johnson, Emily" in it.

    Python's ``re`` has no look-behind of varying length, so the "no
    capitalised word just before" rule is checked here, one start at a time.
    """
    compiled = pattern("name_reversed")
    not_after = pattern("name_reversed_not_after")
    out: list[Span] = []
    pos = 0
    while True:
        m = compiled.search(text, pos)
        if not m:
            return out
        if not_after.search(text[max(0, m.start() - _BEFORE):m.start()]):
            pos = m.start() + 1
            continue
        out.append((m.start(), m.end(), m.group()))
        pos = m.end()


def _list_neighbours(text: str, found: list[Span]) -> list[Span]:
    """A name in a list next to a name already found ("Grace Okonkwo, Will Smith")."""
    out: list[Span] = []
    after = pattern("name_neighbour")
    for _start, end, _run in found:
        m = after.match(text[end : end + 120])
        run = m.group(1) if m else None
        if not m or not run or not all(_known(w) for w in _name_words(run)):
            continue
        start = end + len(m.group()) - len(run)
        out.append((start, start + len(run), run))
    return out


def _email_names(text: str) -> list[Span]:
    """ "John Smith" wherever the text has it, when an email address in the text is john.smith@..."""
    out: list[Span] = []
    for m in pattern("name_in_email").finditer(text):
        a, b = m.group(1), m.group(2)
        if not (_sure_first(a) or _sure_surname(b)):
            continue
        out.extend(spans(text, compile_js(r"(?<![\p{L}])" + re.escape(a) + r"[ \t]+" + re.escape(b) + r"(?![\p{L}])", True)))
    return out


# ---------------------------------------------------- is this run a name?


def _bare(word: str) -> str:
    """A word without one trailing full stop."""
    return word[:-1] if word.endswith(".") else word


def _trim_name(run: str) -> Optional[str]:
    """Drop edge words that are not names ("John Smith Invoice"); None if nothing name-like is left."""
    words = split_ws(run)

    def not_name(w: str) -> bool:
        return _bare(w.lower()) in NOT_NAMES

    while words and not_name(words[-1]):
        words.pop()
    while words and not_name(words[0]):
        words.pop(0)
    if not words:
        return None
    # At least one real word, not only initials ("S.I.").
    if not any(len(_bare(w)) > 1 and "." not in w for w in words):
        return None
    return " ".join(words)


_NOT_SPACE = compile_js(r"\S+")


def _without_lead_word(span: Span) -> Span:
    """A run without a first word that is no first name, when the rest opens with a sure one: "Ask Fiona Smith" -> "Fiona Smith".

    A sentence often opens with a capitalised everyday word. Without this
    the run fails as a whole and only "Fiona" is taken, which leaves "Smith".
    """
    start, end, run = span
    m = _LEAD_WORD.match(run)
    if not m or name_kind(m.group(1)).first:
        return span
    rest = run[m.end() :]
    return (start + m.end(), end, rest) if _sure_first(split_ws(rest)[0]) and _is_name_run(rest) else span


def _without_titles(span: Span) -> list[Span]:
    """A run cut where a word is no name ("Sales Director Jennifer Martinez" -> "Jennifer Martinez")."""
    start, _end, run = span
    out: list[Span] = []
    piece: list[tuple[int, str]] = []

    def flush() -> None:
        if len(piece) > 1:
            first_at = piece[0][0]
            last_at, last_word = piece[-1]
            out.append((start + first_at, start + last_at + len(last_word), run[first_at : last_at + len(last_word)]))
        piece.clear()

    for m in _NOT_SPACE.finditer(run):
        if _bare(m.group().lower()) in NOT_NAMES:
            flush()
        else:
            piece.append((m.start(), m.group()))
    flush()
    return out


def _is_place(text: str, span: Span) -> bool:
    """A place, not a person: the run starts with "San" or "Los", or comes straight after one."""
    return bool(pattern("place_first").search(span[2]) or pattern("place_before").search(text[max(0, span[0] - 8):span[0]]))


def _name_words(run: str) -> list[str]:
    """The words of a name, without "van", "de" and initials."""
    return [w for w in split_ws(run) if len(_bare(w)) > 1 and not pattern("particle_word").match(w)]


def _sure_first(word: Optional[str]) -> bool:
    """A first name that is not also an everyday word."""
    if word is None:
        return False
    k = name_kind(word)
    return k.first and not k.word


def _sure_surname(word: Optional[str]) -> bool:
    """A surname that is not also an everyday word."""
    if word is None:
        return False
    k = name_kind(word)
    return k.surname and not k.word


def _likely_surname(word: Optional[str]) -> bool:
    """A surname, or a word that looks like one."""
    if word is None:
        return False
    k = name_kind(word)
    return (k.surname or k.first) and name_likeness(word) >= 0.5


def _known(word: str) -> bool:
    k = name_kind(word)
    return k.first or k.surname


def _has_sure_name(run: str) -> bool:
    """A name with a word the lists are sure of."""
    return any(_sure_first(w) or _sure_surname(w) for w in _name_words(run))


def _is_name_run(run: str) -> bool:
    """ "Jennifer Martinez", "Mark Johnson", "Oyelaran Johnson"."""
    words = _name_words(run)
    if len(words) < 2:
        return False
    first, last = words[0], words[-1]
    if first.lower() in NOT_NAMES:
        return False
    if _sure_first(first):
        return True
    if name_kind(first).first:
        return _sure_surname(last) or _likely_surname(last)
    return _sure_surname(last) and name_likeness(first) >= 0.7


def _is_initialled_name(run: str) -> bool:
    """ "J. Miller", "J.P. de la Cruz"."""
    words = _name_words(run)
    return _sure_surname(words[-1] if words else None) or any(pattern("particle_word").match(w) for w in split_ws(run))


def _is_capitals_name(run: str) -> bool:
    """ "JOHN SMITH": only with a first name and a surname the lists know."""
    words = _name_words(run)
    return len(words) >= 2 and _sure_first(words[0]) and name_kind(words[-1]).surname


_COMMA_SPACE = compile_js(r",\s+")
_LEAD_WORD = compile_js(r"^(\p{Lu}\p{Ll}+)\s+(?=\S+\s+\S)")


def _is_reversed_name(run: str) -> bool:
    """ "Smith, John": a surname, a comma, a first name."""
    parts = _COMMA_SPACE.split(run)
    surname = parts[0]
    first = parts[1] if len(parts) > 1 else None
    return surname != first and name_kind(surname).surname and _sure_first(first)


def _looks_like_a_name(run: str) -> bool:
    """Words after "From:" or a sign-off that look like a name, not "The Finance Team"."""
    words = _name_words(_trim_name(run) or "")
    if not words:
        return False
    known = [w for w in words if _known(w)]
    return len(known) > 0 and all(w in known or name_likeness(w) >= 0.6 for w in words)

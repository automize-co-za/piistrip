# Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
# SPDX-License-Identifier: MIT
"""Turn personal details into labels, the same label every time.

"John Smith" is [Name 1] wherever it appears, and next time too when the key
from this time is loaded first.

  entities_from()  groups the finds of detect.py into the details found
                   (one per person, address, number...), for review.
  assign_labels()  gives each accepted detail its label, keeping the ones a
                   loaded key already has.
  replace_all()    writes the labels into the text: every place the detail's
                   text appears, not only where it was found, so a name found
                   after "Dear" is also replaced in the body.
  restore_matches() finds the labels a key can turn back.

The key is never sent anywhere: the person keeps it. Without it a label
cannot be turned back into the detail.

This file is kept line for line with web/engine/pseudonymise.mjs.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from ._jsre import compile_js, one_space, split_ws, trim
from ._rules import RULES
from ._base import LABELS, Finding, fill


@dataclass
class Entity:
    """One detail found: a person's name, an address, an ID number.

    `values` are the ways it is written ("(312) 555-0180", "312-555-0180").
    Set `accepted` to False to leave it in the text as it is.
    """

    id: str
    type: str
    key: str
    values: list[str] = field(default_factory=list)
    count: int = 0
    accepted: bool = True
    manual: bool = False
    cell: bool = False
    parent: Optional[str] = None


# A key is plain data, so it can be saved as JSON and read by the browser
# version too: {"kind", "version", "created", "entries": [{"label", "type",
# "key", "values"}]}. The kind keeps its first name so older keys still load.
Key = dict[str, Any]
KEY_KIND = "automize-pseudonym-key"

# One matcher: a pattern, and the label for each way of writing it finds.
Matcher = tuple[re.Pattern[str], dict[str, str]]
Match = tuple[int, int, str]

# Types matched in any letter case. The rest are numbers and codes.
CASELESS = frozenset(["name", "address", "email", "postcode", "uk_ni", "iban", "passport", *RULES["caseless"]])

_DOTS_COMMAS = re.compile(r"[.,]")
_SPACE_DASH = compile_js(r"[\s-]")
_STARTS_UPPER = compile_js(r"^\p{Lu}")
# A label as written in text. A model often turns the straight apostrophe of "[Driver's license 1]" into a curly one.
_LABEL = compile_js(r"\[[\p{L}'’ ]+ \d+[a-z]?\]")
_LABEL_NUMBER = compile_js(r" (\d+)\]$")


def _phone_key(v: str) -> str:
    # A phone number is its digits, with +44 / +27 read as the leading 0.
    d = re.sub(r"[^0-9]", "", v)
    if d.startswith("44") and len(d) == 12:
        d = "0" + d[2:]
    if d.startswith("27") and len(d) == 11:
        d = "0" + d[2:]
    return d


def _name_key(v: str) -> str:
    # "Martinez, Jennifer" is "Jennifer Martinez".
    parts = v.split(",")
    ordered = parts[1] + " " + parts[0] if len(parts) == 2 and trim(parts[1]) else v
    return _loose_key(ordered)


def _loose_key(v: str) -> str:
    return trim(one_space(_DOTS_COMMAS.sub(" ", v.lower())))


_COMPANY_TAIL = compile_js(fill(RULES["patterns"]["company_tail"]))


def _company_key(v: str) -> str:
    # "Acme Holdings (Pty) Ltd" is "Acme Holdings": the legal ending does not count.
    return _loose_key(_COMPANY_TAIL.sub("", v))


def _as_written(v: str) -> str:
    # Every character counts, and so does its case.
    return v


# How each kind of detail is compared. A kind not here is compared in upper case without spaces or dashes.
_KEY_OF: dict[str, Callable[[str], str]] = {
    "phone": _phone_key,
    "name": _name_key,
    "address": _loose_key,
    "company": _company_key,
    "email": str.lower,
    "dob": one_space,
    "date": one_space,
    "gps": one_space,
    "custom": lambda v: one_space(v.lower()),
    "secret": _as_written,
    "url": _as_written,
}


def key_of(kind: str, value: str) -> str:
    """What makes two ways of writing a detail the same detail.

    Case, spacing and punctuation do not count; a phone number is its
    digits, with +44 / +27 read as the leading 0.
    """
    v = trim(value)
    compare = _KEY_OF.get(kind)
    return compare(v) if compare else _SPACE_DASH.sub("", v.upper())


def entities_from(findings: list[Finding]) -> list[Entity]:
    """The details in a set of finds, in the order first found."""
    by_id: dict[str, Entity] = {}
    for f in findings:
        key = key_of(f.type, f.value)
        if not key:
            continue
        entity_id = f.type + ":" + key
        e = by_id.get(entity_id)
        if e is None:
            e = by_id[entity_id] = Entity(id=entity_id, type=f.type, key=key)
        if f.value not in e.values:
            e.values.append(f.value)
        if f.cell:
            e.cell = True
        e.count += 1
    return _fold_name_parts(list(by_id.values()))


def _ordered_name_parts(e: Entity) -> list[tuple[str, str]]:
    """The words of a full name that can stand as parts: lower case and as written, in order."""
    for value in e.values:
        words = [w for w in split_ws(value) if len(w.replace(".", "")) > 2 and _STARTS_UPPER.search(w)]
        if len(words) < 2:
            continue
        out: list[tuple[str, str]] = []
        seen: set[str] = set()
        for w in words:
            low = w.lower()
            if low not in seen:
                seen.add(low)
                out.append((low, w))
        return out
    return []


def _fold_name_parts(entities: list[Entity]) -> list[Entity]:
    """Link a name part ("Dan", "Refilwe") to the one full name it belongs to.

    The part keeps its own entity, label and words; its key entry points at the
    full name's label so restoring puts back the words that were there. Not a
    whole cell under a name column, and not a word two people share.
    """
    parts = name_parts(entities)
    by_key = {e.key: e for e in entities if e.type == "name"}
    added: list[Entity] = []
    for e in entities:
        if e.type != "name" or not e.accepted:
            continue
        for word, spelling in _ordered_name_parts(e):
            if parts.get(word) != e.id:
                continue
            existing = by_key.get(word)
            if existing is not None:
                if existing is e or existing.cell or existing.parent is not None:
                    continue
                existing.parent = e.id
                continue
            part = Entity(id="name:" + word, type="name", key=word, values=[spelling], count=0, accepted=True, parent=e.id)
            by_key[word] = part
            added.append(part)
    return [*entities, *added]


def manual_entity(kind: str, value: str) -> Optional[Entity]:
    """A detail the person typed in themselves ("this one was missed")."""
    v = trim(value)
    key = key_of(kind, v)
    if not key:
        return None
    return Entity(id=kind + ":" + key, type=kind, key=key, values=[v], count=0, accepted=True, manual=True)


def name_parts(entities: list[Entity]) -> dict[str, str]:
    """Each part of a multi-word name on its own ("Smith" for "John Smith"), when only one person has it."""
    owners: dict[str, set[str]] = {}
    for e in entities:
        if e.type != "name" or not e.accepted:
            continue
        for value in e.values:
            words = [w for w in split_ws(value) if len(w.replace(".", "")) > 2 and _STARTS_UPPER.search(w)]
            if len(words) < 2:
                continue
            for w in words:
                owners.setdefault(w.lower(), set()).add(e.id)
    return {word: next(iter(ids)) for word, ids in owners.items() if len(ids) == 1}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@dataclass
class _LabelBook:
    entries: list[dict[str, Any]]
    by_id: dict[str, dict[str, Any]]
    labels: dict[str, str]


def _add_values(entry: dict[str, Any], entity: Entity) -> None:
    for v in entity.values:
        if v not in entry["values"]:
            entry["values"].append(v)


def _top_entry(entity: Entity, book: _LabelBook, next_number: dict[str, int], text: str) -> dict[str, Any]:
    n = next_number.get(entity.type, 0) + 1
    # A label the text already holds is passed over: putting back must not fill in one that was there from the start.
    while f"[{LABELS[entity.type]} {n}]" in text:
        n += 1
    next_number[entity.type] = n
    entry: dict[str, Any] = {"label": f"[{LABELS[entity.type]} {n}]", "type": entity.type, "key": entity.key, "values": []}
    book.by_id[entity.id] = entry
    book.entries.append(entry)
    return entry


def _used_part_letters(entries: list[dict[str, Any]], parent_label: str) -> set[str]:
    used: set[str] = set()
    for entry in entries:
        if entry.get("of") == parent_label:
            m = re.search(r"([a-z])\]$", entry["label"])
            if m:
                used.add(m.group(1))
    return used


def _add_part_label(child: Entity, parent_label: str, book: _LabelBook, used: set[str], text: str) -> None:
    existing = book.by_id.get(child.id)
    if existing is not None:
        _add_values(existing, child)
        book.labels[child.id] = existing["label"]
        return
    letter = next(
        (c for c in "abcdefghijklmnopqrstuvwxyz" if c not in used and parent_label[:-1] + c + "]" not in text),
        None,
    )
    if letter is None:
        return
    used.add(letter)
    entry: dict[str, Any] = {
        "label": parent_label[:-1] + letter + "]",
        "type": child.type,
        "key": child.key,
        "values": list(child.values),
        "of": parent_label,
    }
    book.by_id[child.id] = entry
    book.entries.append(entry)
    book.labels[child.id] = entry["label"]


def assign_labels(entities: list[Entity], key: Optional[Key] = None, text: str = "") -> tuple[dict[str, str], Key]:
    """Labels for the accepted details, and the key that holds them.

    A detail the key already has keeps its label; a new one gets the next
    number of its kind, in the order given. A single name part grouped with
    a full name gets a linked label such as [Name 1a], in the order the parts
    appear in that full name. A label that `text` already holds ("[Name 1]"
    in text that was stripped before, without its key) is passed over, so
    that putting back never fills in a label that was there from the start.
    """
    entries: list[dict[str, Any]] = [{**old, "values": list(old["values"])} for old in key["entries"]] if key else []
    book = _LabelBook(entries=entries, by_id={old["type"] + ":" + old["key"]: old for old in entries}, labels={})
    next_number: dict[str, int] = {}
    for old in entries:
        m = _LABEL_NUMBER.search(old["label"])
        next_number[old["type"]] = max(next_number.get(old["type"], 0), int(m.group(1)) if m else 0)

    accepted = [e for e in entities if e.accepted]
    top = [e for e in accepted if not e.parent]
    for entity in top:
        entry = book.by_id.get(entity.id) or _top_entry(entity, book, next_number, text)
        _add_values(entry, entity)
        book.labels[entity.id] = entry["label"]

    for parent in top:
        parent_label = book.labels.get(parent.id)
        if not parent_label:
            continue
        order = {word: i for i, (word, _spelling) in enumerate(_ordered_name_parts(parent))}
        children = [e for e in accepted if e.parent == parent.id]
        children.sort(key=lambda e: order.get(e.key, len(order)))
        used = _used_part_letters(book.entries, parent_label)
        for child in children:
            _add_part_label(child, parent_label, book, used, text)

    created = key["created"] if key else _now()
    return book.labels, {"kind": KEY_KIND, "version": 1, "created": created, "entries": entries}


def _value_pattern(value: str) -> str:
    """A pattern for one way of writing a detail: any run of spaces matches any other."""
    escaped = re.sub(r"[.*+?^${}()|\[\]\\]", lambda m: "\\" + m.group(), trim(value))
    return compile_js(r"\s+").sub(lambda _m: r"\s+", escaped)


def build_matchers(entities: list[Entity], labels: dict[str, str]) -> list[Matcher]:
    """Every way of writing every accepted detail, longest first so "John Smith" wins over "John"."""
    caseless: dict[str, str] = {}
    exact: dict[str, str] = {}
    for e in entities:
        label = labels.get(e.id)
        if not label:
            continue
        for v in e.values:
            t = one_space(trim(v))
            if len(t) < 2:
                continue
            # The first detail to claim a way of writing keeps it.
            if e.type in CASELESS:
                caseless.setdefault(t.lower(), label)
            else:
                exact.setdefault(t, label)
    for word, entity_id in name_parts(entities).items():
        label = labels.get(entity_id)
        if label and word not in caseless:
            caseless[word] = label

    out: list[Matcher] = []

    def make(lookup: dict[str, str], ignore_case: bool) -> None:
        values = sorted(lookup, key=len, reverse=True)
        for i in range(0, len(values), 1500):
            chunk = values[i : i + 1500]
            pattern = r"(?<![\p{L}\p{N}])(?:" + "|".join(_value_pattern(v) for v in chunk) + r")(?![\p{L}\p{N}])"
            out.append((compile_js(pattern, ignore_case), {v: lookup[v] for v in chunk}))

    make(caseless, True)
    make(exact, False)
    return out


def matches_in(text: str, matchers: list[Matcher]) -> list[Match]:
    """The places in `text` a matcher finds, without overlaps: (start, end, label).

    Where two overlap the longer one is kept, so a company ("Martinez
    Holdings Ltd") wins over a person's surname inside it.
    """
    every: list[Match] = []
    for pattern, lookup in matchers:
        for m in pattern.finditer(text):
            norm = one_space(m.group())
            label = lookup.get(norm) or lookup.get(norm.lower())
            if label:
                every.append((m.start(), m.end(), label))
    found: list[Match] = []
    for start, end, label in sorted(every, key=lambda f: f[0] - f[1]):  # longest first; sorted() keeps the order among equals
        if not any(start < f_end and f_start < end for f_start, f_end, _ in found):
            found.append((start, end, label))
    return sorted(found, key=lambda f: f[0])


def _write(text: str, matches: list[Match]) -> str:
    out: list[str] = []
    at = 0
    for start, end, replacement in matches:
        out.append(text[at:start])
        out.append(replacement)
        at = end
    out.append(text[at:])
    return "".join(out)


def replace_all(text: str, matchers: list[Matcher]) -> str:
    """`text` with every accepted detail replaced by its label."""
    return _write(text, matches_in(text, matchers))


def count_labels(texts: list[str], matchers: list[Matcher]) -> dict[str, int]:
    """How many times each label is written across `texts`."""
    counts: dict[str, int] = {}
    for t in texts:
        for _start, _end, label in matches_in(t, matchers):
            counts[label] = counts.get(label, 0) + 1
    return counts


def _key_entry(e: object) -> Optional[dict[str, Any]]:
    """One entry of a key file, or None when it is not one this version can read."""
    if not isinstance(e, dict):
        return None
    label, kind, key, values = e.get("label"), e.get("type"), e.get("key"), e.get("values")
    if not isinstance(label, str) or not isinstance(kind, str) or kind not in LABELS:
        return None
    if not isinstance(key, str) or not isinstance(values, list):
        return None
    entry: dict[str, Any] = {"label": label, "type": kind, "key": key, "values": [v for v in values if isinstance(v, str)]}
    parent = e.get("of")
    if isinstance(parent, str):
        entry["of"] = parent
    return entry


def parse_key(text: str) -> Key:
    """A key from its JSON, checked. Raises ValueError with a message a person can read."""
    try:
        data = json.loads(text)
    except (ValueError, TypeError):
        data = None
    if not isinstance(data, dict) or data.get("kind") != KEY_KIND or not isinstance(data.get("entries"), list):
        raise ValueError("That is not a key file made by piistrip.")
    entries = [entry for entry in map(_key_entry, data["entries"]) if entry is not None]
    created = data["created"] if isinstance(data.get("created"), str) else _now()
    return {"kind": KEY_KIND, "version": 1, "created": created, "entries": entries}


def restore_matches(text: str, key: Key) -> tuple[list[Match], list[str]]:
    """Where the labels the key knows are, each with the detail to put back, and the labels it does not know."""
    by_label = {e["label"]: (e["values"][0] if e["values"] else "") for e in key["entries"]}
    matches: list[Match] = []
    unknown: list[str] = []
    for m in _LABEL.finditer(text):
        value = by_label.get(m.group(), by_label.get(m.group().replace("’", "'")))
        if value is None:
            if m.group() not in unknown:
                unknown.append(m.group())
            continue
        matches.append((m.start(), m.end(), value))
    return matches, unknown


def restore(text: str, key: Key) -> tuple[str, int, list[str]]:
    """`text` with the labels turned back, how many were, and the labels the key does not know."""
    matches, unknown = restore_matches(text, key)
    return _write(text, matches), len(matches), unknown

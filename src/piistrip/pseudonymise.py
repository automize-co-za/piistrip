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
_LABEL = compile_js(r"\[[\p{L}'’ ]+ \d+\]")
_LABEL_NUMBER = compile_js(r" (\d+)\]$")
_HAS_SPACE = compile_js(r"\s")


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


def _fold_name_parts(entities: list[Entity]) -> list[Entity]:
    """A name found on its own ("Dear Refilwe") that is part of exactly one full name found is that person."""
    parts = name_parts(entities)
    by_id = {e.id: e for e in entities}
    kept: list[Entity] = []
    for e in entities:
        only = e.values[0] if e.values else None
        if e.type != "name" or e.cell or len(e.values) != 1 or only is None or _HAS_SPACE.search(trim(only)):
            kept.append(e)
            continue
        owner = by_id.get(parts.get(trim(only).lower(), ""))
        if owner is None or owner is e:
            kept.append(e)
            continue
        owner.values.append(only)
        owner.count += e.count
    return kept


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


def assign_labels(entities: list[Entity], key: Optional[Key] = None, text: str = "") -> tuple[dict[str, str], Key]:
    """Labels for the accepted details, and the key that holds them.

    A detail the key already has keeps its label; a new one gets the next
    number of its kind, in the order given. A label that `text` already
    holds ("[Name 1]" in text that was stripped before, without its key) is
    passed over, so that putting back never fills in a label that was
    there from the start.
    """
    entries: list[dict[str, Any]] = [{**old, "values": list(old["values"])} for old in key["entries"]] if key else []
    by_id = {old["type"] + ":" + old["key"]: old for old in entries}
    next_number: dict[str, int] = {}
    for old in entries:
        m = _LABEL_NUMBER.search(old["label"])
        next_number[old["type"]] = max(next_number.get(old["type"], 0), int(m.group(1)) if m else 0)

    labels: dict[str, str] = {}
    for entity in entities:
        if not entity.accepted:
            continue
        entry = by_id.get(entity.id)
        if entry is None:
            n = next_number.get(entity.type, 0) + 1
            while f"[{LABELS[entity.type]} {n}]" in text:
                n += 1
            next_number[entity.type] = n
            entry = {"label": f"[{LABELS[entity.type]} {n}]", "type": entity.type, "key": entity.key, "values": []}
            by_id[entity.id] = entry
            entries.append(entry)
        for v in entity.values:
            if v not in entry["values"]:
                entry["values"].append(v)
        labels[entity.id] = entry["label"]

    created = key["created"] if key else _now()
    return labels, {"kind": KEY_KIND, "version": 1, "created": created, "entries": entries}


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
    return {"label": label, "type": kind, "key": key, "values": [v for v in values if isinstance(v, str)]}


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

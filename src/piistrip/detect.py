# Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
# SPDX-License-Identifier: MIT
"""Find personal details in a piece of text.

Two kinds of finder:

  Numbers with a check built in (SA ID, NHS number, IBAN, card number) and
  fixed shapes (email, UK National Insurance number, UK postcode, phone).
  These are reliable: a match that fails its check is dropped.

  Names and street addresses, which have no shape (_find_names.py,
  _find_addresses.py). They miss some and catch some that are not, which is
  why every find should be shown to the person to accept or reject before
  anything is sent.

Every pattern and word list is in rules.json, which the browser version
reads too. Kept line for line with web/engine/detect.mjs; cases/cases.json
holds the two to the same answers.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, replace
from typing import Any, Callable, Optional

from ._base import LABELS, PRIORITY, Finding, Span, fill, label_group, spans, tail_spans
from ._find_addresses import find_addresses
from ._find_names import find_names
from ._jsre import compile_js, trim
from ._rules import RULES
from .checks import CHECKS, is_iban, is_nhs_number, is_sa_id, is_uk_ni, luhn

__all__ = [
    "LABELS", "Finding", "detect", "header_type", "is_iban", "is_nhs_number", "is_sa_id", "is_uk_ni", "luhn",
    "resolve_overlaps",
]


@dataclass(frozen=True)
class _Shape:
    """A shape of rules.json, ready to run."""

    type: str
    pattern: re.Pattern[str]
    read: Callable[[str, re.Pattern[str]], list[Span]]  # tail_spans when its last group is the detail
    weak: bool
    option: Optional[str]  # only when the caller asks for it: "dates", "urls", "companies"
    check: Optional[Callable[[str], bool]]


def _shape(rule: dict[str, Any]) -> _Shape:
    name = rule.get("check")
    if name and name not in CHECKS:
        raise ValueError(f"rules.json names a check that does not exist: {name}")
    labels = label_group(rule["labels"]) if rule.get("labels") else ""
    return _Shape(
        type=rule["type"],
        pattern=compile_js(fill(rule["pattern"].replace("{labels}", labels))),
        read=tail_spans if rule.get("group") is True else spans,
        weak=rule.get("weak") is True,
        option=rule.get("option"),
        check=CHECKS[name] if name else None,
    )


_SHAPES = [_shape(rule) for rule in RULES["shapes"]]
_HAS_LETTER_OR_NUMBER = compile_js(r"[\p{L}\p{N}]")


def detect(
    text: str, hint: Optional[str] = None, *, dates: bool = False, urls: bool = False, companies: bool = False
) -> list[Finding]:
    """Every personal detail found in `text`, without overlaps, in order.

    `hint` says what the whole text is, when the caller knows (a table cell
    under the header "Surname", say): the whole text is then one find.
    """
    cell = _whole_cell(text, hint) if hint else None
    if cell is not None:
        return cell
    names = find_names(text)
    shapes = [_company_proper(f, names) for f in _find_shapes(text, {"dates": dates, "urls": urls, "companies": companies})]
    return resolve_overlaps([*shapes, *_company_mentions(text, shapes), *find_addresses(text), *names])


def _whole_cell(text: str, hint: str) -> Optional[list[Finding]]:
    """The whole of a table cell as one find, because its header says what it holds.

    None when the cell is empty or too long to be one detail.
    """
    value = trim(text)
    if not 2 <= len(value) <= 200 or not _HAS_LETTER_OR_NUMBER.search(value):
        return None
    start = text.find(value)
    # A finder with a check that takes the whole text knows better than
    # the hint: an "ID number" that is an SA ID is an SA ID.
    own = next(
        (f for f in detect(value) if f.start == 0 and f.end == len(value) and PRIORITY[f.type] <= PRIORITY["sort_code"]),
        None,
    )
    return [Finding(start, start + len(value), own.type if own else hint, value, cell=True)]


def _find_shapes(text: str, options: dict[str, bool]) -> list[Finding]:
    """The finds of the shapes: numbers with a check, fixed shapes, and details that only count after their label."""
    out: list[Finding] = []
    for shape in _SHAPES:
        if shape.option and not options[shape.option]:
            continue
        for s, e, v in shape.read(text, shape.pattern):
            if shape.check is None or shape.check(v):
                out.append(Finding(s, e, shape.type, v, weak=shape.weak))
    return out


_COMPANY_TAIL = compile_js(fill(RULES["patterns"]["company_tail"]))
_COMPANY_JOINER = compile_js(RULES["patterns"]["company_joiner"])
_COMPANY_ROLES = frozenset(RULES["words"]["company_roles"])
_COMPANY_FAMILY = frozenset(RULES["words"]["company_family"])


def _company_proper(f: Finding, names: list[Finding]) -> Finding:
    """A company find without a person or a role in front of it.

    "Jennifer Martinez of Acme Ltd" and "Director of Acme Ltd" are "Acme
    Ltd"; "Bank of Springfield Ltd" stays whole. After "and" only a person
    found as a name is cut off ("Jennifer Martinez and Acme Ltd"), and not
    before "Sons" or "Co".
    """
    if f.type != "company":
        return f
    start, value = f.start, f.value
    while True:
        m = _COMPANY_JOINER.search(value)
        if m is None:
            break
        lead, rest = value[: m.start()], value[m.end() :]
        a_person = any(n.start == start and n.end == start + len(lead) for n in names)
        if m.group(1) in ("of", "for"):
            cut = a_person or all(word.lower() in _COMPANY_ROLES for word in lead.split())
        else:
            cut = a_person and rest.split()[0].rstrip(",.").lower() not in _COMPANY_FAMILY
        if not cut:
            break
        start, value = start + m.end(), rest
    return f if start == f.start else Finding(start, f.end, "company", value)


def _company_mentions(text: str, shapes: list[Finding]) -> list[Finding]:
    """A company found with its legal ending, where it is written without it: "Acme Holdings" after "Acme Holdings (Pty) Ltd"."""
    found = [f for f in shapes if f.type == "company"]
    out: list[Finding] = []
    for name in {_COMPANY_TAIL.sub("", f.value) for f in found}:
        if len(name) < 3:
            continue
        for m in re.finditer(rf"(?<![^\W_]){re.escape(name)}(?![^\W_])", text, re.IGNORECASE):
            if not any(f.start <= m.start() < f.end for f in found):
                out.append(Finding(m.start(), m.end(), "company", m.group()))
    return out


def resolve_overlaps(findings: list[Finding]) -> list[Finding]:
    """Keep one find where finds overlap: the one that comes first in PRIORITY, then the longer."""
    # A weak find ranks just after the kinds that are only found by their label.
    def rank(f: Finding) -> float:
        return PRIORITY["dob"] + 0.5 if f.weak else PRIORITY[f.type]

    ranked = sorted(findings, key=lambda f: (rank(f), -(f.end - f.start), f.start))
    kept: list[Finding] = []
    for f in ranked:
        if f.end <= f.start:
            continue
        if any(f.start < k.end and k.start < f.end for k in kept):
            continue
        kept.append(f)
    return [replace(f, weak=False) for f in sorted(kept, key=lambda f: f.start)]


# Header words for each kind of detail, checked in this order. A name comes
# last, after the words that rule a person out.
_HEADER_RULES = [(compile_js(source), kind) for source, kind in RULES["headers"]["rules"]]
_HEADER_NOT_A_PERSON = compile_js(RULES["headers"]["not_a_person"])
_HEADER_PERSON = compile_js(RULES["headers"]["person"])
_SPACES = compile_js(r"\s+")


def header_type(header: str) -> Optional[str]:
    """What a column holds, from its header: "Surname" -> name, "ID number" -> id. None when it does not say."""
    h = _SPACES.sub(" ", re.sub(r"[_.]+", " ", trim(header).lower()))
    if not h:
        return None
    for compiled, kind in _HEADER_RULES:
        if compiled.search(h):
            return str(kind)
    if not _HEADER_NOT_A_PERSON.search(h) and _HEADER_PERSON.search(h):
        return "name"
    return None

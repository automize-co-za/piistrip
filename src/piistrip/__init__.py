# Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
# SPDX-License-Identifier: MIT
"""piistrip: take the personal details out of a piece of text, and put them back later from a key.

    from piistrip import strip_text, restore_text

    stripped = strip_text("Dear Jennifer Martinez, your Social Security number is 536-22-8726.")
    stripped.text   # 'Dear [Name 1], your Social Security number is [US SSN 1].'
    stripped.key    # keep this; never send it

    restore_text("Thank you, [Name 1].", stripped.key).text   # 'Thank you, Jennifer Martinez.'

For a review step between finding and replacing, use find() and strip().

Nothing here sends anything anywhere: there is no network code in this
package, and it uses no other package.

It finds most details, not all of them. Read the result before sending it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional
from collections.abc import Iterable

from .detect import LABELS, Finding, detect, header_type
from .pseudonymise import (
    Entity,
    Key,
    assign_labels,
    build_matchers,
    count_labels,
    entities_from,
    manual_entity,
    matches_in,
    parse_key,
    replace_all,
    restore,
)

__version__ = "0.3.6"

__all__ = [
    "LABELS",
    "Entity",
    "Finding",
    "Key",
    "Restored",
    "Stripped",
    "assign_labels",
    "build_matchers",
    "count_labels",
    "detect",
    "entities_from",
    "find",
    "header_type",
    "manual_entity",
    "matches_in",
    "parse_key",
    "replace_all",
    "restore",
    "restore_text",
    "strip",
    "strip_text",
]


@dataclass
class Stripped:
    """Text with labels in place of the details, and the key that turns them back."""

    text: str
    key: Key
    entities: list[Entity]
    counts: dict[str, int]


@dataclass
class Restored:
    """Text with the details back in. `unknown` are labels the key does not hold."""

    text: str
    restored: int
    unknown: list[str]


def find(  # noqa: PLR0913 - the text and five options, each a keyword
    text: str,
    *,
    dates: bool = False,
    urls: bool = False,
    companies: bool = False,
    always: Iterable[str] = (),
    never: Iterable[str] = (),
) -> list[Entity]:
    """The personal details found in `text`, in the order first found.

    Each one starts accepted; set `accepted = False` on any that should stay
    as it is, and add any that were missed with manual_entity().

    `dates` takes out every date, not only a date of birth; `urls` every web
    address; `companies` every company name that ends in a legal form ("Acme
    Holdings (Pty) Ltd", "Beta Inc.") and that name where it stands without
    the ending. `always` are your own words to take out wherever they appear (a
    client, a project); `never` are words to leave alone even when they look
    like a detail.
    """
    skip = {term.strip().lower() for term in never if term.strip()}
    found = detect(text, dates=dates, urls=urls, companies=companies)
    entities = [e for e in entities_from(found) if not any(v.lower() in skip for v in e.values)]
    for term in always:
        written = _spellings(text, term.strip())
        listed = manual_entity("custom", written[0]) if written else None
        if listed and not any(e.id == listed.id or any(v.lower() == listed.key for v in e.values) for e in entities):
            entities.append(listed)
    return entities


def _spellings(text: str, term: str) -> list[str]:
    """The ways `term` is written in `text`, whatever its case, in the order first met.

    The key keeps the text's own spelling, so it comes back as it was.
    """
    lower, want = text.lower(), term.lower()
    if not want:
        return []
    # A letter whose lower case is longer would shift every place after it: keep the term as given then.
    if len(lower) != len(text):
        return [term] if want in lower else []
    found: list[str] = []
    at = lower.find(want)
    while at >= 0:
        if text[at:at + len(want)] not in found:
            found.append(text[at:at + len(want)])
        at = lower.find(want, at + len(want))
    return found


def strip(text: str, entities: list[Entity], key: Optional[Key] = None) -> Stripped:
    """`text` with every accepted detail replaced by its label.

    Pass a key from earlier and the same detail keeps the label it had.
    """
    labels, new_key = assign_labels(entities, key, text)
    matchers = build_matchers(entities, labels)
    return Stripped(text=replace_all(text, matchers), key=new_key, entities=entities, counts=count_labels([text], matchers))


def strip_text(  # noqa: PLR0913 - the text, an earlier key, and the five options of find()
    text: str,
    key: Optional[Key] = None,
    *,
    dates: bool = False,
    urls: bool = False,
    companies: bool = False,
    always: Iterable[str] = (),
    never: Iterable[str] = (),
) -> Stripped:
    """find() and strip() in one step, with every find accepted. The options are find()'s."""
    return strip(text, find(text, dates=dates, urls=urls, companies=companies, always=always, never=never), key)


def restore_text(text: str, key: Key) -> Restored:
    """`text` with every label the key knows turned back into its detail."""
    out, restored, unknown = restore(text, key)
    return Restored(text=out, restored=restored, unknown=unknown)

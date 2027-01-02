# Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
# SPDX-License-Identifier: MIT
"""Find street addresses.

From street words ("Road", "Straat", "rue"), PO boxes, whatever follows an
"Address:" label, and UK postcodes. The patterns are in rules.json.

Kept line for line with web/engine/find-addresses.mjs.
"""

from __future__ import annotations


from ._base import SIGN_OFFS, Finding, fill, pattern, spans, tail_spans
from ._jsre import compile_js, trim, trim_end
from ._rules import RULES

# Streets written the European way: "Hauptstraße 12", "12 rue de la Paix", "Calle Mayor 5".
_EUROPEAN = [compile_js(fill(shape["pattern"])) for shape in RULES["address_shapes"]]
_UK_POSTCODE = compile_js(fill(RULES["uk_postcode"]))
_SPACE_DOTS_END = compile_js(r"[\s.]+$")


def find_addresses(text: str) -> list[Finding]:
    """Street addresses, PO boxes, whatever follows an "Address:" label, and UK postcodes."""
    out: list[Finding] = []
    for compiled in (pattern("address_street"), *_EUROPEAN, pattern("address_box")):
        out.extend(Finding(s, e, "address", v) for s, e, v in spans(text, compiled))

    # "Address: ..." to the end of the line, and up to three short lines after
    # it that look like more of the same (no label of their own).
    for start, _end, value in tail_spans(text, pattern("address_labelled")):
        trimmed = _SPACE_DOTS_END.sub("", _without_sign_off(value))
        out.append(Finding(start, start + len(trimmed), "address", trimmed))

    out.extend(Finding(s, e, "postcode", v) for s, e, v in spans(text, _UK_POSTCODE))
    return out


def _without_sign_off(value: str) -> str:
    """The lines after "Address:" that are still the address.

    Not past a line that ends a sentence, and not a sign-off ("Kind regards")
    or what follows it.
    """
    lines = value.split("\n")
    keep = 1
    while keep < len(lines):
        before = trim_end(lines[keep - 1])
        line = trim(lines[keep]).lower().rstrip(",.!")  # no pattern here: one with "+$" is slow on a long run of marks
        if before.endswith(".") or line in SIGN_OFFS:
            break
        keep += 1
    return "\n".join(lines[:keep])

"""The parts the package hands out besides find() and strip(): enough to strip a table and several texts with one key.

Everything here comes from the package's top level. web/test/public-api.test.mjs holds the browser version to the same answers.
"""

import json

import piistrip
from piistrip import (
    assign_labels,
    build_matchers,
    count_labels,
    detect,
    entities_from,
    header_type,
    matches_in,
    parse_key,
    replace_all,
    restore,
)


def test_a_table_and_a_letter_are_stripped_with_one_key():
    header = ["Surname", "ID Number", "Notes"]
    row = ["Martinez", "A-7781", "Call 202-555-0143 after five"]
    kinds = [header_type(h) for h in header]
    assert kinds == ["name", "id", None]
    letter = "Dear Mrs Martinez, we tried 202-555-0143 twice."

    finds = [f for cell, kind in zip(row, kinds) for f in detect(cell, kind)] + detect(letter)
    entities = entities_from(finds)
    labels, key = assign_labels(entities)
    matchers = build_matchers(entities, labels)

    assert [replace_all(cell, matchers) for cell in row] == ["[Name 1]", "[ID number 1]", "Call [Phone 1] after five"]
    stripped = replace_all(letter, matchers)
    assert stripped == "Dear Mrs [Name 1], we tried [Phone 1] twice."
    assert [label for _start, _end, label in matches_in(letter, matchers)] == ["[Name 1]", "[Phone 1]"]
    assert count_labels([*row, letter], matchers)["[Phone 1]"] == 2

    read = parse_key(json.dumps(key))
    assert restore(stripped, read)[0] == letter


def test_every_name_the_package_lists_is_there():
    for name in piistrip.__all__:
        assert hasattr(piistrip, name), name

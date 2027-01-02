"""Made-up text by the thousand, and the rules that must hold for all of it.

The other tests use text someone thought of. These let Hypothesis build text
from the pieces that matter here (label words, digits, names, brackets, odd
characters) and look for one that breaks a rule. web/test/fuzz.test.js does
the same for the browser version.

A plain run tries the same 300 texts every time, so a pull request never
fails for a text nobody has seen. To hunt for new ones, ask for more:

    FUZZ=20000 pytest tests/test_fuzz.py
"""

import os
import string

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from piistrip import restore_text, strip_text
from piistrip._rules import RULES
from piistrip.detect import LABELS, detect

_WORDS = sorted({label for shape in RULES["shapes"] for label in shape.get("labels", [])})
_PIECES = st.one_of(
    st.sampled_from(_WORDS),
    st.sampled_from(["Jennifer Martinez", "Dear", "Mr", "Cher", "536-22-8726", "jen@example.com", "Acme Holdings (Pty) Ltd"]),
    st.sampled_from(["[Name 1]", "[US SSN 1]", "[Email 2]", "[", "]", "14 Main Street", "@", "."]),
    st.text(string.digits + " -/.", min_size=1, max_size=16),
    st.text(string.ascii_letters + string.digits, min_size=1, max_size=12),
    st.text(max_size=6),
    st.sampled_from([" ", " ", ": ", ", ", "\n", "\t"]),
)
TEXT = st.lists(_PIECES, max_size=40).map("".join)
_HUNT = int(os.environ.get("FUZZ", "0"))
FUZZ = settings(
    max_examples=_HUNT or 300, derandomize=not _HUNT, deadline=2000, database=None, suppress_health_check=[HealthCheck.too_slow]
)


@FUZZ
@given(TEXT, st.booleans())
def test_every_find_is_a_piece_of_the_text(text, switches):
    finds = detect(text, dates=switches, urls=switches, companies=switches)
    end = 0
    for f in finds:
        assert end <= f.start < f.end <= len(text)
        assert text[f.start : f.end] == f.value
        assert f.type in LABELS
        end = f.end


@FUZZ
@given(TEXT, st.booleans())
def test_putting_back_gives_the_text_again(text, switches):
    done = strip_text(text, dates=switches, urls=switches, companies=switches)
    # Two ways of writing one detail share a label and come back as the first; that is by design.
    one_form_each = all(len(entry["values"]) == 1 for entry in done.key["entries"])
    # A part of a name ("Jennifer") is replaced on its own and comes back as the full name: issue #18.
    a_name_in_parts = any(entry["type"] == "name" and " " in entry["values"][0].strip() for entry in done.key["entries"])
    if one_form_each and not a_name_in_parts:
        assert restore_text(done.text, done.key).text == text


@FUZZ
@given(TEXT)
def test_a_label_already_in_the_text_is_not_given_out_again(text):
    done = strip_text(text)
    for entry in done.key["entries"]:
        assert entry["label"] not in text

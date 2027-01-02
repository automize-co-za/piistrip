"""Text made to be slow: no step may take long on it."""

import time

from piistrip._find_addresses import _without_sign_off
from piistrip.detect import detect


def test_a_long_run_of_marks_in_an_address_is_quick():
    # With the pattern /[,.!]+$/ this took 8 seconds; the loop in its place takes none.
    start = time.perf_counter()
    assert _without_sign_off("14 Main Street\n" + "!" * 60_000 + "x") == "14 Main Street\n" + "!" * 60_000 + "x"
    assert time.perf_counter() - start < 1


def test_a_sign_off_with_marks_after_it_still_ends_the_address():
    assert _without_sign_off("14 Main Street\nKind regards,!!") == "14 Main Street"
    found = detect("Address: 14 Main Street\nKind regards,\nJennifer")
    assert [f.value for f in found if f.type == "address"] == ["14 Main Street"]

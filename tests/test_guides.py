"""The Python in the website's guides runs, and prints what the guide says it prints."""

import contextlib
import html
import io
import re
from pathlib import Path

import pytest

GUIDE = Path(__file__).parent.parent / "web" / "pages" / "redact-pii-in-python.html"
SNIPPETS = [html.unescape(s) for s in re.findall(r"<pre data-python>(.*?)</pre>", GUIDE.read_text("utf-8"), re.DOTALL)]


def test_the_guide_has_snippets():
    assert len(SNIPPETS) == 3


@pytest.mark.parametrize("code", SNIPPETS)
def test_a_snippet_prints_what_it_says(code: str):
    # The line after a print() is a comment with what it prints.
    said = re.findall(r"^print\(.*\)\n# (.*)$", code, re.MULTILINE)
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        exec(code, {})
    assert said
    assert out.getvalue().splitlines() == said

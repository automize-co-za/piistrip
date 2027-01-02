"""The switches and your own word lists: what find() and the command line take beyond the text."""

from piistrip import find, restore_text, strip_text
from piistrip.__main__ import main
from piistrip.checks import CHECKS

TEXT = "Seen 12/03/2024 by Thabo Mokoena for Project Kestrel at https://example.com/u/7. Ref Acme Holdings."


def test_dates_and_web_addresses_stay_unless_asked_for():
    plain = strip_text(TEXT).text
    assert "12/03/2024" in plain and "https://example.com/u/7" in plain
    assert "12/03/2024" not in strip_text(TEXT, dates=True).text
    assert "https://example.com/u/7" in strip_text(TEXT, dates=True).text
    assert strip_text(TEXT, urls=True).text.count("[Web address 1]") == 1


def test_your_own_words_are_taken_out_in_any_case_and_come_back_as_written():
    done = strip_text(TEXT + " PROJECT KESTREL is late.", always=["project kestrel", "Acme Holdings", "not in the text"])
    assert "Kestrel" not in done.text and "KESTREL" not in done.text and "Acme" not in done.text
    assert done.text.count("[Listed word 1]") == 2 and "[Listed word 2]" in done.text
    assert [e.values for e in find(TEXT, always=["not in the text"]) if e.type == "custom"] == []
    # The key holds the text's own spelling, not the list's.
    once = strip_text(TEXT, always=["project kestrel", "ACME HOLDINGS"])
    assert "Kestrel" not in once.text and restore_text(once.text, once.key).text == TEXT


def test_a_word_to_leave_alone_stays_and_the_rest_still_goes():
    assert "[Name 1]" in strip_text(TEXT).text
    done = strip_text(TEXT, never=["thabo mokoena"])
    assert "Thabo Mokoena" in done.text and "[Name" not in done.text
    assert "[Name 1]" in strip_text(TEXT, never=["Someone Else"]).text


def test_the_command_line_takes_the_switches_and_the_word_files(tmp_path):
    source, key, out = tmp_path / "in.txt", tmp_path / "key.json", tmp_path / "out.txt"
    always, never = tmp_path / "always.txt", tmp_path / "never.txt"
    source.write_text(TEXT, encoding="utf-8")
    always.write_text("Project Kestrel\n\n", encoding="utf-8")
    never.write_text("Thabo Mokoena\n", encoding="utf-8")

    assert main(["strip", str(source), "--key", str(key), "-o", str(out)]) == 0
    assert out.read_text(encoding="utf-8") == TEXT.replace("Thabo Mokoena", "[Name 1]")

    args = ["strip", str(source), "--key", str(tmp_path / "key2.json"), "-o", str(out)]
    assert main([*args, "--dates", "--urls", "--always", str(always), "--never", str(never)]) == 0
    assert out.read_text(encoding="utf-8") == "Seen [Date 1] by Thabo Mokoena for [Listed word 1] at [Web address 1]. Ref Acme Holdings."


def test_each_new_check_takes_a_good_number_and_refuses_the_one_next_to_it():
    pairs = {
        "ca_sin": ("130 692 544", "130 692 545"),
        "au_tfn": ("123 456 782", "123 456 783"),
        "au_medicare": ("2123 45670 1", "2123 45671 1"),
        "verhoeff": ("2341 2341 2346", "2341 2341 2341"),
        "vin": ("1HGCM82633A004352", "1HGCM82633A004353"),
    }
    for name, (good, bad) in pairs.items():
        assert CHECKS[name](good), name
        assert not CHECKS[name](bad), name
    assert not CHECKS["ca_sin"]("046 454 286")  # Luhn holds, but no number starts with 0


def test_a_label_with_an_apostrophe_is_put_back_straight_or_curly():
    stripped = strip_text("Driver's license: D1234567 for Jennifer Martinez.")
    assert stripped.text == "Driver's license: [Driver's license 1] for [Name 1]."
    assert restore_text("Checked [Driver's license 1].", stripped.key).text == "Checked D1234567."
    assert restore_text("Checked [Driver’s license 1].", stripped.key).text == "Checked D1234567."
    # A label the key does not have is left alone and reported as it was written.
    other = restore_text("See [Driver’s license 2].", stripped.key)
    assert other.text == "See [Driver’s license 2]."
    assert other.unknown == ["[Driver’s license 2]"]


def test_company_names_stay_unless_asked_for():
    text = "Acme Holdings (Pty) Ltd signed, and Beta Inc. was paid."
    assert strip_text(text).text == text
    stripped = strip_text(text, companies=True)
    assert stripped.text == "[Company 1] signed, and [Company 2] was paid."
    assert restore_text(stripped.text, stripped.key).text == text
    # Without its legal ending, and in capitals, it is the same company.
    again = strip_text("Acme Holdings (Pty) Ltd signed. Later ACME HOLDINGS paid Beta Inc.", companies=True)
    assert again.text == "[Company 1] signed. Later [Company 1] paid [Company 2]."


def test_the_command_line_takes_company_names_when_asked(tmp_path):
    source = tmp_path / "in.txt"
    source.write_text("Pay Acme Holdings (Pty) Ltd today.", encoding="utf-8")
    plain, asked = tmp_path / "plain.txt", tmp_path / "asked.txt"
    assert main(["strip", str(source), "--key", str(tmp_path / "k1.json"), "-o", str(plain)]) == 0
    assert main(["strip", str(source), "--key", str(tmp_path / "k2.json"), "-o", str(asked), "--companies"]) == 0
    assert plain.read_text(encoding="utf-8") == "Pay Acme Holdings (Pty) Ltd today."
    assert asked.read_text(encoding="utf-8") == "Pay [Company 1] today."

import json
import os
import stat
from importlib.resources import files

import pytest

from piistrip import find, header_type, manual_entity, parse_key, restore_text, strip, strip_text
from piistrip.__main__ import main
from piistrip.checks import CHECKS
from piistrip.detect import is_iban, is_nhs_number, is_sa_id, is_uk_ni, luhn
from piistrip.names import name_kind, name_likeness
from piistrip.pseudonymise import key_of

LETTER = "Dear Thabo Mokoena,\nYour ID number 8001015009087 is on file. Write to thabo.mokoena@example.com.\nKind regards"


def test_checks_accept_the_real_thing_and_reject_one_digit_off():
    assert luhn("4111111111111111") and not luhn("4111111111111112") and not luhn("")
    assert is_sa_id("8001015009087") and not is_sa_id("8001015009088") and not is_sa_id("8013015009087")
    assert is_nhs_number("9434765919") is False  # starts with 9: not issued
    assert is_nhs_number("4010232137") and not is_nhs_number("4010232138")
    assert is_iban("GB82WEST12345698765432") and not is_iban("GB82WEST12345698765433")
    assert is_uk_ni("AB123456C") and not is_uk_ni("BG123456C") and not is_uk_ni("AB123456E")


def test_names_come_from_the_lists_and_the_scorer():
    assert name_kind("Thabo").first and name_kind("Mokoena").surname
    assert name_kind("Will").word and not name_kind("Thabo").word
    assert name_likeness("Oyelaran") > 0.7 and name_likeness("Quarterly") < 0.2


def test_strips_and_puts_back_exactly_what_was_there():
    stripped = strip_text(LETTER)
    for detail in ("Mokoena", "8001015009087", "example.com"):
        assert detail not in stripped.text
    assert stripped.text.startswith("Dear [Name 1],")
    assert "Kind regards" in stripped.text

    back = restore_text(stripped.text, stripped.key)
    assert back.text == LETTER
    assert back.restored >= 3
    assert back.unknown == []


def test_the_same_detail_keeps_its_label_when_carrying_on_from_a_key():
    first = strip_text("Dear Thabo Mokoena,")
    second = strip_text("Dear Sipho Dlamini,\nDear Thabo Mokoena,", first.key)
    assert second.text == "Dear [Name 2],\nDear [Name 1],"
    assert second.key["created"] == first.key["created"]


def test_a_find_that_is_not_accepted_stays_and_a_missed_one_can_be_added():
    text = "Dear Thabo Mokoena, the project is called Blue Heron."
    entities = find(text)
    assert [e.values for e in entities] == [["Thabo Mokoena"], ["Thabo"], ["Mokoena"]]
    entities[0].accepted = False
    entities.append(manual_entity("name", "Blue Heron"))
    assert strip(text, entities).text == "Dear Thabo Mokoena, the project is called [Name 1]."


def test_a_label_the_key_does_not_hold_is_left_and_reported():
    key = {"kind": "automize-pseudonym-key", "version": 1, "created": "2027-01-01", "entries": []}
    back = restore_text("Dear [Name 9],", key)
    assert (back.text, back.restored, back.unknown) == ("Dear [Name 9],", 0, ["[Name 9]"])


def test_a_key_survives_json_and_a_bad_one_is_refused():
    stripped = strip_text(LETTER)
    again = parse_key(json.dumps(stripped.key))
    assert restore_text(stripped.text, again).text == LETTER
    with pytest.raises(ValueError, match="not a key file"):
        parse_key("not json")
    with pytest.raises(ValueError, match="not a key file"):
        parse_key(json.dumps({"kind": "something else", "entries": []}))
    bad_entries = {**stripped.key, "entries": [{"label": 1}, {"label": "[X 1]", "type": "evil", "key": "k", "values": []}]}
    assert parse_key(json.dumps(bad_entries))["entries"] == []


def test_two_ways_of_writing_a_detail_are_one_detail():
    assert key_of("phone", "+27 82 555 1234") == key_of("phone", "082 555 1234") == "0825551234"
    assert key_of("name", "Dlamini, Sipho") == key_of("name", "sipho  dlamini")
    assert key_of("sa_id", "800101 5009 087") == "8001015009087"


def test_a_name_part_gets_a_linked_label_and_restores_exactly():
    text = "Dear Dan Johnson,\nThank you, Dan. We will write to Mr Johnson next week."
    stripped = strip_text(text)
    assert stripped.text == "Dear [Name 1],\nThank you, [Name 1a]. We will write to Mr [Name 1b] next week."
    names = {e["label"]: e for e in stripped.key["entries"] if e["type"] == "name"}
    assert names["[Name 1a]"]["of"] == "[Name 1]"
    assert names["[Name 1a]"]["values"] == ["Dan"]
    assert names["[Name 1b]"]["values"] == ["Johnson"]
    assert restore_text(stripped.text, json.loads(json.dumps(stripped.key))).text == text


def test_reversed_name_parts_stay_linked_so_restore_is_exact():
    text = "Dan Johnson called. Johnson, Dan"
    stripped = strip_text(text)
    assert stripped.text == "[Name 1] called. [Name 1b], [Name 1a]"
    assert restore_text(stripped.text, stripped.key).text == text


def test_a_name_part_before_the_full_name_still_belongs_to_it():
    text = "Dan said yes. Dan Johnson called."
    stripped = strip_text(text)
    assert stripped.text == "[Name 1a] said yes. [Name 1] called."
    assert restore_text(stripped.text, stripped.key).text == text


def test_same_name_part_in_any_case_shares_one_linked_label():
    stripped = strip_text("Dan Johnson called. DAN said yes. dan agreed.")
    assert stripped.text == "[Name 1] called. [Name 1a] said yes. [Name 1a] agreed."
    labels = [e["label"] for e in stripped.key["entries"] if e["type"] == "name"]
    assert labels == ["[Name 1]", "[Name 1a]", "[Name 1b]"]


def test_a_part_on_its_own_keeps_a_plain_label():
    stripped = strip_text("Dear Thabo Mokoena, Thabo replied.")
    assert stripped.text == "Dear [Name 1], [Name 1a] replied."
    alone = strip_text("Thabo replied.")
    assert alone.text == "[Name 1] replied."
    assert [e["label"] for e in alone.key["entries"]] == ["[Name 1]"]


def test_a_part_shared_by_two_people_is_left_alone():
    text = "Dan Johnson and Dan Smith met Dan."
    stripped = strip_text(text)
    assert stripped.text == "[Name 1] and [Name 2] met Dan."
    assert restore_text(stripped.text, stripped.key).text == text


def test_a_key_from_before_linked_parts_still_restores():
    old_key = {
        "kind": "automize-pseudonym-key",
        "version": 1,
        "created": "2027-01-01T00:00:00.000Z",
        "entries": [
            {"label": "[Name 1]", "type": "name", "key": "dan johnson", "values": ["Dan Johnson", "Dan", "Johnson"]}
        ],
    }
    back = restore_text("Dear [Name 1], thank you [Name 1].", json.loads(json.dumps(old_key)))
    assert (back.text, back.unknown) == ("Dear Dan Johnson, thank you Dan Johnson.", [])
    text = "Dear Dan Johnson, thank you Dan."
    stripped = strip_text(text, json.loads(json.dumps(old_key)))
    assert stripped.text == "Dear [Name 1], thank you [Name 1a]."
    assert restore_text(stripped.text, stripped.key).text == text


def test_a_header_says_what_a_column_holds():
    assert header_type("Surname") == "name"
    assert header_type("ID_number") == "id"
    assert header_type("Company name") is None
    assert header_type("") is None


def test_command_line_says_on_windows_that_the_key_is_as_private_as_its_folder(tmp_path, capsys, monkeypatch):
    monkeypatch.setattr("piistrip.__main__._NO_FILE_MODES", True)
    source = tmp_path / "letter.txt"
    source.write_text(LETTER, encoding="utf-8")
    key = tmp_path / "key.json"

    assert main(["strip", str(source), "--key", str(key), "-o", str(tmp_path / "stripped.txt")]) == 0
    assert "permissions of its folder" in capsys.readouterr().err
    assert "Mokoena" in key.read_text(encoding="utf-8")


def test_command_line_strips_to_a_private_key_file_and_restores(tmp_path, capsys):
    source = tmp_path / "letter.txt"
    source.write_text(LETTER, encoding="utf-8")
    key = tmp_path / "key.json"
    out = tmp_path / "stripped.txt"

    assert main(["strip", str(source), "--key", str(key), "-o", str(out)]) == 0
    stripped = out.read_text(encoding="utf-8")
    assert "Mokoena" not in stripped and "[Name 1]" in stripped
    assert "Mokoena" in key.read_text(encoding="utf-8")
    if os.name != "nt":  # Windows keeps no owner-only mode; the test below covers what it does there.
        assert stat.S_IMODE(key.stat().st_mode) == 0o600
        assert "Windows" not in capsys.readouterr().err

    answer = tmp_path / "answer.txt"
    answer.write_text("Summary for [Name 1].", encoding="utf-8")
    capsys.readouterr()
    assert main(["restore", str(answer), "--key", str(key)]) == 0
    assert capsys.readouterr().out == "Summary for Thabo Mokoena."


def test_command_line_refuses_to_restore_without_a_key(tmp_path, capsys):
    answer = tmp_path / "answer.txt"
    answer.write_text("Summary for [Name 1].", encoding="utf-8")
    assert main(["restore", str(answer), "--key", str(tmp_path / "missing.json")]) == 1
    assert "no key file" in capsys.readouterr().err


US_LETTER = (
    "Dear Jennifer Martinez,\nYour SSN 536-22-8726 is on file. Call (415) 555-0132.\n"
    "Address: 742 Evergreen Terrace, Springfield, IL 62704\nMeet at -33.9249, 18.4241. token=AbCdEf123456\nSincerely,\nMichael O'Brien"
)


def test_the_newer_kinds_go_out_and_come_back_exactly():
    stripped = strip_text(US_LETTER)
    for detail in ("Martinez", "536-22-8726", "555-0132", "Evergreen", "62704", "33.9249", "AbCdEf123456", "O'Brien"):
        assert detail not in stripped.text
    for label in ("[US SSN 1]", "[Location 1]", "[Secret 1]"):
        assert label in stripped.text

    # The key is read back from its JSON, as a user's key file would be.
    back = restore_text(stripped.text, json.loads(json.dumps(stripped.key)))
    assert back.text == US_LETTER
    assert back.unknown == []


def test_a_secret_is_only_the_same_secret_when_every_letter_matches():
    stripped = strip_text("token=AbCdEf123456 then token=abcdef123456 then token=AbCdEf123456")
    assert stripped.text == "token=[Secret 1] then token=[Secret 2] then token=[Secret 1]"
    # A MAC address is the same address in either case.
    assert strip_text("00:1B:44:11:3A:B7 and 00:1b:44:11:3a:b7").text == "[MAC address 1] and [MAC address 1]"


@pytest.mark.parametrize("name,good,bad", [
    ("us_ssn", "536-22-8726", "666-22-8726"),
    ("us_ein", "12-3456789", "19-3456789"),
    ("gps", "-33.9249, 18.4241", "91.9249, 18.4241"),
    ("gps", "51.5° N, 0.12° W", "1.250, 2.500"),
    ("secretish", "hunter2!", "required"),
    ("ipv6", "fe80::1", "a::b"),
    ("de_steuer_id", "86095742719", "86095742718"),
    ("fr_nir", "2 85 04 75 116 005 86", "2 85 04 75 116 005 87"),
    ("es_dni", "12345678Z", "12345678A"),
    ("es_nie", "X1234567L", "X1234567A"),
    ("it_cf", "RSSMRA85T10A562S", "RSSMRA85T10A562X"),
    ("pl_pesel", "44051401359", "44051401358"),
    ("se_dk", "811228-9874", "811328-9874"),
    ("ie_pps", "1234567T", "1234567A"),
    ("be_nn", "85.07.30-033.28", "85.07.30-033.29"),
    ("nl_bsn", "111222333", "111222334"),
])
def test_each_check_accepts_the_real_thing_and_rejects_one_off(name, good, bad):
    assert CHECKS[name](good) is True
    assert CHECKS[name](bad) is False


def test_the_package_says_it_is_typed():
    # py.typed is what tells a type checker to read piistrip's own types.
    assert files("piistrip").joinpath("py.typed").is_file()

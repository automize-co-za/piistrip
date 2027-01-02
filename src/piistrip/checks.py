# Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
# SPDX-License-Identifier: MIT
"""The checks the rules in rules.json name.

Each takes the text a pattern matched and says whether it really is that
kind of detail (a check digit, a valid date, a sensible range). A match
that fails is dropped.

Kept line for line with web/engine/checks.mjs.
"""

from __future__ import annotations

import hashlib
import re
from typing import Callable

_NOT_DIGIT = re.compile(r"[^0-9]")
_DIGIT = re.compile(r"[0-9]")
_DECIMAL = re.compile(r"[-+]?[0-9]+\.[0-9]+")


def _digits(s: str) -> str:
    return _NOT_DIGIT.sub("", s)


def luhn(digits: str) -> bool:
    """The Luhn check, on a string of digits (card numbers, SA ID numbers)."""
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return len(digits) > 0 and total % 10 == 0


def is_sa_id(digits: str) -> bool:
    """A South African ID number: YYMMDD, four digits, citizenship 0-2, a digit, a Luhn check digit."""
    if not re.fullmatch(r"[0-9]{13}", digits):
        return False
    month = int(digits[2:4])
    day = int(digits[4:6])
    if month < 1 or month > 12 or day < 1 or day > 31:
        return False
    if digits[10] not in "012":
        return False
    return luhn(digits)


def is_nhs_number(digits: str) -> bool:
    """An NHS number: ten digits starting 4, 6 or 7, with a modulus-11 check."""
    if not re.fullmatch(r"[467][0-9]{9}", digits):
        return False
    total = sum(int(digits[i]) * (10 - i) for i in range(9))
    check = 11 - (total % 11)
    if check == 10:
        return False
    return (0 if check == 11 else check) == int(digits[9])


def is_iban(iban: str) -> bool:
    """An IBAN, without spaces and in upper case: mod-97 of the rearranged number is 1."""
    if not re.fullmatch(r"[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}", iban):
        return False
    moved = iban[4:] + iban[:4]
    rest = 0
    for ch in moved:
        n = str(ord(ch) - 55) if ch >= "A" else ch
        for d in n:
            rest = (rest * 10 + int(d)) % 97
    return rest == 1


def is_uk_ni(ni: str) -> bool:
    """A UK National Insurance number, without spaces and in upper case."""
    if not re.fullmatch(r"[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z][0-9]{6}[A-D]", ni):
        return False
    return ni[:2] not in ("BG", "GB", "KN", "NK", "NT", "TN", "ZZ")


def _weighted(d: str, weights: list[int]) -> int:
    """Sum of each digit times its weight."""
    return sum(w * int(d[i]) for i, w in enumerate(weights))


_DNI_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE"
_CF_ODD = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23]
_EIN_PREFIXES = frozenset(
    "01 02 03 04 05 06 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 "
    "47 48 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 73 74 75 76 77 80 81 82 83 84 85 86 87 88 90 "
    "91 92 93 94 95 98 99".split()
)


def _has_digit(v: str) -> bool:
    return bool(_DIGIT.search(v))


def _phone_digits(v: str) -> bool:
    return 9 <= len(_digits(v)) <= 15


def _phone_loose(v: str) -> bool:
    # After a label ("Phone:", "Fax:") a shorter, local number counts too.
    return 7 <= len(_digits(v)) <= 18


def _luhn_card(v: str) -> bool:
    d = _digits(v)
    return 12 <= len(d) <= 19 and luhn(d)


def _us_ssn(v: str) -> bool:
    # Area 000, 666 and 900-999 are never issued; nor group 00 or serial 0000.
    d = _digits(v)
    if len(d) != 9:
        return False
    area = int(d[:3])
    return area not in (0, 666) and area < 900 and d[3:5] != "00" and d[5:] != "0000"


def _us_ein(v: str) -> bool:
    return v[:2] in _EIN_PREFIXES


def _gps(v: str) -> bool:
    # Two decimal numbers: the first within 90 either way, the second within 180.
    # Without a degree sign or N, S, E, W it needs four decimals, or "1.250, 2.500" would pass.
    n = _DECIMAL.findall(v)
    if len(n) != 2 or abs(float(n[0])) > 90 or abs(float(n[1])) > 180:
        return False
    return bool(re.search(r"[°NSEW]", v)) or all(len(x.split(".")[1]) >= 4 for x in n)


def _secretish(v: str) -> bool:
    # Not a placeholder ("${PASSWORD}", "<token>") and not a plain word ("required").
    if re.match(r"[$<{%\[(*]", v) or re.fullmatch(r"\*+", v):
        return False
    return bool(_DIGIT.search(v) or re.search(r"[^A-Za-z0-9]", v) or (re.search(r"[a-z]", v) and re.search(r"[A-Z]", v[1:])))


def _ipv6(v: str) -> bool:
    # At least two groups and a digit, so "a::b" in code is not an address.
    return len([part for part in v.split(":") if part]) >= 2 and bool(_DIGIT.search(v))


def _de_steuer_id(v: str) -> bool:
    # Germany's tax ID: in the first ten digits exactly one digit comes two or three times, then a check digit.
    d = _digits(v)
    if len(d) != 11:
        return False
    counts: dict[str, int] = {}
    for c in d[:10]:
        counts[c] = counts.get(c, 0) + 1
    repeats = [n for n in counts.values() if n > 1]
    if len(repeats) != 1 or repeats[0] > 3:
        return False
    product = 10
    for c in d[:10]:
        total = (int(c) + product) % 10
        if total == 0:
            total = 10
        product = (total * 2) % 11
    check = 11 - product
    return (0 if check == 10 else check) == int(d[10])


def _fr_nir(v: str) -> bool:
    # France's social security number: 13 characters and a two-digit key, 97 minus the number modulo 97.
    s = v.replace(" ", "").upper().replace("2A", "19", 1).replace("2B", "18", 1)
    if not re.fullmatch(r"[0-9]{15}", s):
        return False
    return 97 - (int(s[:13]) % 97) == int(s[13:])


def _es_dni(v: str) -> bool:
    s = re.sub(r"[ -]", "", v).upper()
    return _DNI_LETTERS[int(s[:8]) % 23] == s[8]


def _es_nie(v: str) -> bool:
    s = re.sub(r"[ -]", "", v).upper()
    return _DNI_LETTERS[int(str("XYZ".index(s[0])) + s[1:8]) % 23] == s[8]


def _it_cf(v: str) -> bool:
    s = v.upper()
    total = 0
    for i in range(15):
        c = ord(s[i])
        n = c - 48 if c <= 57 else c - 65
        # Counted from one, the odd places use the table (digits as A to J).
        total += _CF_ODD[n] if i % 2 == 0 else n
    return chr(65 + (total % 26)) == s[15]


def _pl_pesel(v: str) -> bool:
    d = _digits(v)
    month = int(d[2:4]) % 20
    day = int(d[4:6])
    if month < 1 or month > 12 or day < 1 or day > 31:
        return False
    return (10 - (_weighted(d, [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]) % 10)) % 10 == int(d[10])


def _se_dk(v: str) -> bool:
    # Sweden: YYMMDD-NNNN with a Luhn check. Denmark: DDMMYY-NNNN, a real date.
    d = _digits(v)[-10:]
    a, b, c = int(d[0:2]), int(d[2:4]), int(d[4:6])
    swedish = 1 <= b <= 12 and (1 <= c <= 31 or 61 <= c <= 91) and luhn(d)
    danish = len(_digits(v)) == 10 and "-" in v and 1 <= a <= 31 and 1 <= b <= 12
    return swedish or danish


def _ie_pps(v: str) -> bool:
    s = v.upper()
    second = 0 if len(s) < 9 or s[8] == "W" else ord(s[8]) - 64
    total = _weighted(s, [8, 7, 6, 5, 4, 3, 2]) + second * 9
    return "WABCDEFGHIJKLMNOPQRSTUV"[total % 23] == s[7]


def _be_nn(v: str) -> bool:
    # Belgium: 97 minus the first nine digits modulo 97; born from 2000, with a 2 in front.
    d = _digits(v)
    base = int(d[:9])
    check = int(d[9:])
    return 97 - (base % 97) == check or 97 - ((2000000000 + base) % 97) == check


def _ca_sin(v: str) -> bool:
    # Canada's social insurance number: nine digits with a Luhn check; none starts with 0 or 8.
    d = _digits(v)
    return len(d) == 9 and d[0] not in "08" and luhn(d)


def _au_tfn(v: str) -> bool:
    # Australia's tax file number: nine digits, weighted, divisible by 11.
    d = _digits(v)
    return len(d) == 9 and _weighted(d, [1, 4, 3, 7, 5, 8, 6, 9, 10]) % 11 == 0


def _au_medicare(v: str) -> bool:
    # Australia's Medicare card: the ninth digit checks the first eight.
    d = _digits(v)
    return len(d) >= 10 and _weighted(d, [1, 3, 7, 9, 1, 3, 7, 9]) % 10 == int(d[8])


_VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2]
# Verhoeff's tables, row after row: multiplication in the group D5, and the permutation.
_VERHOEFF_D = [int(c) for c in "0123456789123406789523401789563401289567401239567859876043216598710432765982104387659321049876543210"]
_VERHOEFF_P = [int(c) for c in "01234567891576283094580379614289160435279453126870428657390127938064157046913258"]


def _verhoeff(v: str) -> bool:
    # India's Aadhaar: twelve digits with a Verhoeff check.
    d = _digits(v)
    if len(d) != 12:
        return False
    c = 0
    for i in range(len(d)):
        c = _VERHOEFF_D[c * 10 + _VERHOEFF_P[(i % 8) * 10 + int(d[len(d) - 1 - i])]]
    return c == 0


def _vin(v: str) -> bool:
    # A vehicle's VIN: the ninth character checks the other sixteen (North American cars; many others follow it).
    total = 0
    for i in range(17):
        at = "0123456789.ABCDEFGH..JKLMN.P.R..STUVWXYZ".find(v[i]) if i < len(v) else -1
        total += (at % 10) * _VIN_WEIGHTS[i]
    return "0123456789X"[total % 11] == v[8]


def _nl_bsn(v: str) -> bool:
    # The Netherlands: the "eleven test".
    d = _digits(v)
    return len(d) == 9 and int(d) > 0 and (_weighted(d, [9, 8, 7, 6, 5, 4, 3, 2]) - int(d[8])) % 11 == 0


def _ch_ahv(v: str) -> bool:
    # Switzerland: the AHV / AVS number is 13 digits that start with 756 and end in an EAN-13 check digit.
    d = _digits(v)
    return len(d) == 13 and d.startswith("756") and (10 - _weighted(d, [1, 3] * 6) % 10) % 10 == int(d[12])


def _ch_uid(v: str) -> bool:
    # Switzerland: a company number (UID) is nine digits; the last is 11 minus the weighted sum modulo 11.
    d = _digits(v)
    check = (11 - _weighted(d, [5, 4, 3, 2, 7, 6, 5, 4]) % 11) % 11 if len(d) == 9 else 10
    return check != 10 and check == int(d[8])


def _card(v: str) -> bool:
    # A card: 13 to 19 digits that pass Luhn, and not a South African ID (which passes it too).
    d = _digits(v)
    return 13 <= len(d) <= 19 and luhn(d) and not is_sa_id(d)


def _phone_lead(v: str) -> bool:
    # A phone number written in full: it starts with +, 0 or (0, and has 9 to 15 digits.
    return v.startswith(("+", "0", "(0")) and 9 <= len(_digits(v)) <= 15


def _pt_nif(v: str) -> bool:
    # Portugal: nine digits, never starting with 0 (4 is in use: 45 is a person who lives abroad), and a last digit of 11 minus the
    # weighted sum of the other eight modulo 11, taken as zero below a remainder of two.
    d = _digits(v)
    if len(d) != 9 or d[0] == "0":
        return False
    remainder = _weighted(d, [9, 8, 7, 6, 5, 4, 3, 2]) % 11
    return (0 if remainder < 2 else 11 - remainder) == int(d[8])


def _day_month(day: int, month: int) -> bool:
    return 1 <= month <= 12 and 1 <= day <= 31


def _mrz_digit(field: str) -> str:
    # The check digit of a machine-readable passport or ID-card field: weights 7, 3, 1; a letter counts 10 to 35, "<" nothing.
    total = 0
    for i, ch in enumerate(field):
        value = int(ch) if ch.isdigit() else 0 if ch == "<" else ord(ch) - 55
        total += value * (7, 3, 1)[i % 3]
    return str(total % 10)


def _mrz(v: str) -> bool:
    # The lines at the foot of a passport (two of 44) or an ID card (three of 30): the number, the birth date and the
    # expiry date each carry a check digit, and all three must be right.
    s = "".join(v.split())
    if len(s) == 90:
        return _mrz_digit(s[5:14]) == s[14] and _mrz_digit(s[30:36]) == s[36] and _mrz_digit(s[38:44]) == s[44]
    line = s[-44:]
    if len(line) != 44:
        return False
    return _mrz_digit(line[0:9]) == line[9] and _mrz_digit(line[13:19]) == line[19] and _mrz_digit(line[21:27]) == line[27]


def _us_dea(v: str) -> bool:
    # USA, a prescriber's DEA number: two letters and seven digits; the first, third and fifth digit plus twice the
    # second, fourth and sixth end in the seventh.
    d = v[2:]
    return (int(d[0]) + int(d[2]) + int(d[4]) + 2 * (int(d[1]) + int(d[3]) + int(d[5]))) % 10 == int(d[6])


def _br_cpf(v: str) -> bool:
    # Brazil, a person: eleven digits, the last two each 10 times a weighted sum of those before, modulo 11.
    d = _digits(v)
    if len(d) != 11 or len(set(d)) == 1:
        return False
    first = _weighted(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) * 10 % 11 % 10
    second = _weighted(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) * 10 % 11 % 10
    return first == int(d[9]) and second == int(d[10])


def _br_cnpj(v: str) -> bool:
    # Brazil, a company: twelve digits or capital letters (a letter counts its code minus 48) and two check digits.
    s = re.sub(r"[^0-9A-Z]", "", v.upper())
    if len(s) != 14 or not s[12:].isdigit() or len(set(s)) == 1:
        return False
    values = [ord(ch) - 48 for ch in s]
    for size, weights in ((12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]), (13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])):
        remainder = sum(w * values[i] for i, w in enumerate(weights)) % 11
        if (0 if remainder < 2 else 11 - remainder) != values[size]:
            return False
    return True


def _mx_curp(v: str) -> bool:
    # Mexico: eighteen characters; each of the first seventeen has a place in the alphabet below, weighted 18 down to 2.
    s = v.upper()
    total = sum("0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ".find(ch) * (18 - i) for i, ch in enumerate(s[:17]))
    return _day_month(int(s[8:10]), int(s[6:8])) and (10 - total % 10) % 10 == int(s[17])


def _mx_clabe(v: str) -> bool:
    # Mexico, a bank account (CLABE): eighteen digits, weights 3, 7, 1, each product cut to its last digit.
    d = _digits(v)
    total = sum(int(d[i]) * (3, 7, 1)[i % 3] % 10 for i in range(17))
    return len(d) == 18 and (10 - total % 10) % 10 == int(d[17])


def _cl_rut(v: str) -> bool:
    # Chile: the digits from the right weigh 2 to 7 and round again; 11 minus the sum modulo 11, with K for 10.
    s = re.sub(r"[^0-9Kk]", "", v).upper()
    body = s[:-1]
    total = sum(int(ch) * (2 + i % 6) for i, ch in enumerate(reversed(body)))
    return body.isdigit() and "0123456789K0"[11 - total % 11] == s[-1]


def _ar_cuit(v: str) -> bool:
    # Argentina (CUIT, CUIL): eleven digits, 11 minus the weighted sum modulo 11, where 11 counts as 0.
    d = _digits(v)
    check = 11 - _weighted(d, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11
    return len(d) == 11 and check != 10 and check % 11 == int(d[10])


def _cn_id(v: str) -> bool:
    # China: eighteen characters with the birth date inside; the last is a digit or X from the sum modulo 11.
    s = v.upper()
    if not (1900 <= int(s[6:10]) <= 2099 and _day_month(int(s[12:14]), int(s[10:12]))):
        return False
    return "10X98765432"[_weighted(s, [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]) % 11] == s[17]


def _jp_my_number(v: str) -> bool:
    # Japan: twelve digits; the first eleven, from the right, weigh 2 to 7 and then 2 to 6.
    d = _digits(v)
    if len(d) != 12:
        return False
    remainder = sum(int(d[10 - i]) * (i + 2 if i < 6 else i - 4) for i in range(11)) % 11
    return (0 if remainder <= 1 else 11 - remainder) == int(d[11])


def _kr_rrn(v: str) -> bool:
    # South Korea: a birth date, then a digit 1 to 8 for the century and sex. Numbers given out since late 2020
    # carry no check digit, so only the date is checked.
    d = _digits(v)
    return len(d) == 13 and _day_month(int(d[4:6]), int(d[2:4])) and d[6] in "12345678"


def _tr_kimlik(v: str) -> bool:
    # Turkey: eleven digits, not starting with 0, with two check digits.
    d = _digits(v)
    if len(d) != 11 or d[0] == "0":
        return False
    odd = sum(int(d[i]) for i in (0, 2, 4, 6, 8))
    even = sum(int(d[i]) for i in (1, 3, 5, 7))
    return (odd * 7 - even) % 10 == int(d[9]) and sum(int(ch) for ch in d[:10]) % 10 == int(d[10])


def _fi_hetu(v: str) -> bool:
    # Finland: the date and the three digits after the sign, read as one number, modulo 31, give the last character.
    s = v.upper()
    number = int(s[0:6] + s[7:10])
    return _day_month(int(s[0:2]), int(s[2:4])) and "0123456789ABCDEFHJKLMNPRSTUVWXY"[number % 31] == s[10]


def _no_fnr(v: str) -> bool:
    # Norway: eleven digits opening with the birth date (a D-number adds 40 to the day) and ending in two check digits.
    d = _digits(v)
    if len(d) != 11 or not _day_month(int(d[0:2]) % 40, int(d[2:4]) % 40):
        return False
    first = 11 - _weighted(d, [3, 7, 6, 1, 8, 9, 4, 5, 2]) % 11
    second = 11 - _weighted(d, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11
    return first % 11 == int(d[9]) and second % 11 == int(d[10]) and first != 10 and second != 10


def _at_svnr(v: str) -> bool:
    # Austria: ten digits; the fourth is the check digit and the last six a birth date (months up to 15 are in use).
    d = _digits(v)
    if len(d) != 10 or not (1 <= int(d[4:6]) <= 31 and 1 <= int(d[6:8]) <= 15):
        return False
    return _weighted(d[:3] + d[4:], [3, 7, 9, 5, 8, 4, 2, 1, 6]) % 11 == int(d[3])


def _cz_rc(v: str) -> bool:
    # Czech Republic and Slovakia: ten digits that divide by 11; women have 50 added to the month.
    d = _digits(v)
    if len(d) != 10 or not _day_month(int(d[4:6]), int(d[2:4]) % 50 % 20):
        return False
    return int(d) % 11 == 0 or (int(d[:9]) % 11 == 10 and d[9] == "0")


def _ro_cnp(v: str) -> bool:
    # Romania: thirteen digits, a first digit for sex and century, the birth date, and a check digit.
    d = _digits(v)
    if len(d) != 13 or d[0] == "0" or not _day_month(int(d[5:7]), int(d[3:5])):
        return False
    remainder = _weighted(d, [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9]) % 11
    return (1 if remainder == 10 else remainder) == int(d[12])


def _bg_egn(v: str) -> bool:
    # Bulgaria: ten digits; the month has 20 or 40 added for those born before 1900 or from 2000.
    d = _digits(v)
    if len(d) != 10 or not _day_month(int(d[4:6]), int(d[2:4]) % 20):
        return False
    return _weighted(d, [2, 4, 8, 5, 10, 9, 7, 3, 6]) % 11 % 10 == int(d[9])


def _hr_oib(v: str) -> bool:
    # Croatia: eleven digits, check digit by ISO 7064 (mod 11, 10).
    d = _digits(v)
    if len(d) != 11:
        return False
    carry = 10
    for ch in d[:10]:
        carry = (carry + int(ch)) % 10 or 10
        carry = carry * 2 % 11
    return (11 - carry) % 10 == int(d[10])


def _ee_lt(v: str) -> bool:
    # Estonia and Lithuania: eleven digits, a first digit 1 to 6, the birth date, and a check digit found in two rounds.
    d = _digits(v)
    if len(d) != 11 or d[0] not in "123456" or not _day_month(int(d[5:7]), int(d[3:5])):
        return False
    remainder = _weighted(d, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1]) % 11
    if remainder == 10:
        remainder = _weighted(d, [3, 4, 5, 6, 7, 8, 9, 1, 2, 3]) % 11 % 10
    return remainder == int(d[10])


def _gr_amka(v: str) -> bool:
    # Greece: eleven digits opening with the birth date, with a Luhn check.
    d = _digits(v)
    return len(d) == 11 and _day_month(int(d[0:2]), int(d[2:4])) and luhn(d)


def _is_kt(v: str) -> bool:
    # Iceland: ten digits, the birth date first; the ninth is the check digit and the tenth the century (8, 9 or 0).
    d = _digits(v)
    if len(d) != 10 or d[9] not in "890" or not _day_month(int(d[0:2]) % 40, int(d[2:4])):
        return False
    check = 11 - _weighted(d, [3, 2, 7, 6, 5, 4, 3, 2]) % 11
    return check != 10 and check % 11 == int(d[8])


def _luhn_9(v: str) -> bool:
    # Israel: nine digits with a Luhn check.
    d = _digits(v)
    return len(d) == 9 and luhn(d)


def _sa_iqama(v: str) -> bool:
    # Saudi Arabia: ten digits starting 1 (citizen) or 2 (resident), as the central bank's rulebook says, with a Luhn check.
    # The official formula for the last digit is not published; Luhn is what the open validators use, and their examples pass.
    d = _digits(v)
    return len(d) == 10 and d[0] in "12" and luhn(d)


def _sg_nric(v: str) -> bool:
    # Singapore: a letter, seven digits and a check letter; T and G numbers add 4 to the sum.
    s = v.upper()
    total = _weighted(s[1:8], [2, 7, 6, 5, 4, 3, 2]) + (4 if s[0] in "TG" else 0)
    return ("JZIHGFEDCBA" if s[0] in "ST" else "XWUTRQPNMLK")[total % 11] == s[8]


def _hk_id(v: str) -> bool:
    # Hong Kong: one or two letters (A counts 10), six digits and a check character, A for 10.
    s = re.sub(r"[^0-9A-Z]", "", v.upper())
    letters = s[:-7]
    total = (ord(letters[0]) - 55 if len(letters) == 2 else 36) * 9 + (ord(letters[-1]) - 55) * 8
    total += _weighted(s[-7:-1], [7, 6, 5, 4, 3, 2])
    return "0123456789A"[(11 - total % 11) % 11] == s[-1]


def _tw_id(v: str) -> bool:
    # Taiwan: a letter for the place of registration, standing for two digits, and nine digits.
    s = v.upper()
    place = 10 + "ABCDEFGHJKLMNPQRSTUVXYWZIO".find(s[0])
    return (place // 10 + place % 10 * 9 + _weighted(s[1:], [8, 7, 6, 5, 4, 3, 2, 1, 1])) % 10 == 0


def _th_id(v: str) -> bool:
    # Thailand: thirteen digits, never starting with 0 or 9; the first twelve weigh 13 down to 2.
    d = _digits(v)
    return len(d) == 13 and d[0] not in "09" and (11 - _weighted(d, [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) % 11) % 10 == int(d[12])


def _au_abn(v: str) -> bool:
    # Australia, a business number: eleven digits; take 1 from the first and the weighted sum divides by 89.
    d = _digits(v)
    if len(d) != 11 or d[0] == "0":
        return False
    return (_weighted(d, [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]) - 10) % 89 == 0


def _nz_ird(v: str) -> bool:
    # New Zealand, a tax number: eight or nine digits, with a second set of weights when the first gives 10.
    d = _digits(v).rjust(9, "0")
    if len(d) != 9 or not 10_000_000 <= int(d) <= 150_000_000:
        return False
    check = (11 - _weighted(d, [3, 2, 7, 6, 5, 4, 3, 2]) % 11) % 11
    if check == 10:
        check = (11 - _weighted(d, [7, 4, 3, 2, 5, 2, 7, 6]) % 11) % 11
    return check == int(d[8])


def _us_routing(v: str) -> bool:
    # USA, a bank routing number: nine digits, a Federal Reserve prefix, and weights 3, 7, 1 that sum to a multiple of ten.
    d = _digits(v)
    if len(d) != 9:
        return False
    prefix = int(d[:2])
    known = 1 <= prefix <= 12 or 21 <= prefix <= 32 or 61 <= prefix <= 72 or prefix == 80
    return known and _weighted(d, [3, 7, 1, 3, 7, 1, 3, 7, 1]) % 10 == 0


def _bech32(v: str) -> bool:
    # A Bitcoin address that starts "bc1": its last six characters are a checksum (BIP 173, and BIP 350 for the newer kind).
    s = v.lower()
    if s != v and v.upper() != v:
        return False
    values = [3, 3, 0, 2, 3] + ["qpzry9x8gf2tvdw0s3jn54khce6mua7l".find(ch) for ch in s[3:]]
    check = 1
    for value in values:
        top = check >> 25
        check = (check & 0x1FFFFFF) << 5 ^ value
        for i, mask in enumerate((0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3)):
            if top >> i & 1:
                check ^= mask
    return check in (1, 0x2BC830A3)


def _za_tax(v: str) -> bool:
    # South Africa, an income tax number: ten digits starting 0, 1, 2, 3 or 9, with SARS's "modulus 10" check, which is
    # the Luhn check on all ten.
    d = _digits(v)
    return len(d) == 10 and d[0] in "01239" and luhn(d)


def _za_vat(v: str) -> bool:
    # South Africa, a VAT number: ten digits starting with 4, with the same check as the income tax number.
    d = _digits(v)
    return len(d) == 10 and d[0] == "4" and luhn(d)


def _za_paye(v: str) -> bool:
    # South Africa, an employer's PAYE, SDL or UIF number: 7, L or U and nine digits. SARS puts a 4 in place of the first
    # character and then applies the same check.
    s = re.sub(r"[^0-9A-Za-z]", "", v).upper()
    return re.fullmatch(r"[7LU]\d{9}", s) is not None and luhn("4" + s[1:])


_BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def _base58check(v: str) -> bool:
    # An old-style Bitcoin address, starting 1 or 3: 25 bytes written in base 58. The first byte says which kind (0 or 5),
    # and the last four are the start of the SHA-256 of the SHA-256 of the other 21.
    n = 0
    for ch in v:
        i = _BASE58.find(ch)
        if i < 0:
            return False
        n = n * 58 + i
    if n >> 200:
        return False
    raw = n.to_bytes(25, "big")
    # Each leading 1 stands for one zero byte, no more and no fewer.
    if raw[0] not in (0, 5) or len(v) - len(v.lstrip("1")) != len(raw) - len(raw.lstrip(b"\0")):
        return False
    return hashlib.sha256(hashlib.sha256(raw[:21]).digest()).digest()[:4] == raw[21:]


def _si_emso(v: str) -> bool:
    # Slovenia (EMŠO), and the same number in the other countries that came out of Yugoslavia: thirteen digits opening with
    # the day, the month and a three-digit year; the first twelve weigh 7 down to 2, twice.
    d = _digits(v)
    if len(d) != 13 or not _day_month(int(d[0:2]), int(d[2:4])):
        return False
    return -_weighted(d, [7, 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11 % 10 == int(d[12])


def _si_tax(v: str) -> bool:
    # Slovenia, a tax number: eight digits, never starting with 0; the first seven weigh 8 down to 2. A check of 10 is
    # written 0, and a number whose check would be 11 is not given out.
    d = _digits(v)
    if len(d) != 8 or d[0] == "0":
        return False
    check = 11 - _weighted(d, [8, 7, 6, 5, 4, 3, 2]) % 11
    return check != 11 and check % 10 == int(d[7])


def _lu_id(v: str) -> bool:
    # Luxembourg: thirteen digits opening with the birth date, year first. The twelfth is a Luhn check on the first eleven
    # and the thirteenth a Verhoeff check on the same eleven.
    d = _digits(v)
    if len(d) != 13 or d[0:2] not in ("18", "19", "20") or not _day_month(int(d[6:8]), int(d[4:6])):
        return False
    return luhn(d[:12]) and _verhoeff(d[:11] + d[12])


def _hu_tax(v: str) -> bool:
    # Hungary, a person's tax number: ten digits starting with 8; each of the first nine times its place, modulo 11.
    d = _digits(v)
    return len(d) == 10 and d[0] == "8" and _weighted(d, [1, 2, 3, 4, 5, 6, 7, 8, 9]) % 11 == int(d[9])


def _lv_pk(v: str) -> bool:
    # Latvia: eleven digits. An old number opens with the birth date and a digit for the century; a number given out since
    # 2017 opens with 32. The check digit is the same for both.
    d = _digits(v)
    if len(d) != 11:
        return False
    if not d.startswith("32") and not (_day_month(int(d[0:2]), int(d[2:4])) and d[6] in "012"):
        return False
    return (1 + _weighted(d, [10, 5, 8, 4, 2, 1, 6, 3, 7, 9])) % 11 % 10 == int(d[10])


_CY_ODD = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21]


def _cy_tic(v: str) -> bool:
    # Cyprus, a tax number: eight digits and a check letter. The first, third, fifth and seventh digit each stand for
    # another value; the sum modulo 26 gives the letter. Numbers starting 12 are not given out.
    s = re.sub(r"[^0-9A-Za-z]", "", v).upper()
    if not re.fullmatch(r"\d{8}[A-Z]", s) or s.startswith("12"):
        return False
    total = sum(_CY_ODD[int(ch)] if i % 2 == 0 else int(ch) for i, ch in enumerate(s[:8]))
    return "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[total % 26] == s[8]


CHECKS: dict[str, Callable[[str], bool]] = {
    "sa_id": lambda v: is_sa_id(_digits(v)),
    "nhs": lambda v: is_nhs_number(_digits(v)),
    "iban": lambda v: is_iban(v.replace(" ", "")),
    "card": _card,
    "uk_ni": lambda v: is_uk_ni(v.replace(" ", "").upper()),
    "phone_lead": _phone_lead,
    "has_digit": _has_digit,
    "phone_digits": _phone_digits,
    "phone_loose": _phone_loose,
    "luhn": _luhn_card,
    "us_ssn": _us_ssn,
    "us_ein": _us_ein,
    "gps": _gps,
    "secretish": _secretish,
    "ipv6": _ipv6,
    "de_steuer_id": _de_steuer_id,
    "fr_nir": _fr_nir,
    "es_dni": _es_dni,
    "es_nie": _es_nie,
    "it_cf": _it_cf,
    "pl_pesel": _pl_pesel,
    "se_dk": _se_dk,
    "ie_pps": _ie_pps,
    "be_nn": _be_nn,
    "nl_bsn": _nl_bsn,
    "ch_ahv": _ch_ahv,
    "ch_uid": _ch_uid,
    "pt_nif": _pt_nif,
    "ca_sin": _ca_sin,
    "au_tfn": _au_tfn,
    "au_medicare": _au_medicare,
    "verhoeff": _verhoeff,
    "vin": _vin,
    "mrz": _mrz,
    "us_dea": _us_dea,
    "br_cpf": _br_cpf,
    "br_cnpj": _br_cnpj,
    "mx_curp": _mx_curp,
    "mx_clabe": _mx_clabe,
    "cl_rut": _cl_rut,
    "ar_cuit": _ar_cuit,
    "cn_id": _cn_id,
    "jp_my_number": _jp_my_number,
    "kr_rrn": _kr_rrn,
    "tr_kimlik": _tr_kimlik,
    "fi_hetu": _fi_hetu,
    "no_fnr": _no_fnr,
    "at_svnr": _at_svnr,
    "cz_rc": _cz_rc,
    "ro_cnp": _ro_cnp,
    "bg_egn": _bg_egn,
    "hr_oib": _hr_oib,
    "ee_lt": _ee_lt,
    "gr_amka": _gr_amka,
    "is_kt": _is_kt,
    "luhn_9": _luhn_9,
    "sa_iqama": _sa_iqama,
    "sg_nric": _sg_nric,
    "hk_id": _hk_id,
    "tw_id": _tw_id,
    "th_id": _th_id,
    "au_abn": _au_abn,
    "nz_ird": _nz_ird,
    "us_routing": _us_routing,
    "bech32": _bech32,
    "base58check": _base58check,
    "za_tax": _za_tax,
    "za_vat": _za_vat,
    "za_paye": _za_paye,
    "si_emso": _si_emso,
    "si_tax": _si_tax,
    "lu_id": _lu_id,
    "hu_tax": _hu_tax,
    "lv_pk": _lv_pk,
    "cy_tic": _cy_tic,
}

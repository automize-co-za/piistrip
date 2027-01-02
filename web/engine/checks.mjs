/*
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The checks the rules in rules.json name: each takes the text a pattern
 *	matched and says whether it really is that kind of detail (a check
 *	digit, a valid date, a sensible range). A match that fails is dropped.
 *
 *	Kept line for line with src/piistrip/checks.py.
 */

/** @param {string} s */
const digits = (s) => s.replace(/\D/g, '');

/**
 * The Luhn check, on a string of digits (card numbers, SA ID numbers).
 *
 * @param {string} d
 */
export function luhn(d) {
	let sum = 0;
	for (let i = 0; i < d.length; i++) {
		let n = Number(d[d.length - 1 - i]);
		if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
		sum += n;
	}
	return d.length > 0 && sum % 10 === 0;
}

/**
 * A South African ID number: YYMMDD, four digits, citizenship 0–2, a digit,
 * and a Luhn check digit.
 *
 * @param {string} digits 13 digits
 */
export function isSaId(digits) {
	if (!/^\d{13}$/.test(digits)) return false;
	const month = Number(digits.slice(2, 4));
	const day = Number(digits.slice(4, 6));
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	if (!'012'.includes(digits[10] ?? '')) return false;
	return luhn(digits);
}

/**
 * An NHS number (England, Wales, Isle of Man): ten digits, modulus-11 check.
 * Numbers are issued from 4xx and 6xx–7xx; that keeps a random ten-digit
 * reference from passing one time in eleven.
 *
 * @param {string} digits 10 digits
 */
export function isNhsNumber(digits) {
	if (!/^[467]\d{9}$/.test(digits)) return false;
	let sum = 0;
	for (let i = 0; i < 9; i++) sum += Number(digits[i]) * (10 - i);
	const check = 11 - (sum % 11);
	if (check === 10) return false;
	return (check === 11 ? 0 : check) === Number(digits[9]);
}

/**
 * An IBAN: country, two check digits, the account; mod-97 of the
 * rearranged number is 1.
 *
 * @param {string} iban without spaces, upper case
 */
export function isIban(iban) {
	if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
	const moved = iban.slice(4) + iban.slice(0, 4);
	let rest = 0;
	for (const ch of moved) {
		const n = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
		for (const d of n) rest = (rest * 10 + Number(d)) % 97;
	}
	return rest === 1;
}

/**
 * A UK National Insurance number: two letters (not D, F, I, Q, U or V; the
 * second not O; not BG, GB, KN, NK, NT, TN or ZZ), six digits, A–D.
 *
 * @param {string} ni without spaces, upper case
 */
export function isUkNi(ni) {
	if (!/^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(ni)) return false;
	return !['BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ'].includes(ni.slice(0, 2));
}

/** @param {number} n @param {number} low @param {number} high */
const between = (n, low, high) => n >= low && n <= high;

/** Sum of each digit times its weight. @param {string} d @param {number[]} weights */
const weighted = (d, weights) => weights.reduce((sum, w, i) => sum + w * Number(d[i]), 0);

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const CF_ODD = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
// Verhoeff's tables, row after row: multiplication in the group D5, and the permutation.
const VERHOEFF_D = [...'0123456789123406789523401789563401289567401239567859876043216598710432765982104387659321049876543210'].map(Number);
const VERHOEFF_P = [...'01234567891576283094580379614289160435279453126870428657390127938064157046913258'].map(Number);
const EIN_PREFIXES = new Set('01 02 03 04 05 06 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 73 74 75 76 77 80 81 82 83 84 85 86 87 88 90 91 92 93 94 95 98 99'.split(' '));

const CY_ODD = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21];
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// SHA-256's constants: the first 32 bits after the point of the square roots (8) and cube roots (64) of the first primes.
/** @type {number[]} */
const SHA_START = [];
/** @type {number[]} */
const SHA_ROUND = [];
for (let n = 2; SHA_ROUND.length < 64; n++) {
	let prime = true;
	for (let f = 2; f * f <= n; f++) if (n % f === 0) prime = false;
	if (!prime) continue;
	if (SHA_START.length < 8) SHA_START.push(Math.floor((Math.sqrt(n) % 1) * 2 ** 32));
	SHA_ROUND.push(Math.floor((Math.cbrt(n) % 1) * 2 ** 32));
}

/** @param {ArrayLike<number>} list @param {number} i */
const at = (list, i) => list[i] ?? 0;
/** @param {number} x @param {number} by */
const rotate = (x, by) => (x >>> by) | (x << (32 - by));

/**
 * One 64-byte block of SHA-256: `w` holds the block's sixteen words and
 * room for the 48 made from them; `hash` is changed in place.
 *
 * @param {Uint32Array} hash
 * @param {Uint32Array} w
 */
function shaBlock(hash, w) {
	for (let i = 16; i < 64; i++) {
		const a = at(w, i - 15);
		const b = at(w, i - 2);
		w[i] = at(w, i - 16) + (rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3)) + at(w, i - 7) + (rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10));
	}
	let [a, b, c, d, e, f, g, h] = /** @type {[number, number, number, number, number, number, number, number]} */ (Array.from(hash));
	for (let i = 0; i < 64; i++) {
		const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + at(SHA_ROUND, i) + at(w, i)) >>> 0;
		const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
		[h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) >>> 0, c, b, a, (t1 + t2) >>> 0];
	}
	[a, b, c, d, e, f, g, h].forEach((x, i) => { hash[i] = at(hash, i) + x; });
}

/**
 * The SHA-256 of some bytes, as 32 bytes. Written out here because a
 * browser's own SHA-256 only answers later (it is async), and a check must
 * answer at once.
 *
 * @param {number[]} bytes
 * @returns {number[]}
 */
function sha256(bytes) {
	const data = [...bytes, 0x80];
	while (data.length % 64 !== 56) data.push(0);
	const bits = bytes.length * 8;
	data.push(0, 0, 0, 0, (bits >>> 24) & 255, (bits >>> 16) & 255, (bits >>> 8) & 255, bits & 255);
	const hash = Uint32Array.from(SHA_START);
	const w = new Uint32Array(64);
	for (let block = 0; block < data.length; block += 64) {
		for (let i = 0; i < 16; i++) w[i] = (at(data, block + 4 * i) << 24) | (at(data, block + 4 * i + 1) << 16) | (at(data, block + 4 * i + 2) << 8) | at(data, block + 4 * i + 3);
		shaBlock(hash, w);
	}
	return [...hash].flatMap((x) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
}

/** A day and a month that can be on a calendar. @param {number} day @param {number} month */
const dayMonth = (day, month) => between(month, 1, 12) && between(day, 1, 31);

/** The digits of a value, as numbers. @param {string} d */
const sumDigits = (d) => [...d].reduce((sum, ch) => sum + Number(ch), 0);

/**
 * The check digit of a machine-readable passport or ID-card field: weights
 * 7, 3, 1; a letter counts 10 to 35, "<" nothing.
 *
 * @param {string} field
 */
function mrzDigit(field) {
	const total = [...field].reduce((sum, ch, i) => sum + (/\d/.test(ch) ? Number(ch) : ch === '<' ? 0 : ch.charCodeAt(0) - 55) * (i % 3 === 0 ? 7 : i % 3 === 1 ? 3 : 1), 0);
	return String(total % 10);
}

/** @type {Record<string, (value: string) => boolean>} */
export const CHECKS = {
	sa_id: (v) => isSaId(digits(v)),
	nhs: (v) => isNhsNumber(digits(v)),
	iban: (v) => isIban(v.replace(/ /g, '')),
	// A card: 13 to 19 digits that pass Luhn, and not a South African ID (which passes it too).
	card: (v) => { const d = digits(v); return d.length >= 13 && d.length <= 19 && luhn(d) && !isSaId(d); },
	uk_ni: (v) => isUkNi(v.replace(/ /g, '').toUpperCase()),
	// A phone number written in full: it starts with +, 0 or (0, and has 9 to 15 digits.
	phone_lead: (v) => { const d = digits(v); return (v.startsWith('+') || v.startsWith('0') || v.startsWith('(0')) && d.length >= 9 && d.length <= 15; },
	has_digit: (v) => /\d/.test(v),

	phone_digits: (v) => { const n = digits(v).length; return n >= 9 && n <= 15; },

	// After a label ("Phone:", "Fax:") a shorter, local number counts too.
	phone_loose: (v) => { const n = digits(v).length; return n >= 7 && n <= 18; },

	luhn: (v) => { const d = digits(v); return d.length >= 12 && d.length <= 19 && luhn(d); },

	// Area 000, 666 and 900-999 are never issued; nor group 00 or serial 0000.
	us_ssn: (v) => {
		const d = digits(v);
		if (d.length !== 9) return false;
		const area = Number(d.slice(0, 3));
		return area !== 0 && area !== 666 && area < 900 && d.slice(3, 5) !== '00' && d.slice(5) !== '0000';
	},

	us_ein: (v) => EIN_PREFIXES.has(v.slice(0, 2)),


	// Two decimal numbers: the first within 90 either way, the second within 180.
	// Without a degree sign or N, S, E, W it needs four decimals, or "1.250, 2.500" would pass.
	gps: (v) => {
		const n = v.match(/[-+]?\d+\.\d+/g) ?? [];
		if (n.length !== 2 || Math.abs(Number(n[0])) > 90 || Math.abs(Number(n[1])) > 180) return false;
		return /[°NSEW]/.test(v) || n.every((x) => (x.split('.')[1] ?? '').length >= 4);
	},

	// Not a placeholder ("${PASSWORD}", "<token>") and not a plain word ("required").
	secretish: (v) => !/^[$<{%[(*]/.test(v) && !/^\*+$/.test(v) && (/\d/.test(v) || /[^A-Za-z0-9]/.test(v) || (/[a-z]/.test(v) && /[A-Z]/.test(v.slice(1)))),

	// At least two groups and a digit, so "a::b" in code is not an address.
	ipv6: (v) => v.split(':').filter(Boolean).length >= 2 && /\d/.test(v),

	// Germany's tax ID: in the first ten digits exactly one digit comes two or three times, then a check digit.
	de_steuer_id: (v) => {
		const d = digits(v);
		if (d.length !== 11) return false;
		const counts = new Map();
		for (const c of d.slice(0, 10)) counts.set(c, (counts.get(c) ?? 0) + 1);
		const repeats = [...counts.values()].filter((n) => n > 1);
		if (repeats.length !== 1 || (repeats[0] ?? 0) > 3) return false;
		let product = 10;
		for (const c of d.slice(0, 10)) {
			let sum = (Number(c) + product) % 10;
			if (sum === 0) sum = 10;
			product = (sum * 2) % 11;
		}
		const check = 11 - product;
		return (check === 10 ? 0 : check) === Number(d[10]);
	},

	// France's social security number: 13 characters and a two-digit key, 97 minus the number modulo 97.
	fr_nir: (v) => {
		const s = v.replace(/ /g, '').toUpperCase().replace('2A', '19').replace('2B', '18');
		if (!/^\d{15}$/.test(s)) return false;
		return 97 - (Number(s.slice(0, 13)) % 97) === Number(s.slice(13));
	},

	es_dni: (v) => {
		const s = v.replace(/[ -]/g, '').toUpperCase();
		return DNI_LETTERS[Number(s.slice(0, 8)) % 23] === s[8];
	},

	es_nie: (v) => {
		const s = v.replace(/[ -]/g, '').toUpperCase();
		return DNI_LETTERS[Number('XYZ'.indexOf(s[0] ?? '') + s.slice(1, 8)) % 23] === s[8];
	},

	it_cf: (v) => {
		const s = v.toUpperCase();
		let sum = 0;
		for (let i = 0; i < 15; i++) {
			const c = s.charCodeAt(i);
			const n = c <= 57 ? c - 48 : c - 65;
			// Counted from one, the odd places use the table (digits as A to J).
			sum += i % 2 === 0 ? (CF_ODD[n] ?? 0) : n;
		}
		return String.fromCharCode(65 + (sum % 26)) === s[15];
	},

	pl_pesel: (v) => {
		const d = digits(v);
		const month = Number(d.slice(2, 4)) % 20;
		const day = Number(d.slice(4, 6));
		if (month < 1 || month > 12 || day < 1 || day > 31) return false;
		return (10 - (weighted(d, [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]) % 10)) % 10 === Number(d[10]);
	},

	// Sweden: YYMMDD-NNNN with a Luhn check. Denmark: DDMMYY-NNNN, a real date.
	se_dk: (v) => {
		const d = digits(v).slice(-10);
		const [a, b, c] = [Number(d.slice(0, 2)), Number(d.slice(2, 4)), Number(d.slice(4, 6))];
		const swedish = between(b, 1, 12) && (between(c, 1, 31) || between(c, 61, 91)) && luhn(d);
		const danish = digits(v).length === 10 && v.includes('-') && between(a, 1, 31) && between(b, 1, 12);
		return swedish || danish;
	},

	ie_pps: (v) => {
		const s = v.toUpperCase();
		const second = s[8] === undefined || s[8] === 'W' ? 0 : s.charCodeAt(8) - 64;
		const sum = weighted(s, [8, 7, 6, 5, 4, 3, 2]) + second * 9;
		return 'WABCDEFGHIJKLMNOPQRSTUV'[sum % 23] === s[7];
	},

	// Belgium: 97 minus the first nine digits modulo 97; born from 2000, with a 2 in front.
	be_nn: (v) => {
		const d = digits(v);
		const base = Number(d.slice(0, 9));
		const check = Number(d.slice(9));
		return 97 - (base % 97) === check || 97 - ((2000000000 + base) % 97) === check;
	},

	// Canada's social insurance number: nine digits with a Luhn check; none starts with 0 or 8.
	ca_sin: (v) => { const d = digits(v); return d.length === 9 && d[0] !== '0' && d[0] !== '8' && luhn(d); },

	// Australia's tax file number: nine digits, weighted, divisible by 11.
	au_tfn: (v) => { const d = digits(v); return d.length === 9 && weighted(d, [1, 4, 3, 7, 5, 8, 6, 9, 10]) % 11 === 0; },

	// Australia's Medicare card: the ninth digit checks the first eight.
	au_medicare: (v) => { const d = digits(v); return d.length >= 10 && weighted(d, [1, 3, 7, 9, 1, 3, 7, 9]) % 10 === Number(d[8]); },

	// India's Aadhaar: twelve digits with a Verhoeff check.
	verhoeff: (v) => {
		const d = digits(v);
		if (d.length !== 12) return false;
		let c = 0;
		for (let i = 0; i < d.length; i++) c = VERHOEFF_D[c * 10 + (VERHOEFF_P[(i % 8) * 10 + Number(d[d.length - 1 - i])] ?? 0)] ?? 0;
		return c === 0;
	},

	// A vehicle's VIN: the ninth character checks the other sixteen (North American cars; many others follow it).
	vin: (v) => {
		let sum = 0;
		for (let i = 0; i < 17; i++) {
			const at = '0123456789.ABCDEFGH..JKLMN.P.R..STUVWXYZ'.indexOf(v[i] ?? '');
			sum += (at % 10) * (VIN_WEIGHTS[i] ?? 0);
		}
		return '0123456789X'[sum % 11] === v[8];
	},

	// The Netherlands: the "eleven test".
	nl_bsn: (v) => {
		const d = digits(v);
		return d.length === 9 && Number(d) > 0 && (weighted(d, [9, 8, 7, 6, 5, 4, 3, 2]) - Number(d[8])) % 11 === 0;
	},

	// Switzerland: the AHV / AVS number is 13 digits that start with 756 and end in an EAN-13 check digit.
	ch_ahv: (v) => {
		const d = digits(v);
		return d.length === 13 && d.startsWith('756') && (10 - (weighted(d, [1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3]) % 10)) % 10 === Number(d[12]);
	},

	// Switzerland: a company number (UID) is nine digits; the last is 11 minus the weighted sum modulo 11.
	ch_uid: (v) => {
		const d = digits(v);
		const check = d.length === 9 ? (11 - (weighted(d, [5, 4, 3, 2, 7, 6, 5, 4]) % 11)) % 11 : 10;
		return check !== 10 && check === Number(d[8]);
	},

	// Portugal: nine digits, never starting with 0 (4 is in use: 45 is a person who lives abroad), and a last digit of 11 minus the
	// weighted sum of the other eight modulo 11, taken as zero below a remainder of two.
	pt_nif: (v) => {
		const d = digits(v);
		if (d.length !== 9 || d[0] === '0') return false;
		const remainder = weighted(d, [9, 8, 7, 6, 5, 4, 3, 2]) % 11;
		return (remainder < 2 ? 0 : 11 - remainder) === Number(d[8]);
	},

	// The lines at the foot of a passport (two of 44) or an ID card (three of 30): the number, the birth date and the
	// expiry date each carry a check digit, and all three must be right.
	mrz: (v) => {
		const s = v.replace(/\s/g, '');
		if (s.length === 90) return mrzDigit(s.slice(5, 14)) === s[14] && mrzDigit(s.slice(30, 36)) === s[36] && mrzDigit(s.slice(38, 44)) === s[44];
		const line = s.slice(-44);
		if (line.length !== 44) return false;
		return mrzDigit(line.slice(0, 9)) === line[9] && mrzDigit(line.slice(13, 19)) === line[19] && mrzDigit(line.slice(21, 27)) === line[27];
	},

	// USA, a prescriber's DEA number: two letters and seven digits; the first, third and fifth digit plus twice the
	// second, fourth and sixth end in the seventh.
	us_dea: (v) => {
		const d = v.slice(2);
		return (Number(d[0]) + Number(d[2]) + Number(d[4]) + 2 * (Number(d[1]) + Number(d[3]) + Number(d[5]))) % 10 === Number(d[6]);
	},

	// Brazil, a person: eleven digits, the last two each 10 times a weighted sum of those before, modulo 11.
	br_cpf: (v) => {
		const d = digits(v);
		if (d.length !== 11 || new Set(d).size === 1) return false;
		const first = weighted(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) * 10 % 11 % 10;
		const second = weighted(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) * 10 % 11 % 10;
		return first === Number(d[9]) && second === Number(d[10]);
	},

	// Brazil, a company: twelve digits or capital letters (a letter counts its code minus 48) and two check digits.
	br_cnpj: (v) => {
		const s = v.toUpperCase().replace(/[^0-9A-Z]/g, '');
		if (s.length !== 14 || !/^\d\d$/.test(s.slice(12)) || new Set(s).size === 1) return false;
		const values = [...s].map((ch) => ch.charCodeAt(0) - 48);
		for (const [size, weights] of /** @type {[number, number[]][]} */ ([[12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]], [13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]])) {
			const remainder = weights.reduce((sum, w, i) => sum + w * Number(values[i]), 0) % 11;
			if ((remainder < 2 ? 0 : 11 - remainder) !== values[size]) return false;
		}
		return true;
	},

	// Mexico: eighteen characters; each of the first seventeen has a place in the alphabet below, weighted 18 down to 2.
	mx_curp: (v) => {
		const s = v.toUpperCase();
		const total = [...s.slice(0, 17)].reduce((sum, ch, i) => sum + '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'.indexOf(ch) * (18 - i), 0);
		return dayMonth(Number(s.slice(8, 10)), Number(s.slice(6, 8))) && (10 - total % 10) % 10 === Number(s[17]);
	},

	// Mexico, a bank account (CLABE): eighteen digits, weights 3, 7, 1, each product cut to its last digit.
	mx_clabe: (v) => {
		const d = digits(v);
		if (d.length !== 18) return false;
		const total = [...d.slice(0, 17)].reduce((sum, ch, i) => sum + Number(ch) * (i % 3 === 0 ? 3 : i % 3 === 1 ? 7 : 1) % 10, 0);
		return (10 - total % 10) % 10 === Number(d[17]);
	},

	// Chile: the digits from the right weigh 2 to 7 and round again; 11 minus the sum modulo 11, with K for 10.
	cl_rut: (v) => {
		const s = v.replace(/[^0-9Kk]/g, '').toUpperCase();
		const body = s.slice(0, -1);
		const total = [...body].reverse().reduce((sum, ch, i) => sum + Number(ch) * (2 + i % 6), 0);
		return /^\d+$/.test(body) && '0123456789K0'[11 - total % 11] === s.at(-1);
	},

	// Argentina (CUIT, CUIL): eleven digits, 11 minus the weighted sum modulo 11, where 11 counts as 0.
	ar_cuit: (v) => {
		const d = digits(v);
		if (d.length !== 11) return false;
		const check = 11 - weighted(d, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11;
		return check !== 10 && check % 11 === Number(d[10]);
	},

	// China: eighteen characters with the birth date inside; the last is a digit or X from the sum modulo 11.
	cn_id: (v) => {
		const s = v.toUpperCase();
		if (!(between(Number(s.slice(6, 10)), 1900, 2099) && dayMonth(Number(s.slice(12, 14)), Number(s.slice(10, 12))))) return false;
		return '10X98765432'[weighted(s, [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]) % 11] === s[17];
	},

	// Japan: twelve digits; the first eleven, from the right, weigh 2 to 7 and then 2 to 6.
	jp_my_number: (v) => {
		const d = digits(v);
		if (d.length !== 12) return false;
		let total = 0;
		for (let i = 0; i < 11; i++) total += Number(d[10 - i]) * (i < 6 ? i + 2 : i - 4);
		const remainder = total % 11;
		return (remainder <= 1 ? 0 : 11 - remainder) === Number(d[11]);
	},

	// South Korea: a birth date, then a digit 1 to 8 for the century and sex. Numbers given out since late 2020
	// carry no check digit, so only the date is checked.
	kr_rrn: (v) => {
		const d = digits(v);
		return d.length === 13 && dayMonth(Number(d.slice(4, 6)), Number(d.slice(2, 4))) && /^\d{6}[1-8]/.test(d);
	},

	// Turkey: eleven digits, not starting with 0, with two check digits.
	tr_kimlik: (v) => {
		const d = digits(v);
		if (d.length !== 11 || d[0] === '0') return false;
		const odd = sumDigits([...d.slice(0, 9)].filter((_, i) => i % 2 === 0).join(''));
		const even = sumDigits([...d.slice(0, 8)].filter((_, i) => i % 2 === 1).join(''));
		return (((odd * 7 - even) % 10) + 10) % 10 === Number(d[9]) && sumDigits(d.slice(0, 10)) % 10 === Number(d[10]);
	},

	// Finland: the date and the three digits after the sign, read as one number, modulo 31, give the last character.
	fi_hetu: (v) => {
		const s = v.toUpperCase();
		const number = Number(s.slice(0, 6) + s.slice(7, 10));
		return dayMonth(Number(s.slice(0, 2)), Number(s.slice(2, 4))) && '0123456789ABCDEFHJKLMNPRSTUVWXY'[number % 31] === s[10];
	},

	// Norway: eleven digits opening with the birth date (a D-number adds 40 to the day) and ending in two check digits.
	no_fnr: (v) => {
		const d = digits(v);
		if (d.length !== 11 || !dayMonth(Number(d.slice(0, 2)) % 40, Number(d.slice(2, 4)) % 40)) return false;
		const first = 11 - weighted(d, [3, 7, 6, 1, 8, 9, 4, 5, 2]) % 11;
		const second = 11 - weighted(d, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11;
		return first % 11 === Number(d[9]) && second % 11 === Number(d[10]) && first !== 10 && second !== 10;
	},

	// Austria: ten digits; the fourth is the check digit and the last six a birth date (months up to 15 are in use).
	at_svnr: (v) => {
		const d = digits(v);
		if (d.length !== 10 || !(between(Number(d.slice(4, 6)), 1, 31) && between(Number(d.slice(6, 8)), 1, 15))) return false;
		return weighted(d.slice(0, 3) + d.slice(4), [3, 7, 9, 5, 8, 4, 2, 1, 6]) % 11 === Number(d[3]);
	},

	// Czech Republic and Slovakia: ten digits that divide by 11; women have 50 added to the month.
	cz_rc: (v) => {
		const d = digits(v);
		if (d.length !== 10 || !dayMonth(Number(d.slice(4, 6)), Number(d.slice(2, 4)) % 50 % 20)) return false;
		return Number(d) % 11 === 0 || (Number(d.slice(0, 9)) % 11 === 10 && d[9] === '0');
	},

	// Romania: thirteen digits, a first digit for sex and century, the birth date, and a check digit.
	ro_cnp: (v) => {
		const d = digits(v);
		if (d.length !== 13 || d[0] === '0' || !dayMonth(Number(d.slice(5, 7)), Number(d.slice(3, 5)))) return false;
		const remainder = weighted(d, [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9]) % 11;
		return (remainder === 10 ? 1 : remainder) === Number(d[12]);
	},

	// Bulgaria: ten digits; the month has 20 or 40 added for those born before 1900 or from 2000.
	bg_egn: (v) => {
		const d = digits(v);
		if (d.length !== 10 || !dayMonth(Number(d.slice(4, 6)), Number(d.slice(2, 4)) % 20)) return false;
		return weighted(d, [2, 4, 8, 5, 10, 9, 7, 3, 6]) % 11 % 10 === Number(d[9]);
	},

	// Croatia: eleven digits, check digit by ISO 7064 (mod 11, 10).
	hr_oib: (v) => {
		const d = digits(v);
		if (d.length !== 11) return false;
		let carry = 10;
		for (const ch of d.slice(0, 10)) {
			carry = (carry + Number(ch)) % 10 || 10;
			carry = carry * 2 % 11;
		}
		return (11 - carry) % 10 === Number(d[10]);
	},

	// Estonia and Lithuania: eleven digits, a first digit 1 to 6, the birth date, and a check digit found in two rounds.
	ee_lt: (v) => {
		const d = digits(v);
		if (d.length !== 11 || !/^[1-6]/.test(d) || !dayMonth(Number(d.slice(5, 7)), Number(d.slice(3, 5)))) return false;
		let remainder = weighted(d, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1]) % 11;
		if (remainder === 10) remainder = weighted(d, [3, 4, 5, 6, 7, 8, 9, 1, 2, 3]) % 11 % 10;
		return remainder === Number(d[10]);
	},

	// Greece: eleven digits opening with the birth date, with a Luhn check.
	gr_amka: (v) => {
		const d = digits(v);
		return d.length === 11 && dayMonth(Number(d.slice(0, 2)), Number(d.slice(2, 4))) && luhn(d);
	},

	// Iceland: ten digits, the birth date first; the ninth is the check digit and the tenth the century (8, 9 or 0).
	is_kt: (v) => {
		const d = digits(v);
		if (d.length !== 10 || !/[890]$/.test(d) || !dayMonth(Number(d.slice(0, 2)) % 40, Number(d.slice(2, 4)))) return false;
		const check = 11 - weighted(d, [3, 2, 7, 6, 5, 4, 3, 2]) % 11;
		return check !== 10 && check % 11 === Number(d[8]);
	},

	// Israel: nine digits with a Luhn check.
	luhn_9: (v) => {
		const d = digits(v);
		return d.length === 9 && luhn(d);
	},

	// Saudi Arabia: ten digits starting 1 (citizen) or 2 (resident), as the central bank's rulebook says, with a Luhn check.
	// The official formula for the last digit is not published; Luhn is what the open validators use, and their examples pass.
	sa_iqama: (v) => {
		const d = digits(v);
		return d.length === 10 && /^[12]/.test(d) && luhn(d);
	},

	// Singapore: a letter, seven digits and a check letter; T and G numbers add 4 to the sum.
	sg_nric: (v) => {
		const s = v.toUpperCase();
		const total = weighted(s.slice(1, 8), [2, 7, 6, 5, 4, 3, 2]) + (/^[TG]/.test(s) ? 4 : 0);
		return (/^[ST]/.test(s) ? 'JZIHGFEDCBA' : 'XWUTRQPNMLK')[total % 11] === s[8];
	},

	// Hong Kong: one or two letters (A counts 10), six digits and a check character, A for 10.
	hk_id: (v) => {
		const s = v.toUpperCase().replace(/[^0-9A-Z]/g, '');
		const letters = s.slice(0, -7);
		let total = (letters.length === 2 ? letters.charCodeAt(0) - 55 : 36) * 9 + (letters.charCodeAt(letters.length - 1) - 55) * 8;
		total += weighted(s.slice(-7, -1), [7, 6, 5, 4, 3, 2]);
		return '0123456789A'[(11 - total % 11) % 11] === s.at(-1);
	},

	// Taiwan: a letter for the place of registration, standing for two digits, and nine digits.
	tw_id: (v) => {
		const s = v.toUpperCase();
		const place = 10 + 'ABCDEFGHJKLMNPQRSTUVXYWZIO'.indexOf(s.charAt(0));
		return (Math.floor(place / 10) + place % 10 * 9 + weighted(s.slice(1), [8, 7, 6, 5, 4, 3, 2, 1, 1])) % 10 === 0;
	},

	// Thailand: thirteen digits, never starting with 0 or 9; the first twelve weigh 13 down to 2.
	th_id: (v) => {
		const d = digits(v);
		return d.length === 13 && !/^[09]/.test(d) && (11 - weighted(d, [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) % 11) % 10 === Number(d[12]);
	},

	// Australia, a business number: eleven digits; take 1 from the first and the weighted sum divides by 89.
	au_abn: (v) => {
		const d = digits(v);
		if (d.length !== 11 || d[0] === '0') return false;
		return (weighted(d, [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]) - 10) % 89 === 0;
	},

	// New Zealand, a tax number: eight or nine digits, with a second set of weights when the first gives 10.
	nz_ird: (v) => {
		const d = digits(v).padStart(9, '0');
		if (d.length !== 9 || !between(Number(d), 10_000_000, 150_000_000)) return false;
		let check = (11 - weighted(d, [3, 2, 7, 6, 5, 4, 3, 2]) % 11) % 11;
		if (check === 10) check = (11 - weighted(d, [7, 4, 3, 2, 5, 2, 7, 6]) % 11) % 11;
		return check === Number(d[8]);
	},

	// USA, a bank routing number: nine digits, a Federal Reserve prefix, and weights 3, 7, 1 that sum to a multiple of ten.
	us_routing: (v) => {
		const d = digits(v);
		if (d.length !== 9) return false;
		const prefix = Number(d.slice(0, 2));
		const known = between(prefix, 1, 12) || between(prefix, 21, 32) || between(prefix, 61, 72) || prefix === 80;
		return known && weighted(d, [3, 7, 1, 3, 7, 1, 3, 7, 1]) % 10 === 0;
	},

	// A Bitcoin address that starts "bc1": its last six characters are a checksum (BIP 173, and BIP 350 for the newer kind).
	bech32: (v) => {
		const s = v.toLowerCase();
		if (s !== v && v.toUpperCase() !== v) return false;
		const values = [3, 3, 0, 2, 3, ...[...s.slice(3)].map((ch) => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(ch))];
		let check = 1;
		for (const value of values) {
			const top = check >>> 25;
			check = ((check & 0x1ffffff) << 5) ^ value;
			[0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((mask, i) => { if ((top >> i) & 1) check ^= mask; });
		}
		return check === 1 || check === 0x2bc830a3;
	},

	// South Africa, an income tax number: ten digits starting 0, 1, 2, 3 or 9, with SARS's "modulus 10" check, which is
	// the Luhn check on all ten.
	za_tax: (v) => {
		const d = digits(v);
		return d.length === 10 && /^[01239]/.test(d) && luhn(d);
	},

	// South Africa, a VAT number: ten digits starting with 4, with the same check as the income tax number.
	za_vat: (v) => {
		const d = digits(v);
		return d.length === 10 && d[0] === '4' && luhn(d);
	},

	// South Africa, an employer's PAYE, SDL or UIF number: 7, L or U and nine digits. SARS puts a 4 in place of the first
	// character and then applies the same check.
	za_paye: (v) => {
		const s = v.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
		return /^[7LU]\d{9}$/.test(s) && luhn(`4${s.slice(1)}`);
	},

	// An old-style Bitcoin address, starting 1 or 3: 25 bytes written in base 58. The first byte says which kind (0 or 5),
	// and the last four are the start of the SHA-256 of the SHA-256 of the other 21.
	base58check: (v) => {
		let n = 0n;
		for (const ch of v) {
			const i = BASE58.indexOf(ch);
			if (i < 0) return false;
			n = n * 58n + BigInt(i);
		}
		/** @type {number[]} */
		const raw = [];
		for (let i = 0; i < 25; i++) {
			raw.unshift(Number(n & 255n));
			n >>= 8n;
		}
		if (n !== 0n) return false;
		// Each leading 1 stands for one zero byte, no more and no fewer.
		const ones = v.length - v.replace(/^1+/, '').length;
		const zeros = raw.findIndex((byte) => byte !== 0);
		if ((raw[0] !== 0 && raw[0] !== 5) || ones !== zeros) return false;
		const sum = sha256(sha256(raw.slice(0, 21)));
		return [0, 1, 2, 3].every((i) => sum[i] === raw[21 + i]);
	},

	// Slovenia (EMŠO), and the same number in the other countries that came out of Yugoslavia: thirteen digits opening with
	// the day, the month and a three-digit year; the first twelve weigh 7 down to 2, twice.
	si_emso: (v) => {
		const d = digits(v);
		if (d.length !== 13 || !dayMonth(Number(d.slice(0, 2)), Number(d.slice(2, 4)))) return false;
		return (11 - weighted(d, [7, 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11) % 11 % 10 === Number(d[12]);
	},

	// Slovenia, a tax number: eight digits, never starting with 0; the first seven weigh 8 down to 2. A check of 10 is
	// written 0, and a number whose check would be 11 is not given out.
	si_tax: (v) => {
		const d = digits(v);
		if (d.length !== 8 || d[0] === '0') return false;
		const check = 11 - weighted(d, [8, 7, 6, 5, 4, 3, 2]) % 11;
		return check !== 11 && check % 10 === Number(d[7]);
	},

	// Luxembourg: thirteen digits opening with the birth date, year first. The twelfth is a Luhn check on the first eleven
	// and the thirteenth a Verhoeff check on the same eleven.
	lu_id: (v) => {
		const d = digits(v);
		if (d.length !== 13 || !/^(?:18|19|20)/.test(d) || !dayMonth(Number(d.slice(6, 8)), Number(d.slice(4, 6)))) return false;
		return luhn(d.slice(0, 12)) && (CHECKS.verhoeff?.(d.slice(0, 11) + d[12]) ?? false);
	},

	// Hungary, a person's tax number: ten digits starting with 8; each of the first nine times its place, modulo 11.
	hu_tax: (v) => {
		const d = digits(v);
		return d.length === 10 && d[0] === '8' && weighted(d, [1, 2, 3, 4, 5, 6, 7, 8, 9]) % 11 === Number(d[9]);
	},

	// Latvia: eleven digits. An old number opens with the birth date and a digit for the century; a number given out since
	// 2017 opens with 32. The check digit is the same for both.
	lv_pk: (v) => {
		const d = digits(v);
		if (d.length !== 11) return false;
		if (!d.startsWith('32') && !(dayMonth(Number(d.slice(0, 2)), Number(d.slice(2, 4))) && /[012]/.test(d.charAt(6)))) return false;
		return (1 + weighted(d, [10, 5, 8, 4, 2, 1, 6, 3, 7, 9])) % 11 % 10 === Number(d[10]);
	},

	// Cyprus, a tax number: eight digits and a check letter. The first, third, fifth and seventh digit each stand for
	// another value; the sum modulo 26 gives the letter. Numbers starting 12 are not given out.
	cy_tic: (v) => {
		const s = v.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
		if (!/^\d{8}[A-Z]$/.test(s) || s.startsWith('12')) return false;
		const total = [...s.slice(0, 8)].reduce((sum, ch, i) => sum + (i % 2 === 0 ? (CY_ODD[Number(ch)] ?? 0) : Number(ch)), 0);
		return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[total % 26] === s[8];
	},
};

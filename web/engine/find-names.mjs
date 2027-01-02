/*
 *
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Find names. A name has no shape, so it is found from the words around
 *	it ("Mr", "Dear", "Name:", "My name is", "Kind regards"), from who
 *	speaks in a chat, from the name lists and scorer in names.mjs, and from
 *	the names in email addresses. The patterns are in rules.json.
 *
 *	Kept line for line with src/piistrip/_find_names.py.
 *
 */


import { escapeRe, NOT_NAMES, pattern, PLACES, RULES, spans, tailSpans, tester, fill } from './base.mjs';
import { nameKind, nameLikeness } from './names.mjs';

/** @typedef {import('./base.mjs').Finding} Finding */
/** @typedef {import('./base.mjs').Span} Span */

/**
 * Names: after a title, a label, "Dear" or a sign-off, in an email address,
 * and runs of capitalised words that the name lists back up (names.mjs).
 *
 * @param {string} text
 * @returns {Finding[]}
 */
export function findNames(text) {
	const found = [...contextNames(text), ...introNames(text), ...speakerNames(text), ...listedNames(text), ...emailNames(text), ...loneNames(text)];
	found.push(...listNeighbours(text, found));

	/** @type {Finding[]} */
	const out = [];
	for (const [start, , run] of found) {
		const name = trimName(run);
		if (!name) continue;
		const at = text.indexOf(name, start);
		if (at < 0) continue;
		out.push({start: at, end: at + name.length, type: 'name', value: name});
	}
	return out;
}

/* ------------------------------------------------------------ the finders */

/**
 * A name where the words before it say one comes: "Mr", "Name:", "Dear",
 * and, where the words themselves look like a name too, "From:" and the
 * line after "Kind regards".
 *
 * @param {string} text
 * @returns {Span[]}
 */
function contextNames(text) {
	return [
		...tailSpans(text, pattern('name_titled')),
		...tailSpans(text, pattern('name_labelled')),
		...tailSpans(text, pattern('name_greeted')),
		...tailSpans(text, pattern('name_header')).filter(([, , run]) => looksLikeAName(run)),
		...tailSpans(text, pattern('name_sign_off')).filter(([, , run]) => looksLikeAName(run)),
	];
}

/**
 * A name after words that introduce one. After "My name is" any capitalised
 * words count; after weaker words ("this is", "by", "thanks") the lists
 * must be sure of one of them, so "by Friday" stays; after "I am",
 * two words that both look like names count too, and "I am Happy" stays.
 *
 * @param {string} text
 * @returns {Span[]}
 */
function introNames(text) {
	const listed = (/** @type {string} */ run) => looksLikeAName(run) && hasSureName(run);
	// After "I am", two or more words that all look like names are a full name, known to the lists or not: "I'm Abelardo Trevisano".
	const fullName = (/** @type {string} */ run) => ((words) => words.length >= 2 && words.every((w) => !NOT_NAMES.has(w.toLowerCase()) && nameLikeness(w) >= 0.5))(nameWords(run));
	return [
		...tailSpans(text, pattern('name_intro_strong')),
		...tailSpans(text, pattern('name_intro_self')).filter(([, , run]) => listed(run) || fullName(run)),
		...tailSpans(text, pattern('name_intro_weak')).filter(([, , run]) => listed(run)),
	];
}

/**
 * Who speaks, in a script or a chat: "Lisa: Remember me?". Only a first
 * name the lists are sure of, so "Note:" and "Subject:" stay.
 *
 * @param {string} text
 * @returns {Span[]}
 */
function speakerNames(text) {
	return tailSpans(text, pattern('name_speaker')).filter(([, , word]) => sureFirst(word));
}

/**
 * A first name on its own, with nothing around it to say so: "Remember me,
 * Nathan?". Only one the lists are sure of: not also an everyday word
 * ("Will", "Grace") and not also a place ("Georgia", "Florence").
 *
 * @param {string} text
 * @returns {Span[]}
 */
function loneNames(text) {
	return spans(text, pattern('name_lone')).filter((span) => sureFirst(span[2]) && !NOT_NAMES.has(span[2].toLowerCase()) && !PLACES.has(span[2].toLowerCase()) && !isPlace(text, span));
}

/**
 * Names with nothing around them to say so: a run of capitalised words the
 * lists back up, "J. Miller", "JOHN SMITH" and "Smith, John".
 *
 * @param {string} text
 * @returns {Span[]}
 */
function listedNames(text) {
	return [
		...spans(text, pattern('name_run')).flatMap(withoutTitles).map(withoutLeadWord).filter((span) => isNameRun(span[2]) && !isPlace(text, span)),
		...spans(text, pattern('name_initials')).filter(([, , run]) => isInitialledName(run)),
		...spans(text, pattern('name_capitals')).filter(([, , run]) => isCapitalsName(run)),
		...reversedSpans(text).filter(([, , run]) => isReversedName(run)),
	];
}

// How far back to look for the capitalised word that rules out "Smith, John".
const BEFORE = 200;

/**
 * "Smith, John", but not inside a list of full names: "Emily Johnson, Emily
 * Davis" has "Johnson, Emily" in it. The "no capitalised word just before"
 * rule is checked here, one start at a time, because Python cannot write it
 * inside the pattern.
 *
 * @param {string} text
 * @returns {Span[]}
 */
function reversedSpans(text) {
	const re = new RegExp(fill(RULES.patterns.name_reversed), 'gu');
	const notAfter = tester('name_reversed_not_after');
	/** @type {Span[]} */
	const out = [];
	let pos = 0;
	for (;;) {
		re.lastIndex = pos;
		const m = re.exec(text);
		if (!m) return out;
		if (notAfter.test(text.slice(Math.max(0, m.index - BEFORE), m.index))) {
			pos = m.index + 1;
			continue;
		}
		out.push([m.index, m.index + m[0].length, m[0]]);
		pos = m.index + m[0].length;
	}
}

/**
 * A name in a list next to a name already found ("Grace Okonkwo, Will
 * Smith"), when the lists know every word of it: the list says it is a
 * person, the words say it is a name, though both are everyday words too.
 *
 * @param {string} text
 * @param {Span[]} found
 * @returns {Span[]}
 */
function listNeighbours(text, found) {
	/** @type {Span[]} */
	const out = [];
	const after = tester('name_neighbour');
	for (const [, end] of found) {
		const m = after.exec(text.slice(end, end + 120));
		const run = m?.[1];
		if (!m || !run || !nameWords(run).every(known)) continue;
		const start = end + m[0].length - run.length;
		out.push([start, start + run.length, run]);
	}
	return out;
}

/**
 * "John Smith" wherever the text has it, when an email address in the text
 * is john.smith@… and the lists know one of the two names: the address
 * says those two words are a person.
 *
 * @param {string} text
 * @returns {Span[]}
 */
function emailNames(text) {
	/** @type {Span[]} */
	const out = [];
	for (const m of text.matchAll(pattern('name_in_email'))) {
		const [, a, b] = m;
		if (!a || !b || !(sureFirst(a) || sureSurname(b))) continue;
		out.push(...spans(text, new RegExp(`(?<![\\p{L}])${escapeRe(a)}[ \\t]+${escapeRe(b)}(?![\\p{L}])`, 'giu')));
	}
	return out;
}

/* ------------------------------------------------- is this run a name? */

/**
 * Drop trailing words that are not names ("John Smith Invoice" → "John
 * Smith"); null if nothing name-like is left.
 *
 * @param {string} run
 */
function trimName(run) {
	const words = run.split(/\s+/);
	/** @param {string|undefined} w */
	const notName = (w) => w !== undefined && NOT_NAMES.has(w.toLowerCase().replace(/\.$/, ''));
	while (notName(words[words.length - 1])) words.pop();
	while (notName(words[0])) words.shift();
	if (!words.length) return null;
	// At least one real word, not only initials ("S.I.").
	if (!words.some((w) => w.replace(/\.$/, '').length > 1 && !w.includes('.'))) return null;
	return words.join(' ');
}

/**
 * A run without a first word that is no first name, when the rest opens
 * with a sure first name: "Ask Fiona Smith" → "Fiona Smith". A sentence often opens with a
 * capitalised everyday word. Without this the run fails as a whole and only
 * "Fiona" is taken, which leaves "Smith".
 *
 * @param {Span} span
 * @returns {Span}
 */
function withoutLeadWord(span) {
	const [start, end, run] = span;
	const m = /^(\p{Lu}\p{Ll}+)\s+(?=\S+\s+\S)/u.exec(run);
	if (!m || nameKind(m[1] ?? '').first) return span;
	const rest = run.slice(m[0].length);
	return sureFirst(rest.split(/\s+/u)[0]) && isNameRun(rest) ? [start + m[0].length, end, rest] : span;
}

/**
 * A run of capitalised words cut where a word is no name ("Sales Director
 * Jennifer Martinez" → "Jennifer Martinez"), each piece kept with
 * where it starts.
 *
 * @param {Span} span
 * @returns {Span[]}
 */
function withoutTitles([start, , run]) {
	/** @type {Span[]} */
	const out = [];
	/** @type {Array<{at: number, word: string}>} */
	let piece = [];
	const flush = () => {
		const first = piece[0];
		const last = piece[piece.length - 1];
		if (first && last && piece.length > 1) out.push([start + first.at, start + last.at + last.word.length, run.slice(first.at, last.at + last.word.length)]);
		piece = [];
	};
	for (const m of run.matchAll(/\S+/g)) {
		if (NOT_NAMES.has(m[0].toLowerCase().replace(/\.$/, ''))) flush();
		else piece.push({at: m.index, word: m[0]});
	}
	flush();
	return out;
}

/**
 * A place, not a person: the run starts with "San" or "Los", or comes
 * straight after one.
 *
 * @param {string} text
 * @param {Span} span
 */
function isPlace(text, [start, , run]) {
	return tester('place_first').test(run) || tester('place_before').test(text.slice(Math.max(0, start - 8), start));
}

/** @param {string} run @returns {string[]} the words of a name, without "van", "de" and initials */
const nameWords = (run) => run.split(/\s+/).filter((w) => w.replace(/\.$/, '').length > 1 && !tester('particle_word').test(w));

/** @param {string} word a name the lists know */
const known = (word) => ((k) => k.first || k.surname)(nameKind(word));
/** @param {string|undefined} word a first name that is not also an everyday word */
const sureFirst = (word) => word !== undefined && ((k) => k.first && !k.word)(nameKind(word));
/** @param {string|undefined} word a surname that is not also an everyday word */
const sureSurname = (word) => word !== undefined && ((k) => k.surname && !k.word)(nameKind(word));
/** @param {string|undefined} word a surname, or a word that looks like one */
const likelySurname = (word) => word !== undefined && known(word) && nameLikeness(word) >= 0.5;
/** @param {string} run a name with a word the lists are sure of */
const hasSureName = (run) => nameWords(run).some((w) => sureFirst(w) || sureSurname(w));

/**
 * "Jennifer Martinez", "Mark Johnson", "Oyelaran Johnson": a first name the
 * lists are sure of, or a weaker one (an everyday word, or no list has it
 * but it looks like a name) with a surname the lists are sure of.
 *
 * @param {string} run
 */
function isNameRun(run) {
	const words = nameWords(run);
	const first = words[0];
	const last = words.length > 1 ? words[words.length - 1] : undefined;
	if (first === undefined || last === undefined || NOT_NAMES.has(first.toLowerCase())) return false;
	if (sureFirst(first)) return true;
	if (nameKind(first).first) return sureSurname(last) || likelySurname(last);
	return sureSurname(last) && nameLikeness(first) >= 0.7;
}

/** "J. Miller", "J.P. de la Cruz": initials, then a surname, or "van der", "de" and a capitalised word. @param {string} run */
function isInitialledName(run) {
	return sureSurname(nameWords(run).pop()) || run.split(/\s+/).some((w) => tester('particle_word').test(w));
}

/** "JOHN SMITH": in capitals only with a first name and a surname the lists know. @param {string} run */
function isCapitalsName(run) {
	const words = nameWords(run);
	return words.length >= 2 && sureFirst(words[0]) && Boolean(nameKind(words[words.length - 1] ?? '').surname);
}

/** "Smith, John": a surname, a comma, a first name. @param {string} run */
function isReversedName(run) {
	const [surname, first] = run.split(/,\s+/);
	return surname !== undefined && surname !== first && nameKind(surname).surname && sureFirst(first);
}

/**
 * Words after "From:" or a sign-off that look like a name, not "The
 * Finance Team": every word a name the lists know or name-like, and at
 * least one the lists know.
 *
 * @param {string} run
 */
function looksLikeAName(run) {
	const words = nameWords(trimName(run) ?? '');
	if (!words.length) return false;
	const listed = words.filter(known);
	return listed.length > 0 && words.every((w) => listed.includes(w) || nameLikeness(w) >= 0.6);
}

/*
 *
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Find street addresses: from street words ("Road", "Straat", "rue"), PO
 *	boxes, whatever follows an "Address:" label, and UK postcodes. The
 *	patterns are in rules.json.
 *
 *	Kept line for line with src/piistrip/_find_addresses.py.
 *
 */


import { fill, pattern, RULES, SIGN_OFFS, spans, tailSpans } from './base.mjs';

/** @typedef {import('./base.mjs').Finding} Finding */

// Streets written the European way: "Hauptstraße 12", "12 rue de la Paix", "Calle Mayor 5".
const EUROPEAN = RULES.address_shapes.map((shape) => new RegExp(fill(shape.pattern), 'gu'));
const UK_POSTCODE = new RegExp(fill(RULES.uk_postcode), 'gu');

/**
 * Street addresses ("12 Long Street, Gardens, Cape Town, 8001"), PO boxes,
 * whatever follows an "Address:" label, and UK postcodes.
 *
 * @param {string} text
 * @returns {Finding[]}
 */
export function findAddresses(text) {
	/** @type {Finding[]} */
	const out = [];
	for (const re of [pattern('address_street'), ...EUROPEAN, pattern('address_box')]) {
		for (const [start, end, value] of spans(text, re)) out.push({start, end, type: 'address', value});
	}

	// "Address: …" to the end of the line, and up to three short lines after
	// it that look like more of the same (no label of their own).
	for (const [start, , value] of tailSpans(text, pattern('address_labelled'))) {
		const trimmed = withoutSignOff(value).replace(/[\s.]+$/, '');
		out.push({start, end: start + trimmed.length, type: 'address', value: trimmed});
	}

	for (const [start, end, value] of spans(text, UK_POSTCODE)) out.push({start, end, type: 'postcode', value});
	return out;
}

/**
 * `line` without the commas, full stops and exclamation marks at its end.
 * A loop, because the pattern for it (/[,.!]+$/) is slow on a long run of marks.
 *
 * @param {string} line
 */
export function withoutEndMarks(line) {
	let end = line.length;
	while (end > 0 && ',.!'.includes(line.charAt(end - 1))) end--;
	return line.slice(0, end);
}

/**
 * The lines after "Address:" that are still the address: not past a line
 * that ends a sentence, and not a sign-off ("Kind regards") or what follows it.
 *
 * @param {string} value
 */
function withoutSignOff(value) {
	const lines = value.split('\n');
	let keep = 1;
	while (keep < lines.length) {
		const before = (lines[keep - 1] ?? '').trimEnd();
		const line = withoutEndMarks((lines[keep] ?? '').trim().toLowerCase());
		if (before.endsWith('.') || SIGN_OFFS.includes(line)) break;
		keep++;
	}
	return lines.slice(0, keep).join('\n');
}

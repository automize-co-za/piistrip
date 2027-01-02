/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Made-up text by the thousand, and the rules that must hold for all of it.
 *
 *	The other tests use text someone thought of. These let fast-check build
 *	text from the pieces that matter here (label words, digits, names,
 *	brackets, odd characters) and look for one that breaks a rule.
 *	tests/test_fuzz.py does the same for the Python version.
 *
 *	A plain run tries the same 300 texts every time, so a pull request never
 *	fails for a text nobody has seen. To hunt for new ones, ask for more:
 *
 *		FUZZ=20000 npx vitest run test/fuzz.test.js
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detect, LABELS } from '../engine/detect.mjs';
import { find, restoreText, strip, stripText } from '../engine/index.mjs';
import { matchesIn } from '../engine/pseudonymise.mjs';
import { useNameData } from '../engine/names.mjs';
import NAMES from '../engine/names.json' with { type: 'json' };
import RULES from '../engine/rules.json' with { type: 'json' };

useNameData(NAMES);

const WORDS = [...new Set(RULES.shapes.flatMap((/** @type {{labels?: string[]}} */ shape) => shape.labels ?? []))].sort();
const chars = (/** @type {string} */ from, /** @type {number} */ max) => fc.string({unit: fc.constantFrom(...from), minLength: 1, maxLength: max});
const PIECE = fc.oneof(
	fc.constantFrom(...WORDS),
	fc.constantFrom('Jennifer Martinez', 'Dear', 'Mr', 'Cher', '536-22-8726', 'jen@example.com', 'Acme Holdings (Pty) Ltd'),
	fc.constantFrom('Martinez Holdings Ltd', 'Stel-Tech Inc.', 'Director', ' of ', ' for ', ' and ', 'Acme Holdings'),
	fc.constantFrom('[Name 1]', '[US SSN 1]', '[Email 2]', '[', ']', '14 Main Street', '@', '.'),
	chars('0123456789 -/.', 16),
	chars('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 12),
	fc.string({unit: 'grapheme', maxLength: 6}),
	fc.constantFrom(' ', ' ', ': ', ', ', '\n', '\t'),
);
const TEXT = fc.array(PIECE, {maxLength: 40}).map((pieces) => pieces.join(''));
const HUNT = Number(process.env.FUZZ ?? 0);
const RUNS = HUNT ? {numRuns: HUNT} : {numRuns: 300, seed: 20270102};

describe('any text at all', () => {
	it('gives finds that are pieces of the text, in order', async () => {
		await fc.assert(fc.property(TEXT, fc.boolean(), (text, on) => {
			let end = 0;
			for (const f of detect(text, null, {dates: on, urls: on, companies: on})) {
				expect(f.start).toBeGreaterThanOrEqual(end);
				expect(f.end).toBeGreaterThan(f.start);
				expect(text.slice(f.start, f.end)).toBe(f.value);
				expect(LABELS).toHaveProperty(f.type);
				end = f.end;
			}
		}), RUNS);
	});

	it('comes back as it was after strip and restore', async () => {
		await fc.assert(fc.asyncProperty(TEXT, fc.boolean(), async (text, on) => {
			const done = await stripText(text, null, {dates: on, urls: on, companies: on});
			// Two ways of writing one detail share a label and come back as the first; that is by design.
			const oneFormEach = done.key.entries.every((entry) => entry.values.length === 1);
			// A part of a name ("Jennifer") is replaced on its own and comes back as the full name: issue #18.
			const aNameInParts = done.key.entries.some((entry) => entry.type === 'name' && entry.values[0].trim().includes(' '));
			if (oneFormEach && !aNameInParts) expect(restoreText(done.text, done.key).text).toBe(text);
		}), RUNS);
	});

	it('never gives out a label the text already holds', async () => {
		await fc.assert(fc.asyncProperty(TEXT, async (text) => {
			const done = await stripText(text);
			for (const entry of done.key.entries) expect(text).not.toContain(entry.label);
		}), RUNS);
	});

	it('replaces whatever it finds', async () => {
		const alnum = /[\p{L}\p{N}]/u;
		await fc.assert(fc.asyncProperty(TEXT, fc.boolean(), async (text, on) => {
			const options = {dates: on, urls: on, companies: on};
			const done = strip(text, await find(text, options));
			const gone = new Array(text.length).fill(false);
			for (const m of matchesIn(text, done.matchers)) gone.fill(true, m.start, m.end);
			for (const f of detect(text, null, options)) {
				// Glued to a letter or digit, a find is listed but left in the text, by design.
				const glued = alnum.test(Array.from(text.slice(0, f.start)).pop() ?? '') || alnum.test(Array.from(text.slice(f.end))[0] ?? '');
				if (glued || f.value.trim().length < 2) continue;
				for (let i = f.start; i < f.end; i++) expect(gone[i] || /\s/.test(text.charAt(i)), `${f.type} ${f.value}`).toBe(true);
			}
		}), RUNS);
	});
});

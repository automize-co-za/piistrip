/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The parts the package hands out besides find() and strip(): enough to
 *	strip a table and several texts with one key, as a tool for files does.
 *	Everything here comes from the package's one entry, index.mjs.
 *	tests/test_public_api.py holds the Python version to the same answers.
 */

import { describe, expect, it } from 'vitest';
import NAMES from '../engine/names.json' with { type: 'json' };
import * as piistrip from '../engine/index.mjs';

const {
	assignLabels, buildMatchers, countLabels, detect, entitiesFrom, hasNameData, headerType, LABELS,
	matchesIn, parseKey, replaceAll, restoreMatches, useNameData,
} = piistrip;

describe('the parts of the package', () => {
	it('takes name lists you load yourself', () => {
		useNameData(NAMES);
		expect(hasNameData()).toBe(true);
	});

	it('strips a table and a letter with one key', () => {
		// A table: the header says what each cell holds.
		const header = ['Surname', 'ID Number', 'Notes'];
		const row = ['Martinez', 'A-7781', 'Call 202-555-0143 after five'];
		const kinds = header.map((h) => headerType(h));
		expect(kinds).toEqual(['name', 'id', null]);
		const letter = 'Dear Mrs Martinez, we tried 202-555-0143 twice.';

		const finds = [...row.flatMap((cell, i) => detect(cell, kinds[i])), ...detect(letter)];
		const entities = entitiesFrom(finds);
		const {labels, key} = assignLabels(entities);
		const matchers = buildMatchers(entities, labels);

		expect(row.map((cell) => replaceAll(cell, matchers))).toEqual(['[Name 1]', '[ID number 1]', 'Call [Phone 1] after five']);
		const stripped = replaceAll(letter, matchers);
		expect(stripped).toBe('Dear Mrs [Name 1], we tried [Phone 1] twice.');
		expect(matchesIn(letter, matchers).map((m) => m.label)).toEqual(['[Name 1]', '[Phone 1]']);
		expect(countLabels([...row, letter], matchers).get('[Phone 1]')).toBe(2);

		// The key, saved and read again, says where its labels are.
		const read = parseKey(JSON.stringify(key));
		expect(restoreMatches(stripped, read).matches.map((m) => m.label)).toEqual(['Martinez', '202-555-0143']);
		expect(LABELS.phone).toBe('Phone');
	});

	it('hands out every part its own comment names', () => {
		for (const name of ['find', 'strip', 'stripText', 'restoreText', 'loadNames', 'manualEntity']) expect(piistrip).toHaveProperty(name);
	});
});

/*
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Rewrites the expected answers in ../cases/cases.json from the browser
 *	version. Both versions are then tested against that file, so they cannot
 *	drift apart: web/test/cases.test.mjs and tests/test_cases.py.
 *
 *	Run it after a deliberate change to the rules, read the difference it
 *	makes to cases.json, then make the same change in the Python version:
 *
 *	  node scripts/update-cases.mjs            rewrite the answers
 *	  node scripts/update-cases.mjs more.txt   also add each line of more.txt
 *	                                           as a new case (\n for a line break;
 *	                                           start a line with "[dates,urls] " to
 *	                                           switch those options on for it)
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { syncData } from './sync-data.mjs';

syncData();
// Loaded after the copy above: a plain import would run first.
const { detect } = await import('../engine/detect.mjs');
const { useNameData } = await import('../engine/names.mjs');
const { assignLabels, buildMatchers, entitiesFrom, replaceAll } = await import('../engine/pseudonymise.mjs');

const here = (path) => new URL(path, import.meta.url);
useNameData(JSON.parse(readFileSync(here('../engine/names.json'), 'utf8')));

/**
 * @param {string} text
 * @param {{dates?: boolean, urls?: boolean, companies?: boolean}} [options] a case that switches these on carries them
 */
export function answer(text, options) {
	const findings = detect(text, null, options ?? {});
	const entities = entitiesFrom(findings);
	const {labels} = assignLabels(entities, null, text);
	return {text, ...(options ? {options} : {}), findings: findings.map((f) => [f.type, f.value]), stripped: replaceAll(text, buildMatchers(entities, labels))};
}

const file = here('../../cases/cases.json');
/** @type {Map<string, {dates?: boolean, urls?: boolean, companies?: boolean}|undefined>} text => its options */
const cases = new Map(JSON.parse(readFileSync(file, 'utf8')).map((c) => [c.text, c.options]));
if (process.argv[2]) {
	for (const line of readFileSync(process.argv[2], 'utf8').split('\n')) {
		if (!line.trim()) continue;
		// "[dates,urls] the text" switches those options on for that case.
		const m = /^\[([a-z,]+)\] (.*)$/.exec(line);
		const text = (m?.[2] ?? line).replace(/\\n/g, '\n').replace(/\\t/g, '\t');
		if (!cases.has(text)) cases.set(text, m?.[1] ? Object.fromEntries(m[1].split(',').map((name) => [name, true])) : undefined);
	}
}
writeFileSync(file, JSON.stringify([...cases].map(([text, options]) => answer(text, options)), null, 1) + '\n');
console.log(`${cases.size} cases written`);

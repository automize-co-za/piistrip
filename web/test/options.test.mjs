import { describe, expect, it } from 'vitest';
import { CHECKS } from '../engine/checks.mjs';
import { find, restoreText, stripText } from '../engine/index.mjs';

// The switches and your own word lists: what find() takes beyond the text.
// tests/test_options.py holds the Python version to the same answers.
const TEXT = 'Seen 12/03/2024 by Thabo Mokoena for Project Kestrel at https://example.com/u/7. Ref Acme Holdings.';

describe('options', () => {
	it('leaves dates and web addresses unless asked for', async () => {
		const plain = (await stripText(TEXT)).text;
		expect(plain).toContain('12/03/2024');
		expect(plain).toContain('https://example.com/u/7');
		const dated = (await stripText(TEXT, null, {dates: true})).text;
		expect(dated).not.toContain('12/03/2024');
		expect(dated).toContain('https://example.com/u/7');
		expect((await stripText(TEXT, null, {urls: true})).text).toContain('at [Web address 1].');
	});

	it('leaves company names unless asked for, and puts them back as written', async () => {
		const text = 'Acme Holdings (Pty) Ltd signed, and Beta Inc. was paid.';
		expect((await stripText(text)).text).toBe(text);
		const stripped = await stripText(text, null, {companies: true});
		expect(stripped.text).toBe('[Company 1] signed, and [Company 2] was paid.');
		expect(restoreText(stripped.text, stripped.key).text).toBe(text);
		// Without its legal ending, and in capitals, it is the same company.
		const again = await stripText('Acme Holdings (Pty) Ltd signed. Later ACME HOLDINGS paid Beta Inc.', null, {companies: true});
		expect(again.text).toBe('[Company 1] signed. Later [Company 1] paid [Company 2].');
	});

	it('takes out your own words in any case, and puts them back as written', async () => {
		const text = TEXT + ' PROJECT KESTREL is late.';
		const done = await stripText(text, null, {always: ['project kestrel', 'Acme Holdings', 'not in the text']});
		expect(done.text).toBe('Seen 12/03/2024 by [Name 1] for [Listed word 1] at https://example.com/u/7. Ref [Listed word 2]. [Listed word 1] is late.');
		expect((await find(TEXT, {always: ['not in the text']})).filter((e) => e.type === 'custom')).toEqual([]);
		// The key holds the text's own spelling, not the list's.
		const once = await stripText(TEXT, null, {always: ['project kestrel', 'ACME HOLDINGS']});
		expect(once.text).not.toContain('Kestrel');
		expect(restoreText(once.text, once.key).text).toBe(TEXT);
	});

	it('leaves a word alone when told to, and still takes out the rest', async () => {
		expect((await stripText(TEXT)).text).toContain('[Name 1]');
		const done = (await stripText(TEXT, null, {never: ['thabo mokoena']})).text;
		expect(done).toContain('Thabo Mokoena');
		expect(done).not.toContain('[Name');
		expect((await stripText(TEXT, null, {never: ['Someone Else']})).text).toContain('[Name 1]');
	});

	it.each([
		['ca_sin', '130 692 544', '130 692 545'],
		['au_tfn', '123 456 782', '123 456 783'],
		['au_medicare', '2123 45670 1', '2123 45671 1'],
		['verhoeff', '2341 2341 2346', '2341 2341 2341'],
		['vin', '1HGCM82633A004352', '1HGCM82633A004353'],
	])('%s takes a good number and refuses the one next to it', (name, good, bad) => {
		expect(CHECKS[name](good)).toBe(true);
		expect(CHECKS[name](bad)).toBe(false);
	});

	it('refuses a Canadian number that starts with 0', () => {
		expect(CHECKS.ca_sin('046 454 286')).toBe(false);
	});
});

describe('a label with an apostrophe', () => {
	it('is put back whether the answer kept it straight or made it curly', async () => {
		const stripped = await stripText("Driver's license: D1234567 for Jennifer Martinez.");
		expect(stripped.text).toBe("Driver's license: [Driver's license 1] for [Name 1].");
		expect(restoreText("Checked [Driver's license 1].", stripped.key).text).toBe('Checked D1234567.');
		expect(restoreText('Checked [Driver’s license 1].', stripped.key).text).toBe('Checked D1234567.');
	});

	it('leaves a label the key does not have, and reports it as written', async () => {
		const stripped = await stripText("Driver's license: D1234567");
		const other = restoreText('See [Driver’s license 2].', stripped.key);
		expect(other.text).toBe('See [Driver’s license 2].');
		expect(other.unknown).toEqual(['[Driver’s license 2]']);
	});
});

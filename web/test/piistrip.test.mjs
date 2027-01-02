import { describe, it, expect } from 'vitest';
import { vi } from 'vitest';
import * as namesPart from '../engine/names.mjs';
import NAMES from '../engine/names.json' with { type: 'json' };
import * as detectPart from '../engine/detect.mjs';
import { CHECKS } from '../engine/checks.mjs';
import * as pseudoPart from '../engine/pseudonymise.mjs';
import { restoreText, stripText } from '../engine/index.mjs';

namesPart.useNameData(NAMES);

const { nameKind, nameLikeness } = namesPart;
const { detect, headerType, isIban, isNhsNumber, isSaId, isUkNi, luhn, resolveOverlaps } = detectPart;
const { assignLabels, buildMatchers, countLabels, entitiesFrom, keyOf, manualEntity, matchesIn, nameParts, parseKey, replaceAll, restoreMatches } = pseudoPart;

// piistrip: everything runs in the browser.
// These hold the finders to their checks, the labels to "same detail, same
// label", and restoring to "exactly what was there".

const types = (text, hint) => detect(text, hint).map((f) => [f.type, f.value]);

describe('checks', () => {
	it('Luhn accepts a valid card and rejects one digit off', () => {
		expect(luhn('4111111111111111')).toBe(true);
		expect(luhn('4111111111111112')).toBe(false);
		expect(luhn('')).toBe(false);
	});

	it('an SA ID needs a real date, citizenship 0–2 and its check digit', () => {
		expect(isSaId('8001015009087')).toBe(true);
		expect(isSaId('8001015009088')).toBe(false); // check digit
		expect(isSaId('8013015009087')).toBe(false); // month 13
		expect(isSaId('8001005009087')).toBe(false); // day 0
		expect(isSaId('8001015009387')).toBe(false); // citizenship 3
		expect(isSaId('800101500908')).toBe(false);
	});

	it('an NHS number passes modulus 11 and starts 4, 6 or 7', () => {
		expect(isNhsNumber('4010232137')).toBe(true);
		expect(isNhsNumber('4010232138')).toBe(false);
		// 943 476 5919 has a valid check digit but is from the test range.
		expect(isNhsNumber('9434765919')).toBe(false);
	});

	it('an IBAN passes mod 97', () => {
		expect(isIban('GB82WEST12345698765432')).toBe(true);
		expect(isIban('GB82WEST12345698765433')).toBe(false);
		expect(isIban('GB82')).toBe(false);
	});

	it('a UK NI number has allowed letters and no reserved prefix', () => {
		expect(isUkNi('AB123456C')).toBe(true);
		expect(isUkNi('QQ123456C')).toBe(false); // Q is never first
		expect(isUkNi('GB123456A')).toBe(false); // reserved
		expect(isUkNi('AB123456E')).toBe(false); // suffix A–D
	});
});

describe('detect', () => {
	it('finds numbers by shape and check, and drops ones that fail', () => {
		expect(types('ID 8001015009087 card 4111 1111 1111 1111 IBAN GB82 WEST 1234 5698 7654 32')).toEqual([
			['sa_id', '8001015009087'], ['card', '4111 1111 1111 1111'], ['iban', 'GB82 WEST 1234 5698 7654 32'],
		]);
		expect(types('ref 8001015009088 and 4111 1111 1111 1112')).toEqual([]);
	});

	it('finds emails, phones and NI numbers', () => {
		expect(types('Mail a.b+c@mail.example.co.za, call 082 555 1234 or +44 7700 900123. NI AB 12 34 56 C.')).toEqual([
			['email', 'a.b+c@mail.example.co.za'], ['phone', '082 555 1234'], ['phone', '+44 7700 900123'], ['uk_ni', 'AB 12 34 56 C'],
		]);
	});

	it('does not take a year, an amount or a date for a phone number', () => {
		expect(types('Paid 12500 on 2024-01-15, total 1 250 000.')).toEqual([]);
	});

	it('finds names after a title, a label and Dear, and a known first name with a surname', () => {
		expect(types('Dear Mr John Smith,')).toEqual([['name', 'John Smith']]);
		expect(types('Name: Thandi van der Merwe')).toEqual([['name', 'Thandi van der Merwe']]);
		expect(types('Hello Nomsa, Pieter Botha called.')).toEqual([['name', 'Nomsa'], ['name', 'Pieter Botha']]);
		expect(types('SURNAME: DLAMINI')).toEqual([['name', 'DLAMINI']]);
	});

	it('leaves "Dear Sir" and capitalised words that are not names alone', () => {
		expect(types('Dear Sir, the Invoice Total for Standard Bank is due on Monday.')).toEqual([]);
	});

	it('finds names the lists back up, with nothing around them to say so', () => {
		const names = (text) => detect(text).filter((f) => f.type === 'name').map((f) => f.value);
		// A sure first name; a first name that is a word with a sure surname; a name-like word with a sure surname.
		expect(names('Present: Lindiwe Ndlovu, Mark Botha and Oyelaran Dlamini.')).toEqual(['Lindiwe Ndlovu', 'Mark Botha', 'Oyelaran Dlamini']);
		expect(names('Sales Director Chukwuemeka Adebayo resigned.')).toEqual(['Chukwuemeka Adebayo']);
		expect(names('Signed J.P. van der Merwe and R. Pillay.')).toEqual(['J.P. van der Merwe', 'R. Pillay']);
		expect(names('ACTION: SIPHO KHUMALO. TAX INVOICE.')).toEqual(['SIPHO KHUMALO']);
		expect(names('Smith, John and Hannah O\'Connor')).toEqual(['Smith, John', 'Hannah O\'Connor']);
		// "Will Smith" is two everyday words; next to a name in a list, it is a person.
		expect(names('Apologies: Grace Okonkwo, Will Smith')).toEqual(['Grace Okonkwo', 'Will Smith']);
	});

	it('finds names after a sign-off, in a From line and in an email address', () => {
		const names = (text) => detect(text).filter((f) => f.type === 'name').map((f) => f.value);
		expect(names('Kind regards,\nBongiwe Nxumalo\nCompany Secretary')).toEqual(['Bongiwe Nxumalo']);
		expect(names('Regards,\nThe Finance Team')).toEqual([]);
		expect(names('From: Pieter Steyn\nTo: Finance Team')).toEqual(['Pieter Steyn']);
		expect(names('Ask priya.naidoo@acme.co.za. Priya Naidoo knows.')).toEqual(['Priya Naidoo']);
	});

	it('leaves title-case words, job titles and places alone', () => {
		const names = (text) => detect(text).filter((f) => f.type === 'name').map((f) => f.value);
		expect(names('The Quarterly Report, Annual Financial Statements and Human Resources Policy.')).toEqual([]);
		expect(names('Grant Application deadlines. May Payment Schedule. Irish Data Protection Act. S.I. No. 336.')).toEqual([]);
		expect(names('Sandton City, Gauteng. Stellenbosch University. Customer Service Terms.')).toEqual([]);
	});

	it('finds a street address with its town and code, a PO box and a labelled address', () => {
		expect(types('Lives at 12 Long Street, Gardens, Cape Town, 8001.')).toEqual([['address', '12 Long Street, Gardens, Cape Town, 8001']]);
		expect(types('Post to PO Box 1234, Rondebosch')).toEqual([['address', 'PO Box 1234, Rondebosch']]);
		expect(types('Address: Flat 2, The Mews\nLeeds\nLS1 4AP\nPhone: n/a')).toEqual([['address', 'Flat 2, The Mews\nLeeds\nLS1 4AP']]);
		expect(types('Postcode SW1A 1AA only')).toEqual([['postcode', 'SW1A 1AA']]);
	});

	it('finds details that only count after their label', () => {
		expect(types('Date of birth: 12/03/1985; passport no: 123456789; sort code 12-34-56; account number: 62001234567; UTR 1234567890')).toEqual([
			['dob', '12/03/1985'], ['passport', '123456789'], ['sort_code', '12-34-56'], ['bank_account', '62001234567'], ['tax_ref', '1234567890'],
		]);
		expect(types('Invoice 123456789')).toEqual([]);
	});

	it('takes a hinted cell whole, unless a checked finder takes all of it', () => {
		expect(types('  Sipho  ', 'name')).toEqual([['name', 'Sipho']]);
		expect(types('8001015009087', 'id')).toEqual([['sa_id', '8001015009087']]);
		expect(types('X', 'name')).toEqual([]);
	});

	it('keeps the higher-priority find where two overlap', () => {
		const kept = resolveOverlaps([
			{start: 0, end: 10, type: 'name', value: 'x'},
			{start: 5, end: 15, type: 'sa_id', value: 'y'},
			{start: 20, end: 25, type: 'phone', value: 'z'},
		]);
		expect(kept.map((f) => f.type)).toEqual(['sa_id', 'phone']);
	});

	it('reads what a column holds from its header', () => {
		expect(headerType('Surname')).toBe('name');
		expect(headerType('First_Name')).toBe('name');
		expect(headerType('Company name')).toBe(null);
		expect(headerType('Employee number')).toBe(null);
		expect(headerType('ID Number')).toBe('id');
		expect(headerType('Cell')).toBe('phone');
		expect(headerType('E-mail address')).toBe('email');
		expect(headerType('Home address')).toBe('address');
		expect(headerType('Date of Birth')).toBe('dob');
		expect(headerType('NI number')).toBe('uk_ni');
		expect(headerType('Amount')).toBe(null);
		expect(headerType('')).toBe(null);
	});
});

describe('names', () => {
	it('knows first names, surnames and the ones that are everyday words', () => {
		expect(nameKind('Thabo')).toEqual({first: true, surname: false, word: false});
		expect(nameKind('Botha')).toMatchObject({surname: true, word: false});
		expect(nameKind('Will')).toMatchObject({first: true, word: true});
		expect(nameKind('Invoice')).toEqual({first: false, surname: false, word: false});
	});

	it('scores how name-like an unlisted word looks', () => {
		for (const w of ['Oyelaran', 'Bongiwe', 'Przybylski']) expect(nameLikeness(w)).toBeGreaterThan(0.7);
		for (const w of ['Quarterly', 'Agreement', 'Remuneration']) expect(nameLikeness(w)).toBeLessThan(0.2);
	});

	it('refuses to look for names before the lists are in', async () => {
		vi.resetModules();
		const empty = await import('../engine/names.mjs');
		expect(empty.hasNameData()).toBe(false);
		expect(() => empty.nameKind('Thabo')).toThrow(/has not loaded/);
	});
});

describe('labels', () => {
	it('treats ways of writing one detail as one', () => {
		expect(keyOf('phone', '+27 82 555 1234')).toBe(keyOf('phone', '082-555-1234'));
		expect(keyOf('phone', '+44 7700 900123')).toBe(keyOf('phone', '07700900123'));
		expect(keyOf('name', 'Dlamini, Sipho')).toBe(keyOf('name', 'sipho  dlamini'));
		expect(keyOf('uk_ni', 'ab 12 34 56 c')).toBe('AB123456C');
		expect(keyOf('email', 'A@B.COM')).toBe('a@b.com');
	});

	it('groups finds into details, keeping every spelling and the order found', () => {
		const e = entitiesFrom([
			{start: 0, end: 1, type: 'phone', value: '082 555 1234'},
			{start: 0, end: 1, type: 'name', value: 'John'},
			{start: 0, end: 1, type: 'phone', value: '0825551234'},
		]);
		expect(e.map((x) => [x.type, x.values, x.count])).toEqual([['phone', ['082 555 1234', '0825551234'], 2], ['name', ['John'], 1]]);
	});

	it('numbers each kind from 1, skips rejected details, and keeps a loaded key\'s labels', () => {
		const e = entitiesFrom([
			{start: 0, end: 1, type: 'name', value: 'Ann Lee'},
			{start: 0, end: 1, type: 'name', value: 'Bob Kay'},
			{start: 0, end: 1, type: 'email', value: 'a@b.co'},
		]);
		e[0].accepted = false;
		const first = assignLabels(e);
		expect([...first.labels.values()]).toEqual(['[Name 1]', '[Email 1]', '[Name 1a]', '[Name 1b]']);

		e[0].accepted = true;
		const second = assignLabels(e, first.key);
		expect(second.labels.get(e[1].id)).toBe('[Name 1]'); // kept from the key
		expect(second.labels.get(e[0].id)).toBe('[Name 2]'); // next free number
		expect(second.key.entries).toHaveLength(7);
		expect(first.key.entries).toHaveLength(4); // the loaded key is not changed
	});

	it('replaces every place a detail appears, longest first, as whole words, in any case for names', () => {
		const e = entitiesFrom([{start: 0, end: 1, type: 'name', value: 'John Smith'}, {start: 0, end: 1, type: 'phone', value: '082 555 1234'}]);
		const {labels} = assignLabels(e);
		const m = buildMatchers(e, labels);
		expect(replaceAll('JOHN SMITH rang from 082 555 1234; Smith again; Smithson not; 0825551234 not', m))
			.toBe('[Name 1] rang from [Phone 1]; [Name 1b] again; Smithson not; 0825551234 not');
	});

	it('links a first name found alone to the one full name it is part of', () => {
		const e = entitiesFrom(detect('Dear Refilwe\nRe: Refilwe Mabaso and Sipho Dlamini, Sipho Nkosi. Hi Sipho'));
		expect(e.filter((x) => x.type === 'name').map((x) => x.values)).toEqual([['Refilwe'], ['Refilwe Mabaso'], ['Sipho Dlamini'], ['Sipho Nkosi'], ['Sipho'], ['Mabaso'], ['Dlamini'], ['Nkosi']]);
		expect(e[0].parent).toBe(e[1].id);
		expect(e[4].parent).toBeUndefined();
	});

	it('keeps a name column cell its own label, so it comes back exactly', () => {
		const e = entitiesFrom([...detect('Dear Sarah Jones'), ...detect('Sarah', 'name')]);
		expect(e.map((x) => x.values)).toEqual([['Sarah Jones'], ['Sarah'], ['Jones']]);
	});

	it('does not use a name part two people share', () => {
		const e = entitiesFrom([{start: 0, end: 1, type: 'name', value: 'Sipho Dlamini'}, {start: 0, end: 1, type: 'name', value: 'Sipho Nkosi'}]);
		const parts = nameParts(e);
		expect(parts.has('sipho')).toBe(false);
		expect(parts.get('dlamini')).toBe(e[0].id);
	});

	it('makes a typed-in detail, or nothing for a blank one', () => {
		expect(manualEntity('name', '  Thabo  ')).toMatchObject({type: 'name', values: ['Thabo'], manual: true, accepted: true});
		expect(manualEntity('name', '   ')).toBe(null);
	});

	it('reads back only its own key files', () => {
		const {key} = assignLabels(entitiesFrom([{start: 0, end: 1, type: 'email', value: 'a@b.co'}]));
		expect(parseKey(JSON.stringify(key)).entries).toEqual(key.entries);
		expect(() => parseKey('{"kind":"other","entries":[]}')).toThrow(/not a key file/);
		expect(() => parseKey('not json')).toThrow(/not a key file/);
		expect(parseKey(JSON.stringify({...key, entries: [...key.entries, {label: 1}, {label: '[X 1]', type: 'evil', key: 'k', values: []}]})).entries).toHaveLength(1);
	});

	it('gives a name part a linked label and restores it exactly', async () => {
		const text = 'Dear Dan Johnson,\nThank you, Dan. We will write to Mr Johnson next week.';
		const stripped = await stripText(text);
		expect(stripped.text).toBe('Dear [Name 1],\nThank you, [Name 1a]. We will write to Mr [Name 1b] next week.');
		const names = new Map(stripped.key.entries.filter((e) => e.type === 'name').map((e) => [e.label, e]));
		expect(names.get('[Name 1a]').of).toBe('[Name 1]');
		expect(names.get('[Name 1a]').values).toEqual(['Dan']);
		expect(names.get('[Name 1b]').values).toEqual(['Johnson']);
		expect(restoreText(stripped.text, JSON.parse(JSON.stringify(stripped.key))).text).toBe(text);
	});

	it('keeps reversed name parts linked so restoring is exact', async () => {
		const text = 'Dan Johnson called. Johnson, Dan';
		const stripped = await stripText(text);
		expect(stripped.text).toBe('[Name 1] called. [Name 1b], [Name 1a]');
		expect(restoreText(stripped.text, stripped.key).text).toBe(text);
	});

	it('links a part that appears before the full name', async () => {
		const text = 'Dan said yes. Dan Johnson called.';
		const stripped = await stripText(text);
		expect(stripped.text).toBe('[Name 1a] said yes. [Name 1] called.');
		expect(restoreText(stripped.text, stripped.key).text).toBe(text);
	});

	it('shares one linked label for a part in any case', async () => {
		const stripped = await stripText('Dan Johnson called. DAN said yes. dan agreed.');
		expect(stripped.text).toBe('[Name 1] called. [Name 1a] said yes. [Name 1a] agreed.');
		expect(stripped.key.entries.filter((e) => e.type === 'name').map((e) => e.label)).toEqual(['[Name 1]', '[Name 1a]', '[Name 1b]']);
	});

	it('keeps a plain label for a part with no full name', async () => {
		const stripped = await stripText('Dear Thabo Mokoena, Thabo replied.');
		expect(stripped.text).toBe('Dear [Name 1], [Name 1a] replied.');
		const alone = await stripText('Thabo replied.');
		expect(alone.text).toBe('[Name 1] replied.');
		expect(alone.key.entries.map((e) => e.label)).toEqual(['[Name 1]']);
	});

	it('leaves a part shared by two people alone', async () => {
		const text = 'Dan Johnson and Dan Smith met Dan.';
		const stripped = await stripText(text);
		expect(stripped.text).toBe('[Name 1] and [Name 2] met Dan.');
		expect(restoreText(stripped.text, stripped.key).text).toBe(text);
	});

	it('still restores a key written before linked parts', async () => {
		const oldKey = {kind: 'automize-pseudonym-key', version: 1, created: '2027-01-01T00:00:00.000Z', entries: [
			{label: '[Name 1]', type: 'name', key: 'dan johnson', values: ['Dan Johnson', 'Dan', 'Johnson']},
		]};
		const back = restoreText('Dear [Name 1], thank you [Name 1].', JSON.parse(JSON.stringify(oldKey)));
		expect(back.text).toBe('Dear Dan Johnson, thank you Dan Johnson.');
		expect(back.unknown).toEqual([]);
		const text = 'Dear Dan Johnson, thank you Dan.';
		const stripped = await stripText(text, JSON.parse(JSON.stringify(oldKey)));
		expect(stripped.text).toBe('Dear [Name 1], thank you [Name 1a].');
		expect(restoreText(stripped.text, stripped.key).text).toBe(text);
	});

	it('restores the labels the key knows and lists the ones it does not', () => {
		const {key} = assignLabels(entitiesFrom([{start: 0, end: 1, type: 'name', value: 'Ann Lee'}]));
		const r = restoreMatches('[Name 1] and [Name 7] and [not a label]', key);
		expect(restoreText('[Name 1] and [Name 7] and [not a label]', key).text).toBe('Ann Lee and [Name 7] and [not a label]');
		expect(r.unknown).toEqual(['[Name 7]']);
	});
	it('reads a country code only on a number of that country\'s length', () => {
		expect(keyOf('phone', '44 1234 567')).toBe('441234567');
		expect(keyOf('phone', '271234567890')).toBe('271234567890');
		expect(keyOf('phone', '981234567890')).toBe('981234567890');
		expect(keyOf('phone', '98123456789')).toBe('98123456789');
		expect(keyOf('address', ' 5 Long St.,  Cape Town ')).toBe('5 long st cape town');
		expect(keyOf('dob', '1  May 1980')).toBe('1 May 1980');
	});

	it('counts on from the highest label in the key, past 9', () => {
		const people = Array.from({length: 12}, (_, i) => ({start: 0, end: 1, type: 'name', value: 'Person' + String.fromCharCode(65 + i) + ' Surname' + String.fromCharCode(65 + i)}));
		const {key} = assignLabels(entitiesFrom(people));
		const more = entitiesFrom([{start: 0, end: 1, type: 'name', value: 'Ann Lee'}]);
		expect(assignLabels(more, key).labels.get(more[0].id)).toBe('[Name 13]');
		expect(assignLabels(more, key).labels.get('name:ann')).toBe('[Name 13a]');
		expect(assignLabels(more, key).key.created).toBe(key.created);
		const text = 'Dear [Name 12]';
		expect(restoreText(text, key).text).toBe('Dear PersonL SurnameL');
	});

	it('leaves the parts of a rejected name, and parts too short to be one, alone', () => {
		const e = entitiesFrom([{start: 0, end: 1, type: 'name', value: 'Sipho Dlamini'}, {start: 0, end: 1, type: 'name', value: 'Jo van Wyk'}, {start: 0, end: 1, type: 'name', value: 'J.P. Botha Nel'}]);
		e[0].accepted = false;
		expect([...nameParts(e).keys()]).toEqual(['botha', 'nel']);
		const {labels} = assignLabels(e);
		expect(replaceAll('Sipho Dlamini and Dlamini; the van', buildMatchers(e, labels))).toBe('Sipho Dlamini and Dlamini; the van');
	});

	it('gives a place two details claim to the first and longer one', () => {
		const e = [manualEntity('address', '5 Long Street'), manualEntity('sa_id', '5'), manualEntity('name', 'Long Street')];
		const {labels} = assignLabels(e);
		const found = matchesIn('at 5 Long Street, Long  Street', buildMatchers(e, labels));
		expect(found.map((m) => [m.start, m.end, m.label])).toEqual([[3, 16, labels.get(e[0].id)], [18, 30, labels.get(e[2].id)]]);
	});

	it('finds every detail of a very long list', () => {
		const code = (i) => 'user' + i + '@x.co';
		const e = Array.from({length: 1501}, (_, i) => manualEntity('email', code(i)));
		const {labels} = assignLabels(e);
		const matchers = buildMatchers(e, labels);
		expect(matchers).toHaveLength(2);
		expect(replaceAll([0, 750, 1500].map(code).join(' '), matchers)).toBe('[Email 1] [Email 751] [Email 1501]');
	});

	it('counts how often each detail appears over all the files', () => {
		const e = [manualEntity('name', 'Ann Lee'), manualEntity('email', 'a@b.co')];
		const matchers = buildMatchers(e, assignLabels(e).labels);
		expect([...countLabels(['Ann Lee, a@b.co, Lee', 'nobody', 'ANN LEE'], matchers)]).toEqual([['[Name 1]', 3], ['[Email 1]', 1]]);
	});

	it('takes only whole entries, and only text, from a key file', () => {
		const good = {label: '[Name 1]', type: 'name', key: 'ann lee', values: ['Ann Lee', 5, null]};
		const file = (entries, created) => JSON.stringify({kind: 'automize-pseudonym-key', version: 1, created, entries});
		const read = parseKey(file([null, 'x', {...good, label: 1}, {...good, type: 2}, {...good, type: 'evil'}, {...good, key: 3}, {...good, values: 'Ann'}, good], '2026-01-02T00:00:00.000Z'));
		expect(read.entries).toEqual([{...good, values: ['Ann Lee']}]);
		expect(read.created).toBe('2026-01-02T00:00:00.000Z');
		expect(parseKey(file([], 5)).created).toMatch(/^\d{4}-\d\d-\d\dT/);
	});
});

describe('text in, text out', () => {
	const letter = 'Dear Thabo Mokoena,\nYour ID number 8001015009087 is on file. Write to thabo.mokoena@example.com.\nKind regards';

	it('replaces the details with labels and puts them back from the key', async () => {
		const stripped = await stripText(letter);
		expect(stripped.text).not.toContain('Mokoena');
		expect(stripped.text).not.toContain('8001015009087');
		expect(stripped.text).not.toContain('example.com');
		expect(stripped.text).toMatch(/^Dear \[Name 1\],/);
		expect(stripped.text).toContain('Kind regards');

		const back = restoreText(stripped.text, stripped.key);
		expect(back.text).toBe(letter);
		expect(back.restored).toBeGreaterThanOrEqual(3);
		expect(back.unknown).toEqual([]);
	});

	it('keeps the same label for the same detail when carrying on from a key', async () => {
		const first = await stripText('Dear Thabo Mokoena,');
		const second = await stripText('Dear Sipho Dlamini,\nDear Thabo Mokoena,', first.key);
		expect(second.text).toBe('Dear [Name 2],\nDear [Name 1],');
	});

	it('leaves a label alone, and reports it, when the key does not hold it', () => {
		const key = {kind: 'automize-pseudonym-key', version: 1, created: '2027-01-01', entries: []};
		expect(restoreText('Dear [Name 9],', key)).toEqual({text: 'Dear [Name 9],', restored: 0, unknown: ['[Name 9]']});
	});
});

describe('the newer kinds', () => {
	const US_LETTER = 'Dear Jennifer Martinez,\nYour SSN 536-22-8726 is on file. Call (415) 555-0132.\n'
		+ "Address: 742 Evergreen Terrace, Springfield, IL 62704\nMeet at -33.9249, 18.4241. token=AbCdEf123456\nSincerely,\nMichael O'Brien";

	it('go out and come back exactly', async () => {
		const stripped = await stripText(US_LETTER);
		for (const detail of ['Martinez', '536-22-8726', '555-0132', 'Evergreen', '62704', '33.9249', 'AbCdEf123456', "O'Brien"]) expect(stripped.text).not.toContain(detail);
		for (const label of ['[US SSN 1]', '[Location 1]', '[Secret 1]']) expect(stripped.text).toContain(label);

		// The key is read back from its JSON, as a user's key file would be.
		const back = restoreText(stripped.text, JSON.parse(JSON.stringify(stripped.key)));
		expect(back.text).toBe(US_LETTER);
		expect(back.unknown).toEqual([]);
	});

	it('a secret is only the same secret when every letter matches', async () => {
		expect((await stripText('token=AbCdEf123456 then token=abcdef123456 then token=AbCdEf123456')).text).toBe('token=[Secret 1] then token=[Secret 2] then token=[Secret 1]');
		// A MAC address is the same address in either case.
		expect((await stripText('00:1B:44:11:3A:B7 and 00:1b:44:11:3a:b7')).text).toBe('[MAC address 1] and [MAC address 1]');
	});

	it.each([
		['us_ssn', '536-22-8726', '666-22-8726'],
		['us_ein', '12-3456789', '19-3456789'],
		['gps', '-33.9249, 18.4241', '91.9249, 18.4241'],
		['gps', '51.5° N, 0.12° W', '1.250, 2.500'],
		['secretish', 'hunter2!', 'required'],
		['ipv6', 'fe80::1', 'a::b'],
		['de_steuer_id', '86095742719', '86095742718'],
		['fr_nir', '2 85 04 75 116 005 86', '2 85 04 75 116 005 87'],
		['es_dni', '12345678Z', '12345678A'],
		['es_nie', 'X1234567L', 'X1234567A'],
		['it_cf', 'RSSMRA85T10A562S', 'RSSMRA85T10A562X'],
		['pl_pesel', '44051401359', '44051401358'],
		['se_dk', '811228-9874', '811328-9874'],
		['ie_pps', '1234567T', '1234567A'],
		['be_nn', '85.07.30-033.28', '85.07.30-033.29'],
		['nl_bsn', '111222333', '111222334'],
	])('the %s check accepts the real thing and rejects one off', (name, good, bad) => {
		expect(CHECKS[name]?.(good)).toBe(true);
		expect(CHECKS[name]?.(bad)).toBe(false);
	});
});

describe('text made to be slow', () => {
	it('takes the marks off the end of a long line at once', async () => {
		const { withoutEndMarks } = await import('../engine/find-addresses.mjs');
		const line = '!'.repeat(200_000) + 'x' + '!'.repeat(200_000);
		const start = performance.now();
		// With the pattern /[,.!]+$/ this took many seconds; the loop in its place takes none.
		expect(withoutEndMarks(line)).toBe('!'.repeat(200_000) + 'x');
		expect(performance.now() - start).toBeLessThan(500);
		expect(withoutEndMarks('kind regards,!.')).toBe('kind regards');
		expect(withoutEndMarks('')).toBe('');
	});
});

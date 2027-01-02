# piistrip

Take the personal details out of a piece of text before you send it to an AI, and put them back in the answer.

```
npm install piistrip
```

```js
import { stripText, restoreText } from 'piistrip';

const stripped = await stripText('Dear Jennifer Martinez, your SSN 536-22-8726 is on file. Call (415) 555-0132.');
// stripped.text: "Dear [Name 1], your [US SSN 1] is on file. Call [Phone 1]."
// stripped.key:  keep this; it is the only way back

// ...send stripped.text to the model, get `answer` back...

const back = restoreText(answer, stripped.key);
// back.text: the answer with the real details in place of the labels
```

- **No AI model inside.** Patterns, check digits and word lists only, so it can run before any AI, gives the same answer every time, and takes milliseconds.
- **Nothing is sent anywhere.** There is no network code in this package, and it uses no other package.
- **Works in the browser and in Node 20.10 or later.** The name lists (about 150 KB compressed) load on first use.
- **The same rules as the Python package** (`pip install piistrip`): both are tested against one shared set of cases.

It finds names, addresses, emails, phone numbers, card and bank numbers, ID and tax numbers of the US and about 50 other countries (every EU country among them), passport lines, crypto wallet addresses, GPS coordinates, IP and MAC addresses, and passwords, API keys and tokens.

It does not find everything; no tool does. Read the stripped text before you send it. For a review step between finding and replacing, use `find()` and `strip()`.

`stripText(text, key, options)` and `find(text, options)` take `{dates: true}` for every date, `{urls: true}` for every web address, `{companies: true}` for company names that end in a legal form ("Acme Holdings (Pty) Ltd", "Beta Inc."), `{always: [...]}` for your own words (a client, a project) and `{never: [...]}` for words to leave alone.

To strip several texts with one key, or the cells of a table, the package also hands out the parts `find()` and `strip()` are made of: `detect(text, hint)`, `headerType(header)`, `entitiesFrom()`, `assignLabels()`, `buildMatchers()`, `matchesIn()`, `replaceAll()`, `countLabels()`, `restoreMatches()`, and `useNameData()` for name lists you load yourself. The top of `index.mjs` says what each does.

What it finds, how accurate it is and its limits: [the readme on GitHub](https://github.com/automize-co-za/piistrip#readme). Try it at [piistrip.com](https://piistrip.com).

MIT licence. Sponsored by [automize.co.za](https://automize.co.za/?utm_source=piistrip-readme&utm_medium=referral&utm_campaign=npm).

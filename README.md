<h1 align="center">piistrip</h1>

<p align="center"><strong>Strip personal details from text before it goes to an AI. Put them back in the answer.</strong><br>
No AI inside. Nothing is sent anywhere. No dependencies.</p>

<p align="center">
<a href="https://github.com/automize-co-za/piistrip/actions/workflows/test.yml"><img alt="Tests" src="https://github.com/automize-co-za/piistrip/actions/workflows/test.yml/badge.svg"></a>
<a href="https://pypi.org/project/piistrip/"><img alt="PyPI" src="https://img.shields.io/pypi/v/piistrip"></a>
<a href="https://www.npmjs.com/package/piistrip"><img alt="npm" src="https://img.shields.io/npm/v/piistrip"></a>
<img alt="Python 3.9 or newer" src="https://img.shields.io/badge/python-3.9%2B-blue">
<img alt="Node 20 or newer" src="https://img.shields.io/badge/node-20%2B-blue">
<img alt="No dependencies" src="https://img.shields.io/badge/dependencies-none-brightgreen">
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
<a href="https://scorecard.dev/viewer/?uri=github.com/automize-co-za/piistrip"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/automize-co-za/piistrip/badge"></a>
</p>

<p align="center"><a href="https://piistrip.com"><strong>Try it at piistrip.com</strong></a> · <a href="#quick-start">Quick start</a> · <a href="#what-it-finds">What it finds</a> · <a href="#piistrip-presidio-or-privacy-filter">Compare</a> · <a href="#how-accurate-it-is">Accuracy</a> · <a href="#limits">Limits</a></p>

<p align="center">Sponsored by <a href="https://automize.co.za/?utm_source=piistrip-readme&amp;utm_medium=referral&amp;utm_campaign=sponsor">automize.co.za</a></p>

<p align="center">⭐ If piistrip is useful to you, a star helps other people find it.</p>

![A made-up example is clicked, the personal details are found and replaced by labels, an answer with labels gets the details back, and the page shows its accuracy and the laws it is built for](https://raw.githubusercontent.com/automize-co-za/piistrip/main/docs/demo.gif)

```
Dear Jennifer Martinez,                   Dear [Name 1],
Your SSN 536-22-8726 is on file.          Your SSN [US SSN 1] is on file.
Call (312) 555-0180.                →     Call [Phone 1].
```

Each detail becomes a label. The same detail gets the same label every time, so the text still makes sense to the model. You keep a key; with it, the labels in whatever comes back turn into the details again.

## Why piistrip

- **No AI inside.** Patterns, check digits and word lists only. It can sit in front of any AI without sending your text to another one first, it gives the same answer every time, and it runs in milliseconds with nothing to download.
- **Nothing is sent.** It runs on your own machine. There is no network code in it, and the website is sealed so your browser refuses any request it tries to make.
- **No dependencies.** The Python package uses only the standard library; the JavaScript package uses nothing at all.
- **You get the details back.** Labels in the answer become the real details again, from a key that never leaves your hands.
- **The same rules everywhere.** Python, JavaScript and the website read one rules file and must pass the same 500 or so shared cases.
- **Honest numbers.** Accuracy is measured on public test sets and the weak spots are shown, not hidden.
- **MIT license.** No warranty: see [Limits](#limits).

## Quick start

```
pip install piistrip     # Python 3.9 or newer
npm install piistrip     # the browser, and Node 20 or newer
```

Or use it with nothing to install at [piistrip.com](https://piistrip.com). Click a made-up example (USA, a developer log, Europe, Ireland, South Africa, Switzerland, UK) to see it work without typing your own data.

### Python

```python
from piistrip import strip_text, restore_text

stripped = strip_text("Dear Jennifer Martinez, your Social Security number is 536-22-8726.")
stripped.text   # 'Dear [Name 1], your Social Security number is [US SSN 1].'
stripped.key    # keep this to yourself

# ...send stripped.text to the model...

restore_text("Thank you, [Name 1].", stripped.key).text   # 'Thank you, Jennifer Martinez.'
```

The key is plain data, so you can save it with `json.dump` and load it again with `piistrip.parse_key`. Pass an earlier key as the second argument of `strip_text` and the same person keeps the same label as last time.

To let a person check the finds first, use `find` and `strip`:

```python
from piistrip import find, strip, manual_entity

entities = find(text)                    # every detail found, each one accepted
entities[2].accepted = False             # leave this one as it is
entities.append(manual_entity("name", "Blue Heron"))   # one that was missed
stripped = strip(text, entities)
```

### JavaScript

```js
import { stripText, restoreText } from 'piistrip';

const stripped = await stripText('Dear Jennifer Martinez, call (312) 555-0180.');
// stripped.text: "Dear [Name 1], call [Phone 1]."
const back = restoreText(answer, stripped.key);

// The same switches and word lists as the Python package:
await stripText(text, null, {dates: true, urls: true, companies: true, always: ['Project Kestrel'], never: ['Victoria Falls']});
```

The same rules as the Python package, for the browser and Node 20 or later.

### Switches and your own word lists

```python
strip_text(
    text,
    dates=True,                          # every date, not only a date of birth
    urls=True,                           # every web address
    companies=True,                      # company names that end in a legal form
    always=["Project Kestrel", "Acme"],  # your own words: a client, a project, a product
    never=["Victoria Falls"],            # words to leave alone even when they look like a detail
)
```

`find` takes the same four. Your own words are found in any case and come back as they were written.

### Command line

```
piistrip strip   letter.txt --key key.json -o stripped.txt
piistrip restore answer.txt --key key.json -o restored.txt
```

Leave out the file to read from standard input, and `-o` to write to standard output. The key file is written so that only you can read it. On Windows a file is as private as its folder, so keep the key in a folder only you can read; the command says so when it writes one.

`strip` also takes `--dates`, `--urls`, `--companies`, `--always words.txt` and `--never words.txt` (one word or phrase on each line).

### In the browser

[piistrip.com](https://piistrip.com) is one page: paste text, check what was found, copy the stripped text; later, paste the answer and get the details back.

The page is **sealed**. It is one file with nothing left to load, and it carries `Content-Security-Policy: default-src 'none'; connect-src 'none'`, so your browser refuses any request the page tries to make and any file it tries to load, from its own site too. [How the seal works](docs/how-the-seal-works.md) explains it, with its limits. You do not have to take anyone's word for it. Open the developer tools, go to the Network tab, and strip some text: nothing goes out. Or load the page, switch off your internet, and use it.

It also shows the measured accuracy, the laws it is built for, and made-up examples for the USA, a developer log, Europe, Ireland, South Africa, Switzerland and the UK.

### In ChatGPT, Claude, Gemini and Copilot

A [browser extension](web/extension/README.md) asks before personal details you paste reach the chat, and can paste labels instead. It is not in the Chrome Web Store yet: build it from `web/extension/`.

### With Claude

The repo is also a Claude Code plugin. In Claude Code, one line installs the skill:

```
/plugin install piistrip --marketplace automize-co-za/piistrip
```

Then install the package (`pip install piistrip`), which the skill runs. In the Claude desktop or web app, zip the `plugin/skills/piistrip/` folder and upload it under Customize, Skills.

The skill tells Claude to strip a file before reading it, work on the stripped copy, and put the details back at the end without looking.

It covers files on your machine. Anything you type or paste into the chat itself is seen as typed.

## What it finds

| | Found by shape and check digit | Found from the words around them |
|---|---|---|
| **Everywhere** | Email addresses, phone numbers, bank card numbers, IBANs, the machine-readable lines of a passport or ID card, phone handset numbers (IMEI), Bitcoin (old style and `bc1`) and Ethereum wallet addresses | Names, dates of birth, passport, tax and bank account numbers |
| **United States** | Social Security numbers, taxpayer numbers (ITIN), employer numbers (EIN), bank routing numbers, prescriber (DEA) numbers, Medicare numbers, ZIP codes after a state, military mail addresses (APO, FPO), driver's license numbers of Florida, Illinois, Maryland, Michigan, Minnesota, New Jersey and Wisconsin | Street addresses; driver's license and routing numbers; a masked Social Security number or its last four digits; Medicaid, policy, group, provider (NPI) and DEA numbers; medical record and member numbers; a card's last four digits and security code; usernames |
| **Asia and the Pacific** | Aadhaar numbers, Indian PAN, Chinese resident ID, Hong Kong ID, Singapore NRIC and FIN, South Korean resident number, Thai ID in its dashed shape, Japanese My Number written in three groups | Australian tax file, Medicare and business (ABN) numbers, Japanese My Number, New Zealand IRD number, Taiwanese ID, Thai ID |
| **Canada, Latin America** | Canadian postal codes, Brazilian CPF and CNPJ, Chilean RUT, Mexican CURP and CLABE, Argentine CUIT and CUIL | Canadian social insurance numbers |
| **Europe** | German tax ID, French social security number, Spanish DNI and NIE, Italian codice fiscale, Polish PESEL, Portuguese NIF, Swedish and Danish personal numbers, Belgian national number, Austrian insurance number, Czech and Slovak birth number, Estonian and Lithuanian personal code, Finnish identity code, Greek AMKA, Latvian personal code, Luxembourg identification number, Norwegian birth number, Romanian CNP, Slovenian EMŠO, Cypriot tax number, Turkish ID number, VAT numbers of every EU country | Dutch BSN, Bulgarian EGN, Croatian OIB, Hungarian tax, personal and health insurance (TAJ) numbers, Icelandic kennitala, Slovenian tax number, Cypriot and Maltese identity card numbers, driving licenses, street addresses in German, French, Spanish, Italian and Dutch shapes |
| **Ireland** | PPS numbers, Eircodes, number plates | Addresses that end in a county or a Dublin district, driver numbers |
| **Middle East** | Emirates ID | Israeli ID number, Saudi national ID and Iqama |
| **South Africa** | ID numbers, number plates, company registration numbers, an employer's SDL and UIF numbers | Street addresses, post office boxes and private bags; VAT, PAYE and income tax numbers |
| **Switzerland** | AHV / AVS numbers, company numbers (UID), health insurance card numbers, number plates | Passport and identity card numbers, addresses written street first ("Rue du Rhône 14, 1204 Genève"), post office boxes (Postfach, Case postale) |
| **United Kingdom** | National Insurance and NHS numbers, postcodes, driving license numbers, number plates | Street addresses, sort codes |
| **Places** | GPS coordinates | ZIP and postal codes, latitude and longitude after their label |
| **Computers** | IP addresses (v4 and v6), MAC addresses | Passwords, API keys and tokens after their label |
| **Secrets** | API keys and tokens of well-known services, private keys, passwords inside web addresses | |
| **Vehicles** | VINs | Number plates after their label |
| **Only when you ask** | Every date (`dates`), every web address (`urls`), company names that end in a legal form such as (Pty) Ltd, Inc., LLC or GmbH (`companies`) | Your own words (`always`) |

A number with a check digit is taken only when that digit is right. When a number passes the check of more than one country it is still taken: its label says what kind of number it is ("National ID"), not which country it is from. Short numbers that an order or phone number could pass by chance (for example those of Bulgaria, Croatia, Israel, Japan and Taiwan) are taken only after their label.

Names are found from words such as "Dear", "Mr", "Herr", "Madame", "Señor", "My name is" and "Kind regards", from who speaks in a chat or script ("Lisa: ..."), from lists of about 47,000 first names and surnames from 100 or so countries, and from the names in email addresses. A first name on its own is found when the lists are sure of it: not also an everyday word ("Will", "Grace") or a place ("Georgia").

Every rule lives in one file, `src/piistrip/rules.json`, which both versions read.

## piistrip, Presidio or Privacy Filter?

Three open-source tools take personal details out of text, and they work in different ways. Pick by what you need.

| | piistrip | [Presidio](https://github.com/data-privacy-stack/presidio) (started at Microsoft, now run by its community) | [Privacy Filter](https://openai.com/index/introducing-openai-privacy-filter/) (OpenAI) |
|---|---|---|---|
| **How it finds details** | Fixed rules: patterns, check digits, word lists | Rules and check digits, plus a language model for names and places | A neural model that reads the whole text |
| **AI model inside** | No | Yes, for names and places | Yes: it is the model |
| **What you install** | One small package, nothing else | Python packages and a language model | The model's weights and something to run them |
| **Runs in a web page** | Yes: the npm package and the sealed website | No: it is a Python library and service | Not by itself: it needs a model runtime |
| **Puts the details back** | Built in, from a key you keep | With its encrypt and decrypt steps, or code you write | Not its job: it finds and masks |
| **A name with no clue around it** | Often missed | Better: the model reads the sentence | Best of the three: it reads context |
| **Numbers with check digits** (Social Security, IBAN, national IDs) | Strong, for about 50 countries, with every EU country among them | Strong, for many countries | Eight broad kinds, no country IDs by name |
| **Languages** | English first; German, French, Spanish, Italian, Dutch in part | Many, with a language model for each | Uneven across languages, by its own account |
| **Beyond plain text** | No | Images and tables too | No |
| **You can see why something was taken** | Yes: one rule in one file | Yes: each recognizer reports itself | No: a model's judgment |
| **License** | MIT | MIT | Apache 2.0 |

**Do not use piistrip when:**

- **You must catch every name in free-flowing text.** piistrip finds about 60% of names on the public test set. A tool with a language model reads context and will find more. OpenAI reports 96% for Privacy Filter on its own benchmark, which is a different test set, so the two numbers are not a like-for-like comparison.
- **Your text is mostly in a language other than English.** Use Presidio with a model for that language.
- **You work with scans, photos or spreadsheets.** Use Presidio.
- **You need the text to be anonymous for good**, with no way back. piistrip is built to put the details back.

**Use piistrip when** the step must run before any AI sees the text, in a browser or with nothing to download, give the same answer every time, and hand the details back afterwards. The tools also combine well: piistrip first for the numbers, a model after it for the names.

What is said here about the other two comes from their own pages as of January 2027. If something is out of date, [open an issue](https://github.com/automize-co-za/piistrip/issues).

## The laws it is built for

piistrip is built to help with, in the United States, California's CCPA and CPRA and the health law HIPAA; and elsewhere Switzerland's FADP, the GDPR and UK GDPR (Ireland included), and South Africa's POPIA. It does so by taking the details those laws name out of text before it leaves your hands. It also covers part of what Australia, Canada, India and the UAE use. The website lists, law by law, what is taken out and what is not yet.

Using piistrip does not by itself make you compliant, and this is not legal advice. Stripped text is pseudonymized, not anonymous.

## How accurate it is

Measured on two public test sets. The first is the one the Presidio project publishes (1,500 made-up English sentences with every personal detail marked):

| | 0.1.0 | 0.2.0 | 0.2.1 | 0.3.0 |
|---|---:|---:|---:|---:|
| Of what piistrip took out, how much was personal | 98% | 99% | 99% | 99% |
| US Social Security numbers found | 12% | 100% | 100% | 100% |
| Card numbers found | 79% | 100% | 100% | 100% |
| Email and IP addresses found | 99% | 100% | 100% | 100% |
| IBANs found | 95% | 95% | 95% | 95% |
| Phone numbers found | 45% | 84% | 84% | 85% |
| Postcodes found | 0% | 49% | 51% | 51% |
| Names found | 37% | 39% | 59% | 60% |
| Street addresses found | 9% | 30% | 34% | 38% |

The second is harder and closer to real work: 1,500 made-up contracts, statements, emails and forms in seven languages (Gretel's `synthetic_pii_finance_multilingual`). There piistrip 0.3.0 finds 62% of the kinds it looks for: 77% in English, 39% to 63% in the other six languages. Emails 96%, IP addresses (v4) 97%, GPS 92%, phone numbers 92%, street addresses 61%, names 55%. Of what it took out, 81% was marked as personal; most of the rest were postcodes, tax numbers and company addresses that the set does not mark.

Names and addresses are the weak spot, and languages other than English are weaker than English. The full tables, what the numbers mean, and how to run it yourself are in [`bench/RESULTS.md`](bench/RESULTS.md).

## Limits

- **It does not find everything.** No tool does. A name it does not know, or an address written an unusual way, can be missed. Always read the stripped text before you send it. You are responsible for what you send.
- **Stripped text is not anonymous.** It is pseudonymized: whoever holds the key can put the details back, so under laws such as the GDPR it is still personal data in your hands. A rare job title or an exact salary can also point to a person.
- **Text only.** It does not open Word, Excel or PDF files. Our sponsor has a [free page for those](https://automize.co.za/strip-personal-data?utm_source=piistrip-readme&utm_medium=referral&utm_campaign=files) that also works in your browser.
- **A name with no clue around it can be missed.** "Michael said yes" is found because the lists are sure "Michael" is a first name. "Jordan said yes" stays, because Jordan is also a place. A surname on its own, or a first name that is also an everyday word, stays too. There is no AI model guessing; that is on purpose.
- **English first.** German, French, Spanish, Italian and Dutch titles, greetings, sign-offs, street shapes and ID numbers are covered; other languages are not yet.

## What is in this repository

| Folder | What |
|---|---|
| `src/piistrip/` | The Python package |
| `tests/` | Its tests |
| `web/` | The website, and the same rules written for the browser (`web/engine/`) |
| `web/extension/` | The Chrome extension: asks before you paste personal details into an AI chat |
| `web/pages/` | The website's guides; the tests run every example in them |
| `src/piistrip/rules.json` | Every rule, written once: both versions read it |
| `cases/` | Shared test cases and check values: both versions must give these answers, so they cannot drift apart |
| `bench/` | The accuracy measure and its results |
| `plugin/` | The Claude Code plugin: the skill (`plugin/skills/piistrip/`) and nothing else |
| `.claude-plugin/` | Lists that plugin, so Claude Code can install it from this repo |

The website cannot run Python, and a server would mean your text is sent somewhere, so the code that runs the rules exists in both languages. The rules themselves are one file, and `cases/` is what keeps the two versions the same.

## Work on it

```
python -m venv .venv && .venv/bin/pip install -e ".[test,check]"
.venv/bin/pytest --cov                # Python tests, shared cases included
.venv/bin/ruff check src tests bench  # style and mistakes
.venv/bin/mypy                        # types

cd web && npm install
npm test                              # browser tests, shared cases included
npm run lint && npm run types         # style, mistakes and types
npm run build && npm run preview      # the sealed website, at http://localhost:4173
```

`npm run dev` is not sealed, so the page refuses to run there. Use `build` and `preview`.

**Every rule is written once**, in `src/piistrip/rules.json`: the patterns, the word lists, the labels and the order of who wins. Both versions read it. To change what is found, edit that file, run `node scripts/update-cases.mjs` in `web/`, and read what changed in `cases/cases.json`.

Two things are written in both languages, and a shared file holds each pair to the same answers:

| Written twice | Held together by |
|---|---|
| The code that runs the rules (`src/piistrip/` and `web/engine/`, file for file) | `cases/cases.json`: text in, finds and stripped text out |
| The number checks (`checks.py` and `checks.mjs`) | `cases/checks.json`: values each check takes and refuses |

A new check goes into both check files, with a case that uses it; then run `node scripts/update-checks.mjs` in `web/`. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## Questions, ideas and problems

- **A question or an idea:** start a [discussion](https://github.com/automize-co-za/piistrip/discussions).
- **Something missed or wrongly taken:** [open an issue](https://github.com/automize-co-za/piistrip/issues/new/choose). Please do not paste real personal details; a made-up line with the same shape is enough.
- **Want to help:** the issues marked [good first issue](https://github.com/automize-co-za/piistrip/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) are small and well described.
- **A security problem:** see [SECURITY.md](SECURITY.md).
- **How we treat each other:** see the [code of conduct](CODE_OF_CONDUCT.md).

## Contributors

Thank you to everyone who has made piistrip better:

- [@SaltGardenia](https://github.com/SaltGardenia): the version-word fix for phone numbers, the Portuguese tax number, Irish townland addresses and number plates, driver's licenses named in a sentence, and finding the Windows key-file problem.

Your name goes here with your first merged pull request. [CONTRIBUTING.md](CONTRIBUTING.md) says how to start.

If piistrip saved you time, a ⭐ is the easiest way to say so.

## License

MIT. See `LICENSE` and `NOTICE.md`.

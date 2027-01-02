# What changed

The newest release is first. Dates are year-month-day.

## 0.3.6 (2027-01-02)

- Both packages now hand out the parts that `find()` and `strip()` are made of, so a tool can strip several texts or the cells of a table with one key: `detect` with a hint, `headerType`, `entitiesFrom`, `assignLabels`, `buildMatchers`, `matchesIn`, `replaceAll`, `countLabels`, `restoreMatches`, and `useNameData` for name lists you load yourself. The Python names are the same in snake case. Nothing changes in what is found.

## 0.3.5 (2027-01-02)

- Fixed, with company names switched on: a company could be left in the text.
  - "Jennifer Martinez of Stel-Tech (Pty) Ltd" and "The Director of Stel-Tech (Pty) Ltd" were taken as one long company name, so "Stel-Tech" written again later stayed. A person found as a name, or a role such as "Director", "Manager" or "Invoice", is no longer part of the company in front of "of" or "for". After "and" only a person is cut off ("between Jennifer Martinez and Stel-Tech (Pty) Ltd"), and not before "Sons" or "Co". "Bank of Springfield Ltd" is still one name.
  - The person in such a phrase now gets a label of their own.
- Fixed, both versions, with or without the switch: where two finds overlap, the longer one is now replaced. Before, a person's surname inside a longer find was replaced first and the rest stayed ("Martinez Holdings Ltd paid Jennifer Martinez" became "[Name 1] Holdings Ltd paid [Name 1]").
- The made-up-text tests have a fourth rule: whatever is found is gone from the stripped text.
- From the first code scan (CodeQL):
  - A step that takes the commas, full stops and exclamation marks off the end of an address line used a pattern that is slow on a very long run of them. It is a plain loop now. No normal text reached the slow case; the fix closes the door.
  - The name parts taken from an email address are escaped before they go into a pattern. They could only ever be letters, so nothing changes in what is found.
  - The check that the built website is sealed now reads tags in any letter case, and an end tag written with a space in it (`</script >`). Before, it would have passed a page with a `<SCRIPT>` tag in capitals. The browser's own rule would still have blocked such a script.
- The weekly security grade is no longer posted into the code-scanning list, which is kept for findings about the code.

## 0.3.4 (2027-01-02)

- Fixed, browser version only: with company names switched on, a company whose name holds a hyphen ("Stel-Tech (Pty) Ltd") stopped the page with an error. Found by the new tests below.
- Fixed: text that already holds a label ("[Name 1]", from text stripped earlier without its key) no longer shares that label with a new detail. Before, putting the details back also filled in the label that was there from the start. A new detail now gets the next free number.
- New tests that make up text by the thousand and check rules that must hold for all of it: every find is a piece of the text, a label already in the text is never given out again, and the text comes back as it was after strip and restore. They use Hypothesis (Python) and fast-check (JavaScript), for the tests only; piistrip itself still has no dependencies.
- The two publishing jobs install a fixed version of their build tool, not the newest.
- For the repository only, no change to what piistrip does: a weekly security grade (OpenSSF Scorecard) with a badge in the readme, code scanning, a "Cite this repository" file, and a code owners file.

## 0.3.3 (2027-01-02)

- Both packages now carry their types: the Python package is marked as typed (`py.typed`), and the npm package has TypeScript type files, written from the code's own comments.
- A code of conduct.
- New: the last six EU countries, so every EU country now has an ID or tax number that is found.
  - **Cyprus:** the tax number (eight digits and a check letter) by its check letter; an identity card number after its label.
  - **Hungary:** a person's tax number after its label, when its check digit is right; the personal number and the health insurance (TAJ) number after their label.
  - **Latvia:** the personal code, old style and new (starting 32), by its check digit.
  - **Luxembourg:** the 13-digit identification number, by its two check digits.
  - **Malta:** an identity card number after its label.
  - **Slovenia:** the EMŠO by its check digit, and the tax number after its label. The same 13-digit number is used in Bosnia and Herzegovina, Montenegro, North Macedonia and Serbia, and is found there too.
  - VAT numbers of every EU country are found by their country letters; before, 14 countries were.
- The check digits of Japan, Thailand, Israel and Saudi Arabia were compared with outside sources, and their example numbers are now part of the tests. One change came of it: a Thai ID never starts with 0 or 9, so such a number is no longer taken.
- The website's words about each law were read against the law's own text. Two were loose and are now exact: California counts a card or account number as sensitive only together with its access code, and the Swiss act asks for proportionate handling and for data to be destroyed once it is no longer needed. Each card now names the section it rests on.
- **United States:** a driver's license number of Florida, Illinois, Maryland, Michigan, Minnesota, New Jersey or Wisconsin is found without a label: a letter and 11 to 14 digits, written solid or in the groups those states print. Other states' numbers are too short to tell from an order number and still need their label.
- A card number is no longer "found" in the middle of a longer code (right after a letter). It was reported but never replaced there, which made the list of finds say more than the stripped text did.
- Old-style Bitcoin addresses (starting 1 or 3) are found, by the checksum in their last four bytes. Before, only the newer `bc1` kind was.
- Portugal: a number written right after "NIF" or "NIPC" is now taken as a tax number even when its check digit is wrong, for example a mistyped one. Before, such a number was left in the text, or taken as a phone number when it began with 0. After a looser word such as "contribuinte" the check digit must still be right.
- Ireland: an address with no house number and no Eircode is found after a clue such as "lives in" or "moved to" ("lives in Ballymore, Co. Kildare"). Thanks to @SaltGardenia (#11).
- Ireland: a short code such as `21-D-5` is no longer taken as a number plate; a plate needs three digits after the county. Thanks to @SaltGardenia (#9).
- A driver's license number is found after the words a sentence uses ("My license is D1234567"), not only after a form's label. Thanks to @SaltGardenia (#12).
- **Company names, when you ask.** A new switch, `companies` (`--companies` on the command line, a tick box on the website), takes out a company name that ends in a legal form: "Acme Holdings (Pty) Ltd", "Beta Inc.", "Gamma GmbH", "Delta B.V." and some 50 endings in all. Once a company is found that way, its name is also taken where it stands without the ending ("Acme Holdings"), under the same number. It is off unless you ask, because in most text the company is the point. A company that is only ever written without a legal ending is not found.
- The accuracy figures in `bench/RESULTS.md` were measured again for this release. They are all but the same as for 0.3.2, with 75 fewer finds that the test set does not mark as personal.
- **South Africa:** business numbers are found. POPIA protects companies as well as people, so these are personal information there.
  - A company registration number (`2015/123456/07`) by its shape: a year, six digits and one of the 15 company-type codes SARS accepts. It has no check digit. Under the new label "Company number".
  - A VAT number (ten digits starting with 4) after its label, when its check digit is right.
  - An employer's PAYE, SDL and UIF numbers (7, L or U and nine digits) after their label, and SDL and UIF numbers also without one, when their check digit is right.
  - An income tax number after "SARS tax number" or "belastingnommer", when its check digit is right. After "tax number" it was already found.
  - The formats and the check digit ("modulus 10") are from SARS's own specifications, and SARS's example numbers are in the tests.
- Fixed: four labels were also matched inside a longer word, so "He paid 1234567" gave an ID number ("id" in "paid"), "Meeting 4155550123" a tax number ("tin" in "meeting") and "Resort code 445566" a sort code. These labels must now start a word: a date of birth, a sort code, a plain ID number and a tax number.
- Fixed: India's Aadhaar numbers. The table behind their check digit (Verhoeff) had wrong rows, so a real Aadhaar number was refused and left in the text. It now agrees with the published table and with the sample number on UIDAI's own specimen card.
- The website points to the sponsor's free tool for Word, Excel and PDF files, which piistrip itself does not open. Links to the sponsor say they came from piistrip, so visits can be counted there; the page itself still counts and sends nothing.
- The website has a sitemap, and an address that does not exist now says so instead of showing the home page.
- Four guides on the website: removing personal data before using ChatGPT, POPIA and AI, redacting PII in Python, and piistrip next to Presidio. The tests run every example they show. The guides hold no script.
- New: a browser extension (`web/extension/`) for Chrome. When you paste personal details into ChatGPT, Claude, Gemini or Copilot, it asks first, and can paste labels instead. Its button puts the details back in the answer. Not in the Chrome Web Store yet.

## 0.3.2 (2027-01-01)

- New: about 30 more numbers that carry a check digit, each found only when its check digit is right. A number that passes the check of more than one country is still taken; its label says what kind of number it is ("National ID"), not which country's.
  - **United States:** a bank routing number and a prescriber's DEA number are now found without a label in front.
  - **Everywhere:** the machine-readable lines at the foot of a passport or ID card, a phone's IMEI, and Bitcoin (`bc1`) and Ethereum wallet addresses, under the new label "Crypto wallet".
  - **Countries:** Argentina (CUIT, CUIL), Australia (ABN), Austria, Brazil (CPF, CNPJ), Bulgaria, Chile, China, Croatia, the Czech Republic and Slovakia, Estonia and Lithuania, Finland, Greece, Hong Kong, Iceland, Israel, Japan, Mexico (CURP, CLABE), New Zealand, Norway, Romania, Saudi Arabia, Singapore, South Korea, Taiwan, Thailand and Turkey.
  - Short numbers that many order and phone numbers would also pass (Bulgaria, Croatia, Iceland, Israel, Japan, New Zealand, Saudi Arabia, Taiwan and Thailand's undashed form) are taken only after their label.
- The website's seal is tighter. The page is now one file, and its rule lets it load nothing at all (`default-src 'none'`), not even a picture or a style sheet from its own site. Before, it could still ask its own site for those. The page's self-test also tries to show a picture, and the build fails if the page is not sealed.
- A number such as `123.456.7890` is no longer taken as a phone number right after "version", "build" or "release". Thanks to @SaltGardenia (#8).
- New: the Portuguese tax number (NIF), taken after a label such as "NIF" or "contribuinte" when its check digit is right. Thanks to @SaltGardenia (#10).
- On Windows, `piistrip strip` now says that the key file is only as private as its folder, and the test that failed there passes. Found by @SaltGardenia (#13).
- The repo is a Claude Code plugin: `/plugin install piistrip --marketplace automize-co-za/piistrip`. The skill moved from `skill/` to `plugin/skills/`, and it now points you to the install steps and leaves installing the package to you.

## 0.3.1 (2027-01-01)

- The label for a driver's license is now `[Driver's license 1]`; it was `[Driving licence 1]`. A key made before still puts its old labels back.
- A label is put back whether the answer kept its apostrophe straight or made it curly.

## 0.3.0 (2027-01-01)

- More is found in US text:
  - addresses with a direction or a numbered street ("123 N Main St", "4521 W 5th Ave"), a number in words ("One Microsoft Way, Redmond, WA"), a highway or rural route, US street endings such as Creek, Ridge and Overpass, and military mail (APO, FPO, DPO);
  - taxpayer numbers (ITIN) and Medicare numbers by their shape;
  - after their label: a masked Social Security number or its last four digits, Medicaid, policy, group, subscriber, provider (NPI) and DEA numbers, a card's last four digits and security code, usernames that hold a digit, and licence numbers after "DL#";
  - phone numbers written 1-800-123-4567 or 930.167.3943;
  - dates of birth written month first ("DOB: March 15, 1980").
- Switzerland: AHV / AVS numbers and company numbers (UID) by their check digit, health insurance card numbers, number plates, passport and identity card numbers after their label, addresses written street first ("Rue du Rhône 14, 1204 Genève"), post office boxes, "Frau Dr. Keller-Sutter", and sign-offs written with "ss" ("Freundliche Grüsse").
- Ireland: Eircodes, addresses that end in a county or a Dublin district, number plates, driver numbers, and names such as Ó Briain and Ní Dhomhnaill.
- Names with a capital inside are one name now: McCarthy, MacDonald, DeSantis, FitzGerald. Before, "Dear Mr McCarthy" was left alone.
- Fixed: a sentence that opens with an everyday word no longer spoils the name after it. "Ask Fiona Smith about it." used to leave "Smith" behind, and "Call Jennifer Martinez" took "Call" as part of the name.
- A name on the same line as a sign-off is found when it ends the line ("Regards, Niamh McCarthy").
- About 130 Swiss and Irish first names and surnames added to the lists.
- On the website: examples for Ireland and Switzerland, a card for the Swiss law (FADP), and the example buttons and laws show the USA first, then the rest in alphabetical order.
- Every pattern and word list now lives in `rules.json`; the code no longer holds a second copy of any rule. What is found has not changed.
- The two big detect files are split: names, addresses and shared parts each have their own file.
- A shared file of values each check takes and refuses (`cases/checks.json`) holds the Python and JavaScript checks to the same answers.
- Style, type and coverage checks run on every change. Workflow actions are pinned to exact commits.
- New: `CONTRIBUTING.md`, `SECURITY.md` and this file.
- Removed the US routing-number check, which nothing had used since 0.2.1.

## 0.2.1 (2027-01-01)

- **Names without a title**: after "My name is" and the like, who speaks in a chat ("Lisa: ..."), and a first name on its own when the lists are sure of it. About 1,650 more names from 100 or so countries.
- **Your own word lists**: `always` and `never`, in Python, JavaScript and on the command line.
- **More countries**: Emirates ID, Canadian social insurance numbers and postal codes, Australian tax file and Medicare numbers, Aadhaar, Indian PAN.
- **Vehicles**: VINs and number plates.
- **Every date and every web address**, each behind a switch that is off unless asked for.
- Fixed: a labelled bank account is no longer called an NHS number. A labelled card or routing number goes even when its check digit is wrong. "San Francisco" and "Dear Policyholder" are not names.
- A second public test set is measured next to the first (`bench/RESULTS.md`).

## 0.2.0 (2027-01-01)

- **United States**: Social Security numbers, employer numbers, ZIP codes, US street addresses and phone numbers.
- **Europe**: tax and ID numbers of ten countries, VAT numbers, and streets, titles and sign-offs in German, French, Spanish, Italian and Dutch.
- **Secrets**: API keys and tokens of well-known services, private keys, passwords after their label.
- **GPS coordinates**, IPv6 and MAC addresses.
- The rules added here live in one data file both versions read.
- An npm package, `piistrip`, with the same rules as the Python package.
- An accuracy measure on a public test set (`bench/`).

## 0.1.0 (2027-01-01)

- First release: a Python package, a sealed website and a Claude skill. Finds names, addresses, emails, phone numbers, and South African and UK numbers; replaces them with labels; puts them back with a key.

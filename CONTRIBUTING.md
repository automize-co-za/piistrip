# Working on piistrip

Thank you for helping. This page says how the code is laid out, what a change needs, and what will not be accepted.

## Three promises that do not bend

1. **No AI inside.** Detection is patterns, check digits and word lists. No model, however small.
2. **Nothing leaves the machine.** No network code in either package or in the browser extension (`web/scripts/build-extension.mjs` checks what it builds). The website stays sealed: one file, `default-src 'none'` and `connect-src 'none'`, with no analytics and nothing loaded from anywhere. `npm run build` checks it (`web/scripts/check-seal.mjs`).
3. **No dependencies.** The Python package and the npm package use nothing but their language.

A change that breaks one of these will be declined, however useful.

## How the code is laid out

Every rule is written **once**, in `src/piistrip/rules.json`: patterns, word lists, labels, and which find wins when two overlap. The top of that file says how its placeholders work.

The code that runs the rules exists twice, file for file:

| Python (`src/piistrip/`) | Browser (`web/engine/`) | What |
|---|---|---|
| `_base.py` | `base.mjs` | Loads the rules and turns them into patterns |
| `detect.py` | `detect.mjs` | Shapes, table cells, and which find wins |
| `_find_names.py` | `find-names.mjs` | Names |
| `_find_addresses.py` | `find-addresses.mjs` | Addresses |
| `checks.py` | `checks.mjs` | Check digits and the like |
| `names.py` | `names.mjs` | Name lists and the name scorer |
| `pseudonymise.py` | `pseudonymise.mjs` | Labels, the key, putting details back |

Two shared files keep the pair honest. Both sets of tests read them:

- `cases/cases.json`: a piece of text, what must be found, and the stripped text.
- `cases/checks.json`: for each check, values it takes and values it refuses.

## Making a change

**A new pattern or word.** Edit `rules.json`. Put lines of text that show it working, and lines that show it leaving alone what it should, in a file, one per line. Then:

```
cd web
node scripts/update-cases.mjs my-lines.txt
git diff ../cases/cases.json      # read every change: did an old case move?
```

**A new check.** Add it to `checks.py` and `checks.mjs` under the same name, use it in a shape, add a case, then run `node scripts/update-checks.mjs`. Put edge cases by hand under `by_hand` in `cases/checks.json`.

**Anything else** goes into both languages. Make it in one, then the other, until both sets of tests pass.

## Before you open a pull request

```
.venv/bin/pytest --cov && .venv/bin/ruff check src tests bench && .venv/bin/mypy
cd web && npm run lint && npm run types && npm run coverage && npm run build
```

For a change to the extension (`web/extension/`), or to the rules it uses: `npx playwright install chromium` once, then `npm run extension && npm run test:extension`.

The same runs on every pull request, and it must be green to merge.

- **A test must be able to fail.** Break the code it covers and watch it go red. If it stays green, it tests nothing.
- **Prefer missing a detail to marking a word that is not one.** People read the stripped text; a wrong label on every page teaches them to stop reading.
- **Use made-up data only.** No real person's details in a case, a test or an issue.
- Write comments and messages in short, plain English.

## Names and other lists

`src/piistrip/names.json` holds the name lists. A list you add must be one we may pass on (public domain, CC0, MIT or similar), and it is credited in `NOTICE.md`.

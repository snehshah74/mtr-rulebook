# MTR rulebook

An onboarding agent for mill certificate review, built for the first week with a new customer: turning their purchase specification into acceptance rules a reviewer can sign off on.

Checking a mill test report against ASTM or API limits is the easy part. The hard part of a rollout is the customer's own rules: a tighter carbon equivalent, limits that apply only on sour service orders, Charpy tests only below a design temperature, an approved mill list, a limit that was withdrawn last revision, and another that applies only "where agreed with the mill". Somebody has to encode those, and agree with the customer's quality team what a correct call looks like, before the first certificate is checked.

You give it three things:

- **The purchase specification:** one requirement per line.
- **The orders:** PO, service (sweet or sour), design minimum temperature, and the specification ordered.
- **Sample certificates:** one row per heat, with the quality team's past accept or reject call on each.

You get back:

- **The readiness call:** READY TO CONFIGURE or HOLD, and what stops it.
- **The rulebook:** base specifications plus each buyer rule, which orders it covers, and the line it comes from.
- **Three readings scored against quality's calls:** the spec printed on each certificate, a keyword reading of the purchase spec, and the checked rules.
- **Heat by heat:** each sample heat's call and why, with the heats where the rules and quality disagree first.
- **Acceptance tests:** every sample heat each rule rejects, plus boundary cases (at the limit and one step past it) that code writes and runs for rules no sample trips.
- **Questions to settle at kickoff**, and downloads: the rulebook JSON, the acceptance tests CSV and every heat's call.

## The demo

The sample is made up: a pipe distributor with a 16-line purchase specification, 10 orders and 46 heats from five mills (all names invented). Files are in `demo/` and the page loads them by default.

**Quality rejected 22 of the 46 heats. Checked only against the specification printed on each certificate, 19 of those rejects pass.** A keyword reading of the purchase spec catches all of them but also rejects 22 good heats, because it cannot tell a withdrawn, conditional or order-specific limit from a firm one. The checked rules agree with quality on 45 of 46. Along the way:

- A heat on a dual-certified order that the mill certified to A106 only passes its own certificate and fails X52 on sulfur, yield and tensile.
- Sulfur 0.012% is fine on a sweet order and would be a reject on a sour one; hardness and the -46 C Charpy apply only where the line says they do.
- The copper limit on line 12 was withdrawn, so four heats with copper over 0.20% stay accepted.
- The one disagreement is a heat with 0.022% phosphorus on an order where the 0.020% limit was agreed with the mill. The spec says that limit applies only "where agreed", and nothing in the orders says where, so the agent asks rather than guessing, and the heat shows up in the kickoff questions.
- No sample trips the Nb + V + Ti limit, so code writes two boundary cases for it and runs them.

## How the agent works

Code computes every value and verdict. The model does the reading:

1. `get_spec`, `get_orders`, `get_certs` and `get_library` show the numbered lines, the orders, a summary of the certificates and the fields a rule can limit.
2. The agent proposes base specifications, buyer rules with their scope, lines to leave out, and questions.
3. `check_plan` runs every sample heat through the draft and reports agreement with quality, disagreements, rejections and uncovered lines. The agent fixes the draft and calls `submit_plan`.

The server rebuilds the result from the submission. A rule's number has to be written in the line it cites, and the line has to be about that field. A rule cannot come from a line that says it was withdrawn, or one that applies only where agreed (that becomes a question). A line that limits a rule to sour service or a design temperature cannot be widened to every order. Mills and certificate types must be the ones the line accepts. A line can be left out only if it says it no longer applies. The model cannot change a value, a verdict, a count or the readiness call.

Strength is converted to MPa at 1 ksi = 6.895 MPa, and values are rounded to the decimals of the limit before comparing.

## Try it

```
npm test        # 34 tests, no model needed
npm start       # http://localhost:3000
```

With no model key the page still works: the sample shows a stored reading of its specification, and other input gets the keyword reading after the checks, which drops what it cannot back up and holds.

## Deploy on Cloudflare

```
npm run build
npx wrangler secret put GEMINI_API_KEY     # or GROQ_API_KEY; both have free tiers
npx wrangler secret put ACCESS_CODE        # optional, gates agent runs
npx wrangler deploy
```

Optional: `LLM_PROVIDER` and `LLM_MODEL` to pick a model, `ALLOWED_ORIGIN`, `RUNS_PER_HOUR` (default 12 per address). Keys live only in Cloudflare secrets or a local `.env`, never in the repo.

To host the page on GitHub Pages instead, serve `docs/` and set `apiBase` in `docs/config.js` to the Worker's address.

## Limits

- The base specification limits in `lib/catalog.js` (ASTM A106 Grade B, API 5L PSL2 X52, ASTM A53 Grade B) follow public summaries and are illustrative. Check them against the licensed standards before real use; footnoted exceptions such as the manganese allowance for lower carbon are not modelled.
- It works from certificate values already extracted into a table. Reading the certificates themselves is the review product's job.
- Hardness is compared in the scale the certificate reports; there is no HRC to HV conversion.
- It has been run against a scripted model in tests, not yet against a live Gemini or Groq key.

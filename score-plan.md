# Kriyant leaderboard and submission plan

## Starting point

The Dec 27, 7:20 p.m. leaderboard showed Gravity Surfers at **#287 with 213 points** and QUAD ENGINEERS at **#1 with 276**. The tie-break favors the earliest first update or post. Aim to finish above the leader's score at close. The leaderboard contributes 10% of the final result. Judges determine the remaining 90% and pick the track winners. [Live leaderboard](https://www.sarvam.ai/year-end-hackathon#leaderboard)

| Category | Kriyant | First place | Available gain from 213 |
| --- | ---: | ---: | --- |
| Progress | 30 | 30 | +20 once the final submission is credited as Shipped |
| Sarvam products | 40 | 70 | +5 per additional credited product, up to +30 across the six currently uncredited listings |
| Build days | 10 | 15 | +5 per additional credited day. Up to +30 including the five-day bonus. |
| Languages, live link, demo and README | 31 | 45 | +2 per newly credited Indian language, up to +14. The link, video and README already contribute 25. |
| Project review | 32 | 46 | +14 to match the observed leader's review score. +18 at a perfect 50. |
| Posts | 60 | 60 | +4 per approved post, up to +20 per eligible IST day |
| Product feedback | 10 | 10 | Already credited |

[Official scoring rules](https://www.sarvam.ai/year-end-hackathon#points)

## Language audit

All ten Indian languages passed the live synthetic audio round trip in the local Studio API test after merging `dev` on Dec 27, 2026. The test covered Tamil, Hindi, Kannada, Telugu, Malayalam, Marathi, Bengali, Gujarati, Punjabi and Odia. Each run translated the test instruction, synthesized audio, transcribed it with Saaras and verified the live 105B rule draft and replay with a 7.5 mm/s threshold and 300-second duration. All 46 offline language checks passed. Hosted native-speaker playback, approval and handover remain to be verified. Sarvam's leaderboard does not identify which three languages it credited.

## Implemented in this branch

| Change | Verification for submission |
| --- | --- |
| Machine Twin, Experience Twin and Process Twin each have a main ribbon tab | Sign in once, open each module directly, and demonstrate its distinct job with fictional data. |
| Shared sign-in and registration screen | Confirm the account form has no industry selection. Choose the workspace preset after signing in. Registration availability follows the deployment's existing policy. |
| Sarvam Document AI PDF import | A live provider run extracted the expected text from page 1 of a fictional SOP. Repeat the upload on the submitted deployment, open the pending-review record, approve the source and translate its summary. Claim the sixth product once the deployed workflow succeeds. |
| Odia REST routing | The enterprise Sarvam client keeps its existing internal locale and sends `od-IN` to the relevant speech and translation endpoints. |
| Reviewer README | The README has a twin walkthrough, server-side provider diagram, ten-language verification procedure and the supported language catalog from `dev`. |

## Before the next review

1. **Protect the build-day points.** The local feature history has Dec 27 commits. The fetched production branch only shows Dec 25 and 26 in the event window. Confirm exactly which public repo and branch Sarvam reviewed, and whether it counts default-branch commits or another ref. Land a real, reviewed change on the eligible branch today and on each remaining build day. Confirm all five credited dates before counting the bonus.
2. **Ship verification evidence with the demo.** Put the [README verification section](README.md#verify-the-ten-indian-languages) on the public submission branch and record the deployed revision. Test the hosted journey in a clean browser with an isolated reviewer account. The public preview blocks the write requests used for voice, replay and handover. Provide provisioned reviewer access through the organizer's private submission channel. Keep credentials and real plant data out of the repo and recording.
3. **Show the same voice workflow in every credited language.** Record one native-speaker clip per language for the 7.5 mm/s, five-minute maintenance rule. Capture the locale, transcript, provider, structured fields, replay and audible readback. Put timestamps and a repro link next to each validated language. Ask organizers which three they credited and request a rescore for each additional working language. Retest with a second recording when a voice round trip fails and retain the first failing stage.
4. **Ask for all five project subscores and submit a two-minute walkthrough.** Start with voice capture and rule replay. Show independent supervisor approval, a short spike that creates no incident, a sustained breach that creates one simulated ticket, and a receiving shift that hears the same cited ticket. Show which steps use Saaras, Sarvam 105B, Translate, Bulbul and Token Factory. Make the scenario easy to repeat with a seeded machine and two test roles. This demonstrates the core workflow, provider depth, practical use, the voice-to-reviewed-rule design and presentation quality.
5. **Send the leaderboard update and final submission separately.** Use the registered email and current public repo, live URL and demo URL. Follow the final submission instructions in Discord before the Dec 30 close. Sarvam estimates about three hours for reviews and lists a midnight-to-8 a.m. IST review pause. Check the published breakdown after approval. [Update form](https://www.sarvam.ai/year-end-hackathon#update)

## Remaining point opportunities

- **Posts.** Use remaining eligible IST slots for distinct evidence: language coverage, independent approval, spike versus sustained breach, handover citations and a shipped walkthrough. Tag the official accounts and submit each post URL once. Five approved posts earn 20 points. Two eligible days at five each earn 40. [Post form and requirements](https://www.sarvam.ai/year-end-hackathon#update)
- **Products.** The six uncredited listings are Prism, Dictate, Document AI, Voice Agents, Content Studio and Cowork. Verify the Document AI workflow first for a potential five points. Dictate could capture a longer shift note, and Prism could flag ambiguous changes for human review. Claim each product only after the public code and deployed demo show its output used in a feature. [Product list](https://www.sarvam.ai/year-end-hackathon#tracks)
- **Deployment.** The hosted Studio returned HTTP 200 and its health endpoint reported live Sarvam configuration during the earlier audit. The Render blueprint tracks `prod`. Record the release revision and run the final smoke tests against that build. Use the legacy Studio route for the recorded microphone and replay flow. The enterprise voice page starts with typed instructions. [Hosted API health](https://kriyant-api.onrender.com/api/health) · [Sarvam language codes](https://docs.sarvam.ai/api/getting-started/supported-languages)

## Score scenarios

| Scenario | Projected score |
| --- | ---: |
| Shipped + all ten languages + ten approved posts over two eligible days + two new build days + project review rises to 46 | 311 |
| Same, plus one credited new integration | 316 |
| Same 311-point scenario, plus all six additional integrations and the remaining 20 points for achieving five credited build days | 361 |
| Same 361-point scenario, with a perfect project review | 365 |

The observed leader could also reach **361** by adding Shipped (+20), ten posts (+40) and the rest of the five-day streak (+25), even with their project review unchanged. These are scenarios based on the published rules and eligible time remaining. Confirm actual posting windows, build-day recognition and reviewed scores before relying on any total.

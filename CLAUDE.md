# Do Yaadein

Turns family voices into postcards. In a **memory conversation** everyone tells the same memory and each person sees
what they missed. On a **board** one person speaks about many people and each person privately gets only their part.
The full spec is `docs/spec.pdf`.

## Rules the app must never break

1. **Original voice only.** Every play button plays the real recording. Never use an AI-generated voice.
2. **One audio file per person.** Everyone records individually on their own phone or computer. There is no video or
   group call, so the app always knows who said what.
3. **Every point has proof.** A point must link to the exact seconds where the person said it. If it cannot, drop the
   point.
4. **Every point names its speaker.** Show the name and picture of the person who said it.
5. **Any number of people and photos.** Never hard-code two people. A comparison needs at least two finished
   recordings.
6. **Memory conversations are open to their members.** Every member can see all recordings, photos, postcards and the
   comparison. There is no approval step. The recording screen says this before anyone speaks.
7. **Board cards are private.** A person receives only their own card, lines and clips. The server enforces this;
   hiding other cards on the screen is not enough.
8. **When unsure, hold back.** If the app cannot tell who a board line is for, nobody receives it until the speaker
   chooses.
9. **The AI never changes words on a board.** It may add punctuation, a title and a design. The lines stay exactly as
   spoken.
10. **Any topic works.** The app is not limited to festivals or one kind of memory.

## How we work

- Follow the spec's build order, one step at a time. After each step run its "Done when" check, show the result, and
  wait for a go-ahead before the next step.
- Before starting a change, commit any work that is not committed yet. Commit and push again after each change.
- Commit as aryan7889 only. Do not add co-author or "Generated with" lines.
- The GitHub repository is public. Check that a commit holds no keys, personal details or recordings.
- Ask before installing anything, including npm and pip packages.
- If something is unclear, ask instead of guessing.

## Decisions that differ from the spec

- Use Sarvam from the start. Do not build the free local models (faster-whisper, Ollama). Test with short recordings
  to save credits.
- Data stays on this computer for now: SQLite and photos in `data/`, not Supabase.
- The login of work boards is a password that each person chooses at their first visit, not a code by SMS or email, which would need a paid service.

## Code

- `web/`: the finished pages (React, Vite, three.js). Keep their design and replace the simulated parts. The front
  screen (`/`) is always the landing page in `web/src/landing/`; do not change it unless asked. Colours live
  only in `web/src/styles/tokens.css`. Read `web/README.md` first.
- `server/`: the app's server (FastAPI). Every endpoint checks who is asking, and a refusal always looks like "not
  found". Join links are secret: store only their hash and never log them.
- `engine/`: the working Sarvam pipeline (Python). The app uses `transcribe`, `points`, `clips` and `llm`, for any
  speaker and language. `cards` asks for a postcard's design. `moments` compares any number of stories. The app
  no longer needs `compare`, `portraits`, `design`, `check` and `run`, the older two-person version.
- `server/story.py` turns a recording into sentences, points and clips in the background. A finished transcript is kept,
  so Retry uses no new transcription credits. Stories saved before step 4 are sent to Sarvam only when their speaker asks.
- Postcards: the parts are defined once in `web/src/postcard-library/schema.ts` (OpenUI). `server/cards.py` has the AI
  place points by ID, `web/scripts/postcard.ts` checks the answer in Node, and the text is saved with the card. The AI may
  only draw things the person named. After changing a part run `node scripts/postcard.ts prompt` in `web/`. Saved cards
  depend on the names of parts, stickers, layouts and colour sets: add new ones, never remove old ones.
- The personal postcard is drawn by `web/src/scrapbook/`: the look of a scrapbook, with pages to turn. It is the only postcard
  design. Of the saved OpenUI card it uses the picture (on the cover when there are no photos); a new design also changes the papers.
  `engine/scrapbook.py` only sorts points into pages by ID, once per story (`server/scrapbook.py`, table `scrapbooks`); `pages.ts`
  decides in plain code what fits on a page, so nothing scrolls or is cut off. A wide screen shows an open book with a fold, a
  phone one tall sheet. Doodles, scraps and tape are only decoration; stickers show only things the point names.
- Comparison: the AI only groups points into moments (`engine/moments.py`). Three readings and a search for passing mentions
  suggest matches; every match is then checked in two ways, and only a checked one may join points or hide a missed one. Two
  points of one person are never joined. After changing a prompt or rule there, run `engine/check_moments.py` (made-up stories
  with known answers, real Sarvam credits) and raise `METHOD` in `server/comparison.py`, which makes old comparisons again. `server/comparison.py` works out who missed what in plain code each time someone looks. A
  wrong "you missed this" is worse than a hidden one, so keep it careful.
- "What I Missed" is a corkboard (`web/src/board/`, `server/board.py`). A note shows only a person's own words, never the AI's summaries: one once
  named the wrong person. `engine/notes.py` lets the AI sort moments by ID and pick one of three fixed questions for a line nobody finished, checked
  twice. When people differ, all versions are shown and none is called right, also for someone who told none of them. A timeline gap means the order
  of telling only. If a translation makes two versions the same, the note keeps the original words. Marks belong to one person.
  `layout.ts` gives every note its own column, so notes never cover each other.
- Board notes are `server/sorting.py`, `engine/sorter.py`, `web/src/pages/BoardNotes.tsx` and `components/LineSorter.tsx` (`board.py` and
  `web/src/board/` are the corkboard, not these). The AI gives only word numbers and people. Two readings with different questions must
  agree, or the line is held; names in the text may only stop a line, never send one. The lines are sentences cut by code, because the
  AI is often one word off. A line lost to "held" is fine, a line sent to the wrong person is not: after changing a prompt or rule run
  `engine/check_sorting.py` (real Sarvam credits). `conversation_json` must never show that someone on a board recorded a note.
- Private cards are `server/private.py`, `web/src/pages/CardInbox.tsx`, `CardPage.tsx` and `web/src/scrapbook/Private.tsx`. Every rule about who may
  see a line is in `private.py`; `server/test_private.py` is the spec's privacy test and must always pass. Clear lines on family and friends
  boards are sent at once, held ones when the speaker chooses. A receiver is never told that a line was taken back, who else got one, or that
  someone else has a card. Sharing covers only the lines the receiver had at that moment. The designer reads only that person's lines, and a
  picture is thrown away when one of its lines is taken back. Notes sorted before step 9 wait until their speaker taps "Send now".
- Work boards add `server/login.py`, `SendAll.tsx`, `LoginForm.tsx`, `WorkRoom.tsx` and `PlainCard.tsx`. Only the manager (the host) records. A choice only
  plans a line (`private.plan`); Send all must name exactly the lines the manager was shown, or the server refuses. Taking back works at once.
  `as_member` answers 401 when a device that joined before is logged out; everyone else still gets "not found". Every new query over `device_members`
  must use `login.OPEN`. A new link keeps the password; only a reset clears it, and it ends that person's older links and logins. Work cards are
  plain, are never shared and are not sent to the AI for a design. `server/test_work.py` is the check that nothing leaves before it is sent.
- The shared postcard ("Everyone" tab) is `server/shared.py` with `web/src/scrapbook/Shared.tsx`, `SharedPages.tsx` and `moments.ts`. It shows every moment
  once with everyone's own words and a voice button each; plain code orders the moments and plans the pages. The AI only designs the
  cover picture, once per comparison and never from a disputed moment. It is deleted when any story it came from is deleted.
- Reading language: `server/translation.py` translates points, titles, captions and the comparison once per language, when someone asks, and
  the table `translations` forgets them with their source. The saved words never change. `engine/translate.py` sends one line at a time
  (several at once lose lines) and checks each result, because Sarvam Translate adds words nobody said. Never show an unchecked one.
- The OpenUI packages are pinned and were installed with `--ignore-scripts` and `OPENUI_TELEMETRY_DISABLED=1`. Do the same again.
- The Sarvam key is in `.env` in the project folder (`engine/.env` also works), on the server. Never send it to the browser or commit it.
- A recording is one file from start to end; pausing and muting never split it. The original is kept unchanged and an
  MP3 is made for playback. Live words (`server/live.py`) are only for the speaker's screen, and a problem with them
  must never stop a recording.
- The memory wall (`web/src/components/MemoryWall.tsx`, `server/photos.py`) holds the shared photos. Only the person who
  added a photo can caption or remove it. Hidden details inside a photo, such as its place, are dropped before saving.
- Saathi's question is `engine/question.py`, `live.question`, `web/src/engine/saathi.ts` (when to ask) and `hooks/useSaathi.ts`. It is text only, for
  memory conversations only, and gets nothing but the speaker's own words. Code refuses a question about something they did not say or a
  painful story; a problem means no question. After changing its prompt run `engine/check_questions.py` (real Sarvam credits).
- `web/src/engine/drafts.ts` keeps an unsaved recording on the device, second by second. Saving, dropping or leaving removes it.
  `pages/Broken.tsx` is what people see when a page crashes or the app was updated while it was open.
- Recordings and everything made from them are private family data. Never commit them.

## Run and check

From the project folder, after `npm run build` in `web/`:

- `engine/.venv/Scripts/python -m server` runs the app on port 8000, open to phones on the same Wi-Fi. Add `--local`
  for this computer only, or `--tunnel` for an https address through Cloudflare: phones need https to use the
  microphone. The tunnel's address changes each time, so join links must be made again. Set `PUBLIC_URL` when it runs behind another address.
- `engine/.venv/Scripts/python -m unittest server.test_app server.test_recordings server.test_photos server.test_story server.test_cards server.test_comparison server.test_scrapbook server.test_translation server.test_board server.test_shared server.test_sorting server.test_private server.test_work` tests the server.
- `npm test` and `npm run typecheck`, in `web/`, check the pages.

To test without touching real data, set `YAADEIN_DATA` to an empty folder first.

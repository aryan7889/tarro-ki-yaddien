# Do Yaadein, the pages

React, TypeScript, Vite and three.js. The pages talk to the server in `../server`; run that first.

    npm run dev        # http://localhost:5199
    npm test           # state and engine tests
    npm run build      # typecheck and production build

Screens are listed in `src/main.tsx`:

- `/`: the landing page, always. `/conversations` lists your conversations.
- `/boards`: the same screen with boards.
- `/new` and `/new/board`: type, title and people.
- `/join/<token>`: a private link. It goes straight to the room.
- `/card/<id>`: one private card (`CardPage.tsx`), drawn by `scrapbook/Private.tsx`. `CardInbox.tsx` lists the cards on the board and the list screen.
  On a work board it is one plain sheet (`PlainCard.tsx`). `LoginForm.tsx` is the login, `WorkRoom.tsx` what everyone but the manager sees, and `components/SendAll.tsx` the manager's check.
- `/c/<id>`: the conversation room. `src/pages/StoryRoom.tsx` is the screen, `src/engine/drafts.ts` keeps what is not saved yet, `src/engine/saathi.ts` decides when Saathi asks, `src/engine/storyRecorder.ts` records,
  and `src/engine/liveWords.ts` shows the words while you speak. `src/components/MemoryWall.tsx` shows everyone's photos on a
  turning block on phones and a wide stage on laptops (`PhotoRing.tsx`).
  On a board the same screen records a private note, and `BoardNotes.tsx` with `components/LineSorter.tsx` lets its speaker
  choose who gets each line.
- `/conversation`: the studio with its demo script. Nothing links to it.

The new screens are in `src/pages`, and `src/api.ts` is the only file that talks to the server.

`src/board` is the "What I Missed" corkboard: `MissedBoard.tsx` hangs the notes, `Note.tsx` is one paper, `Detail.tsx` the
opened note, `words.ts` every fixed word, and `layout.ts` decides in plain code where each note goes (tests in `tests/board.test.ts`).

## Design system: Midnight Ember

- `src/styles/tokens.css` is the only place with colour values. Both screens, the portraits and the host's
  3D lights read from it (`src/styles/token.ts` hands tokens to three.js).
- `src/styles/controls.css` holds the shared buttons, fields and choices. `Brand` and `StartLink` in
  `src/components` are the one logo and the one Start Conversation button.
- The crowd on the landing page keeps its own colours on purpose. No token touches it.

## Pixel interface (experiment)

An optional recording screen in `src/pixel`, off by default. Turn it on from the Microphone / Demo speech menu
(Interface), or open `/conversation?ui=pixel`; `?ui=classic` goes back. The choice is remembered.

- It shows the same state and calls the same actions as the classic screen; `App.tsx` hands both the same props.
- `phases.ts` works out the six phases from real state. Understanding and Postcards say "Not connected yet" until
  something passes `derivePhases` a report for them.
- `src/audio/tape.ts` records the microphone stream the speech engine has already opened, only for conversations
  started in this interface. Audio stays in the tab's memory. `player.ts` plays it back against the transcript's times.

## Landing page

- `src/landing/crowd/choreography.ts` holds the crowd's movement, measured from the reference clip: where
  every head and hand is at the start, at 1.45 s and at the end, and how the push-in is timed.
- The people are described in `scripts/crowd/cast.ts` and sculpted by `scripts/crowd/person.ts`.
  After changing either, run `npm run crowd` to rebuild `src/landing/crowd/crowd.bin` (about 20 s).
- In development, `crowdAt(seconds)` in the browser console freezes the crowd at one moment.

## The studio

Two sources, switched from the button at the top right:

- **Microphone** (default where supported): real transcription through the browser's Web Speech API.
  Chrome and Edge work best and usually send audio to their own speech service. It cannot tell
  voices apart, so select the person who is talking.
- **Demo script**: a written conversation. The microphone is never opened.

There are no AI replies or summaries yet.

## Extending it

- `src/engine/types.ts` is the seam. `src/engine/speechEngine.ts` does the microphone. For another
  speech service, speaker identification or AI, implement `ConversationEngine` and create it in `src/App.tsx`.
- Engines emit events (`partial`, `final`, `speaker`, `assistant`, `presence`, `problem`). `src/state/reducer.ts`
  turns them into interface state. Components never import an engine.
- To attach a photo to a moment, dispatch `media/link` with the media id and segment id.
- `src/components/PostcardOutline.tsx` marks where the generated summary goes.
- To replace the avatar, return the `AvatarScene` interface from `src/avatar/createAvatarScene.ts`.
- Sample people, lines and pictures live in `src/data/`.

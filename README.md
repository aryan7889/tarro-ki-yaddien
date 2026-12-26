# Do Yaadein

**Turns family voices into postcards.** Everyone tells the same memory in their own voice, on their own phone. Each person
gets a postcard made from their own words, and sees what the others remember that they left out.

Dadi remembers the tea. Papa remembers the lost red shoe. Priya remembers only that the train stopped. Do Yaadein puts
the three stories side by side, and every line plays the voice of the person who said it.

- [What it does](#what-it-does)
- [Supported languages](#supported-languages)
- [How it works](#how-it-works)
- [Set it up](#set-it-up)
- [Run it](#run-it)
- [Test it](#test-it)
- [Project folders](#project-folders)
- [Privacy](#privacy)
- [What is ready](#what-is-ready)

## What it does

1. **Start a conversation.** Give the memory a title, add the people and send each one their private link. There are no
   passwords.
2. **Record.** Everyone records alone, whenever it suits them. Words appear on the screen while they speak. They can pause,
   mute, listen before saving, or upload an audio file.
3. **Add photos.** Everyone's photos come together on a shared memory wall.
4. **Open your postcard.** It looks like a scrapbook, with pages to turn. Every note shows who said it and has a button that
   plays that exact moment of the recording.
5. **See what you missed.** The app compares all the stories and shows what others told and you did not, and where two people
   remember the same thing differently. It never says who is right.
   It hangs on a corkboard, "What I Missed": open a note to hear the voice and read the words around it, then mark it as
   remembered, unclear or not useful.
6. **Open everyone's postcard.** One book holds the whole story: every moment once, who told it, whose story does not have it, and a
   button for each voice.

**On a board** one person speaks about many people in one go. The app sorts every line to the person it is for, and holds each
line it is not sure about until the speaker chooses. Each person gets a private card with only their own lines. On
a work board nothing is sent before the manager has checked every card.

It works for any number of people and any kind of memory. A comparison needs at least two finished stories.

**The voice is always real.** Every play button plays the original recording. The app never uses an AI-generated voice.

## Supported languages

You can tell your story in **23 languages**, or choose **Detect my language**. People in one conversation can each speak a
different language, and their stories are still compared with each other.

| Language | Code | Language | Code | Language | Code |
|---|---|---|---|---|---|
| Assamese | `as-IN` | Kashmiri | `ks-IN` | Punjabi | `pa-IN` |
| Bengali | `bn-IN` | Konkani | `kok-IN` | Sanskrit | `sa-IN` |
| Bodo | `brx-IN` | Maithili | `mai-IN` | Santali | `sat-IN` |
| Dogri | `doi-IN` | Malayalam | `ml-IN` | Sindhi | `sd-IN` |
| English | `en-IN` | Manipuri | `mni-IN` | Tamil | `ta-IN` |
| Gujarati | `gu-IN` | Marathi | `mr-IN` | Telugu | `te-IN` |
| Hindi | `hi-IN` | Nepali | `ne-IN` | Urdu | `ur-IN` |
| Kannada | `kn-IN` | Odia | `or-IN` | | |

- The speech recognition is Sarvam's, and these are the languages it offers. **We have tested Hindi and English so far.**
- A postcard is written in the language the person spoke. With **Read in**, each person can read the postcards and "What you
  missed" in any of the 23 languages, and one button shows the original words again. The voice is never translated.
- Sarvam Translate makes the translation, and Sarvam's language model checks every line, because a translation can add words
  nobody said. A line that cannot be translated safely stays as it was spoken. The check is good but not perfect, so a word can
  still be wrong.
- The buttons and menus of the app are in English.

The list is kept in `web/src/data/languages.ts` for the page and in `server/live.py` for the server. `engine/translate.py` has the
names for translating. Change them together.

## How it works

```mermaid
flowchart TD
    A[Each person records alone] --> B[Original audio is kept unchanged]
    B --> C[Sarvam saaras:v4 turns speech into words with times]
    C --> D[Sarvam sarvam-105b finds the key points]
    D --> E[FFmpeg cuts a voice clip for every point]
    E --> F[Personal postcard]
    E --> G[All stories are compared]
    G --> H[What you missed and what is told differently]
```

- **Every point has proof.** A point links to the exact seconds where it was said. A point without proof is dropped.
- **The AI suggests, plain code decides.** The AI says which points tell of the same moment, and every match is checked in
  two ways. Who missed what is then worked out by code, not by the AI. On the "What I Missed" board every note shows a person's
  own words. The AI only sorts the notes and picks one of three fixed questions for a line that nobody finished.
- **On a board, two readings must agree.** The AI says which words are one line and who it is for. A second reading answers other
  questions about each line, and code compares the two. If they differ, or a line is delicate and only talks about someone, it is held.
- **The AI may only draw what was named.** A drawing of a train appears only if someone spoke of a train.

| Part | Made with |
|---|---|
| Pages | React, TypeScript, Vite, three.js |
| Postcard designs | [OpenUI](https://github.com/thesysdev/openui) |
| Server | Python, FastAPI, SQLite |
| Speech and language | [Sarvam AI](https://www.sarvam.ai): `saaras:v4`, `sarvam-105b` and `sarvam-translate:v1` |
| Audio | FFmpeg |

## Set it up

You need:

- Python 3.12 and Node.js 24. These are the versions we use.
- [FFmpeg](https://ffmpeg.org), with `ffmpeg` and `ffprobe` on your PATH.
- A Sarvam API key. Transcribing, making postcards, comparing and translating use Sarvam credits.
- Optional: `cloudflared`, to record on phones.

The commands are for PowerShell on Windows and start in the project folder.

**1. Get the project**

```powershell
git clone https://github.com/aryan7889/tarro-ki-yaddien.git
cd tarro-ki-yaddien
```

**2. Install the Python packages**

```powershell
python -m venv engine/.venv
engine/.venv/Scripts/python -m pip install -r engine/requirements.txt
```

**3. Install and build the pages**

```powershell
cd web
$env:OPENUI_TELEMETRY_DISABLED = "1"
npm ci --ignore-scripts
npm run build
cd ..
```

**4. Add your Sarvam key**

```powershell
Copy-Item engine/.env.example .env
```

Open `.env` and put your key after `SARVAM_API_KEY=`. Git ignores this file. Never commit it.

## Run it

| Command | Who can open it |
|---|---|
| `engine/.venv/Scripts/python -m server --local` | Only this computer |
| `engine/.venv/Scripts/python -m server` | Also phones on the same Wi-Fi, but they cannot use their microphone |
| `engine/.venv/Scripts/python -m server --tunnel` | Anyone with the address or a join link. Phones can record |

Then open <http://localhost:8000>.

Phones allow the microphone only on an https address, and `--tunnel` makes one through Cloudflare. That address is new each
time, so make new join links after a restart. If the app has its own address, set it in `PUBLIC_URL`.

| Setting | What it does |
|---|---|
| `SARVAM_API_KEY` | Your Sarvam key. It stays on the server |
| `PUBLIC_URL` | The address used in join links |
| `YAADEIN_DATA` | Another folder for the database, recordings and photos. The default is `data/` |

To work on the pages, start the server and then run `npm run dev` in `web/`. It opens on <http://localhost:5199>.

## Test it

The server tests use stand-ins for Sarvam, so they cost nothing:

```powershell
engine/.venv/Scripts/python -m unittest server.test_app server.test_recordings server.test_photos server.test_story server.test_cards server.test_comparison server.test_scrapbook server.test_translation server.test_board server.test_shared server.test_sorting server.test_private server.test_work
```

The pages, from `web/`:

```powershell
npm test
```

```powershell
npm run typecheck
```

This one measures the comparison on made-up stories with known answers. It asks the real AI, so **it uses Sarvam credits**:

```powershell
engine/.venv/Scripts/python engine/check_moments.py
```

In our last run, three rounds of 11 stories in Hindi and English, 496 of 507 checks were right.

And this one measures the sorting of board notes, also with Sarvam credits:

```powershell
engine/.venv/Scripts/python engine/check_sorting.py
```

In our last run, none of 72 lines in English, Hindi, Marathi and Tamil went to the wrong person, and 5 were held without need.

And this one shows what Saathi asks about made-up stories, with a few Sarvam credits:

```powershell
engine/.venv/Scripts/python engine/check_questions.py
```

In our last run, it asked a fitting question for stories in English, Hindi, Hinglish and Tamil, and nothing in 9 of 9 tries about a death,
an illness or an accident.

## Project folders

| Folder | What is inside |
|---|---|
| `web/` | The pages. Start with [web/README.md](web/README.md) |
| `server/` | The app's server: conversations, links, recordings, photos, postcards and comparisons |
| `engine/` | The work with Sarvam: speech to text, points, clips and matching. [engine/README.md](engine/README.md) describes the older two-person version, which the app no longer uses |
| `docs/spec.pdf` | The full plan of the app |
| `data/` | Your database, recordings and photos. It is made on the first start and never committed |

## Privacy

- Recordings, photos and the database are kept on the computer that runs the app.
- Saathi's question is made only from what this person has said so far, never from anyone else's story. It should stay quiet
  about a loss or an illness, but the AI decides what is one. It never asks on a board.
- Until a recording is saved or dropped, it is kept in the browser of the device that made it, for 30 days at most.
- To do its work, the app sends audio and text to Sarvam. Photos are not sent, but their captions are.
- With `--tunnel`, everything people open or upload travels through Cloudflare.
- Everyone in a memory conversation can see and hear everything in it. The recording screen says so before anyone speaks.
- A whole note on a board and its recording can be opened only by the person who recorded it. Other members are not told that
  it exists.
- A join link opens the conversation without a password, so share it only with that person. The app stores only a hash of it.
- Hidden details inside a photo, such as the place where it was taken, are removed before it is saved.
- A private card and its clips open only for the person they are for. If they share it, the people on that board can open that
  card and its clips, and nothing else. Taking a line back removes it from the card, but the person may already have heard it.
- A join link opens the app as that person, and the host of a conversation can make a new link for anyone in it. So the host could
  open someone's private cards on a family or friends board that way. Work boards close this gap with a login.
- On a work board everyone has their own password, and only the manager records. A person chooses the password when they first open
  their link, so send each link to the right person. The app stores only a salted hash. A login ends 12 hours after its last use.
  The manager can reset someone's password, but nobody can reset the manager's own.

## What is ready

| Step | State |
|---|---|
| Conversations, people and join links | Ready |
| Recording with live words | Ready |
| Shared photos | Ready |
| Transcript, points and voice clips | Ready |
| Personal postcards | Ready |
| Comparison: missed and told differently | Ready |
| "What I Missed", a corkboard of notes to open, hear and mark | Ready |
| Reading the family's words in another language | Ready |
| The shared postcard, with every moment and every voice once | Ready |
| Family and friends boards: record a note, and the app sorts each line to the person it is for | Ready |
| Private cards: each person gets only their own lines, the speaker can take a line back, the receiver can share the card | Ready |
| Work boards: a login for everyone, and nothing leaves before the manager checks every card and taps Send all | Ready |
| Saathi's questions: one short question in text when someone goes quiet while telling a memory | Ready |
| A recording that was not saved is kept on the device and offered again | Ready |

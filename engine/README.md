# Do Yaadein

Two people record the same memory. Each gets a postcard made from their own words, a third card joins both,
and every point plays the person's original voice.

## Run it

You need Python 3.10+, FFmpeg and Node.js 20+.

```bash
pip install -r requirements.txt
```

```bash
cd web && npm install
```

Copy `.env.example` to `.env` and put your Sarvam key in it. Put the recordings in `recordings/`; each file name is the
speaker's name. The older comparison and designs still expect `dadi.*` and `grandchild.*`. Then:

```bash
python run.py
```

Open `output/gallery.html`. It is one file that works without internet. It contains the voices, so share it with care.

## Check the result

```bash
python check.py
```

It runs seven checks on the saved postcards, repeats the AI steps three times and prints an overall PASS or FAIL.
The expected answers in `expected.py` belong to our two Diwali test recordings. Only `check.py` reads them; they
never reach the AI, and other recordings are not judged with them.

## How a postcard gets its design

1. `portraits.py`: the AI picks what is special in one person's telling: a title, their strongest line and the
   objects they spoke of. A second call checks that each object was really mentioned.
2. `design.py`: the AI pitches five different concepts per card, then writes each one in
   [OpenUI Lang](https://github.com/thesysdev/openui), using only the components in `web/src/schema.js`.
3. `web/check.mjs` rejects what cannot be printed or read and sends the exact problem back to the AI.
4. Python keeps the set of cards that is best composed and least alike. There is no fallback template.
5. `gallery.py` saves the result in `output/collections`, so it is not designed again unless the memories change.

`python run.py --step design --fresh` designs the same memories again. The key is only used by Python and never
reaches the page.

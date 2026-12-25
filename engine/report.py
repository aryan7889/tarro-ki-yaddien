"""Step E: one simple page with the three postcards and a play button for every original voice clip."""
import base64
from html import escape

import compare
import config

WHO = {"dadi": "Dadi", "grandchild": "Grandchild"}
HEAR = {"dadi": "Hear Dadi", "grandchild": "Hear grandchild"}
LABELS = {"both_remember": "Both remember", "remembered_differently": "Remembered differently",
          "only_dadi": "Only Dadi", "only_grandchild": "Only grandchild"}

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Do Yaadein: test result</title>
<style>
  body {{ font: 17px/1.5 system-ui, "Nirmala UI", "Noto Sans Devanagari", sans-serif; margin: 0; padding: 24px 16px 48px;
         background: #f4f1ec; color: #2b2622; }}
  main {{ max-width: 1080px; margin: 0 auto; display: grid; gap: 20px; grid-template-columns: 1fr 1fr; }}
  h1 {{ max-width: 1080px; margin: 0 auto 20px; font-size: 28px; }}
  section {{ background: #fff; border: 1px solid #ddd5ca; border-radius: 10px; padding: 20px; }}
  section.final {{ grid-column: 1 / -1; }}
  h2 {{ margin: 0 0 4px; font-size: 22px; }}
  ul {{ list-style: none; margin: 0; padding: 0; }}
  li {{ padding: 14px 0; border-top: 1px solid #ebe5dc; }}
  li:first-child {{ border-top: 0; }}
  p {{ margin: 0 0 8px; }}
  .said {{ color: #6b625a; font-size: 15px; }}
  .label {{ font-size: 14px; font-weight: 600; color: #7a3b12; }}
  .topic {{ font-weight: 600; }}
  button {{ font: inherit; font-size: 15px; min-height: 44px; padding: 8px 16px; margin: 0 8px 4px 0; cursor: pointer;
           border: 1px solid #7a3b12; border-radius: 8px; background: #fff; color: #7a3b12; }}
  button.playing {{ background: #7a3b12; color: #fff; }}
  button:focus-visible {{ outline: 3px solid #2f6fb0; outline-offset: 2px; }}
  @media (max-width: 720px) {{ main {{ grid-template-columns: 1fr; }} }}
</style>
</head>
<body>
<h1>Do Yaadein: two memories of one day</h1>
<main>
{cards}
</main>
<script>
  // Play one voice at a time. Pressing the same button again stops it.
  let audio = null, active = null;
  function stop() {{
    if (audio) audio.pause();
    if (active) {{ active.classList.remove("playing"); active.textContent = "▶ " + active.dataset.name; }}
    audio = active = null;
  }}
  document.querySelectorAll("button").forEach(button => button.onclick = () => {{
    const same = button === active;
    stop();
    if (same) return;
    active = button;
    audio = new Audio(button.dataset.audio);
    audio.onended = stop;
    button.classList.add("playing");
    button.textContent = "■ " + button.dataset.name;
    audio.play().catch(() => {{ stop(); button.textContent = "This clip could not be played"; }});
  }});
</script>
</body>
</html>
"""


def _button(speaker, r):
    """The clip is stored inside the page, so report.html works as a single file."""
    data = base64.b64encode((config.OUTPUT / r["clip"]["file"]).read_bytes()).decode()
    return (f'<button type="button" data-name="{HEAR[speaker]}" data-clip="{escape(r["clip"]["file"])}" '
            f'data-audio="data:audio/mpeg;base64,{data}">▶ {HEAR[speaker]}</button>')


def _said(words, r):
    return escape(" ".join(w["text"] for w in words[r["start_word"]:r["end_word"] + 1]))


def _person_card(speaker, points, words):
    rows = "\n".join(f'<li><p>{escape(p["point"])}</p><p class="said" lang="hi">{_said(words, p)}</p>'
                     f'{_button(speaker, p)}</li>' for p in points)
    return f"<section><h2>{WHO[speaker]}</h2><ul>\n{rows}\n</ul></section>"


def _final_card(items, transcripts):
    rows = []
    for item in items:
        said = "".join(f'<p class="said"><b>{WHO[s]}:</b> <span lang="hi">{_said(transcripts[s], r)}</span></p>'
                       for s, r in item["said"].items())
        buttons = "".join(_button(s, r) for s, r in item["said"].items())
        topic = item["topic"][:1].upper() + item["topic"][1:]
        rows.append(f'<li><p class="label">{LABELS[item["type"]]}</p><p class="topic">{escape(topic)}</p>'
                    f'<p>{escape(item["summary"])}</p>{said}{buttons}</li>')
    return '<section class="final"><h2>Final postcard</h2><ul>\n' + "\n".join(rows) + "\n</ul></section>"


def write_report(transcripts, cards, items):
    parts = [_person_card(s, cards[s], transcripts[s]) for s in compare.SPEAKERS]
    parts.append(_final_card(items, transcripts))
    target = config.OUTPUT / "report.html"
    target.write_text(PAGE.format(cards="\n".join(parts)), encoding="utf-8")
    return target

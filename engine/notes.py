"""What the "What I missed" board needs besides the comparison: which moments are small details, and what nobody told. The AI
only chooses IDs and one of three fixed questions. It writes no words, so nothing on the board can be made up."""
from concurrent.futures import ThreadPoolExecutor

import llm
import prompts

MOST = 3    # questions on one board
CHECKS = 2  # every check must pass
ASKS = {"next": "What happened after this?", "why": "Why did this happen?", "who": "Who did this?"}  # the page has the same

TEXT, YES = {"type": "string"}, {"type": "boolean"}


def _thing(**fields):
    return {"type": "object", "additionalProperties": False, "required": list(fields), "properties": fields}


def _said(lines):
    """lines: [(name, text)] in the order they were told."""
    stories = {}
    for name, text in lines:
        stories.setdefault(name, []).append(text)
    return "\n\n".join(f"{name} said:\n" + "\n".join(texts) for name, texts in stories.items())


def details(client, moments):
    """moments: {id: words}. The ids of those that are only a small detail."""
    keys = {f"m{n}": i for n, i in enumerate(moments, 1)}
    schema = _thing(**{k: {"type": "string", "enum": ["event", "detail"]} for k in keys})
    answer = llm.ask(client, prompts.DETAILS_SYSTEM, "\n".join(f"{k}: {moments[i]}" for k, i in keys.items()), schema, lambda _: None, temperature=0)
    return {keys[k] for k, kind in answer.items() if kind == "detail" and k in keys}


def open_ends(client, points, heard):
    """points: [{id, name, text}]. heard: [(name, sentence)], everything that was said, because a point leaves things out.
    Returns [(point id, "next", "why" or "who")]: lines whose rest nobody tells. An empty list is a good answer."""
    names = {p["id"]: p for p in points}
    schema = _thing(open={"type": "array", "items": _thing(point_id=TEXT, question={"type": "string", "enum": list(ASKS)})})
    answer = llm.ask(client, prompts.OPEN_SYSTEM, _said([(p["name"], f"{p['id']}: {p['text']}") for p in points]), schema, lambda _: None)
    chosen = {}
    for o in answer["open"]:
        if (point := o["point_id"].strip().lower()) in names:
            chosen.setdefault(point, o["question"])  # one question about a line is enough
    said = _said(heard)

    def still_open(point, ask):
        line = names[point]
        checked = llm.ask(client, prompts.ANSWERED_SYSTEM, f"{said}\n\nThe line, {line['name']}: {line['text']}\nThe question: {ASKS[ask]}",
                          _thing(words=TEXT, answered=YES, worth_asking=YES), lambda _: None)
        return checked["worth_asking"] and not checked["answered"]
    with ThreadPoolExecutor(4) as pool:
        checks = [(idea, [pool.submit(still_open, *idea) for _ in range(CHECKS)]) for idea in chosen.items()]
    return [idea for idea, tries in checks if all(t.result() for t in tries)][:MOST]

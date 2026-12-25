"""Asks the AI to design one postcard in OpenUI Lang. It places points and photos by ID; it never writes their words."""
import random
import re

import llm
import prompts


def _program(text):
    """Only the program lines, in case the model adds a code fence or a sentence around them."""
    return "\n".join(line.strip() for line in text.splitlines() if re.match(r"\s*\w+\s*=\s*\S", line))


def things(client, points, stickers):
    """The drawings of things this person really named. Asked on its own, because a designer would rather have a moon."""
    thing = {"type": "object", "additionalProperties": False, "required": ["word", "drawing"], "properties": {
        "word": {"type": "string"}, "drawing": {"type": "string", "enum": ["none", *stickers]}}}
    # One list for every point, so none is skipped.
    schema = {"type": "object", "additionalProperties": False, "required": list(points),
              "properties": {ref: {"type": "array", "items": thing} for ref in points}}
    found = llm.ask(client, prompts.THINGS_SYSTEM, "\n".join(f"{ref}: {text}" for ref, text in points.items()), schema, lambda _: None)
    true = {}
    for ref, named in found.items():
        for t in named:
            word = t["word"].strip().casefold()
            if t["drawing"] != "none" and word and word in points[ref].casefold():
                true.setdefault(t["drawing"], word)
    return true


def _only(instructions, start, choices):
    """Leaves only the choices that this card may use in one line of the instructions."""
    return re.sub(rf"({re.escape(start)})[^,]+", lambda m: m[1] + " | ".join(f'"{c}"' for c in choices), instructions, count=1)


def compose(client, instructions, content, check):
    """content: {title, points: {ref: text}, photos: {ref: caption}, layouts, colours, stickers, message (a private card)}. check(program, things) returns
    {problems, look, version}. Returns (program, checked), or None when two tries gave no card that can be shown."""
    named = things(client, content["points"], content["stickers"])
    # The model tends to take the first choice it sees, so every card sees them in its own order.
    layouts, colours = (random.sample(content[k], len(content[k])) for k in ("layouts", "colours"))
    user = prompts.CARD_USER.format(
        title=content["title"], points="\n".join(f"{ref}: {text}" for ref, text in content["points"].items()),
        things=", ".join(f'{sticker} ("{word}")' for sticker, word in named.items()) or "none, so use an empty list of stickers",
        photos="\n".join(f"{ref}: {caption}" for ref, caption in content["photos"].items()) or "none",
        layouts=", ".join(layouts), colours=", ".join(colours))
    if content.get("message"):
        user = user.split("\n\n", 1)[1] + prompts.CARD_PRIVATE  # it would only copy the name of the board
    if len(content["points"]) == 1:
        user += prompts.CARD_ONE_POINT
    for start, choices in (("Postcard(layout: ", layouts), (" colours: ", colours), ("Sticker(name: ", list(named) or ["none"])):
        instructions = _only(instructions, start, choices)
    messages = [{"role": "system", "content": f"{instructions}\n\n{prompts.CARD_RULES}"}, {"role": "user", "content": user}]
    for _ in range(2):
        program = _program(llm.write(client, messages))
        checked = check(program, list(named))
        if content.get("message") and f'CardTitle("{content["title"].casefold()}")' in program.casefold().replace("cardtitle", "CardTitle"):
            checked["problems"].append("the title is the name of the board; take it from the message")
        if not checked["problems"]:
            return program, checked
        print(f"  note: a design was rejected: {len(checked['problems'])} problems")
        messages = messages[:2] + [{"role": "assistant", "content": program or "root ="}, {"role": "user", "content":
                    prompts.CARD_RETRY.format(problems="\n".join(f"- {p}" for p in checked["problems"][:10]))}]
    return None

"""Sorts one person's points into the pages of their scrapbook. The AI only names a page for each point; the words stay."""
import cards
import llm
import prompts

PAGES = ("shared", "memories", "thoughts", "remember")


def sort(client, points, stickers):
    """points: {ref: text}. Returns {ref: {page, drawings}}. A drawing shows something that this very point names."""
    page = {"type": "string", "enum": list(PAGES)}
    schema = {"type": "object", "additionalProperties": False, "required": list(points), "properties": {ref: page for ref in points}}
    said = "\n".join(f"{ref}: {text}" for ref, text in points.items())
    pages = llm.ask(client, prompts.PAGES_SYSTEM, said, schema, lambda _: None)
    named = cards.things(client, points, stickers)
    return {ref: {"page": pages[ref], "drawings": [d for d, word in named.items() if word in text.casefold()]}
            for ref, text in points.items()}

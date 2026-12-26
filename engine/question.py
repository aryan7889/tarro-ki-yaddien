"""Saathi's question: one short question for someone who went quiet while telling a story. It reads only what this
person has said so far, so it cannot hint at anyone else's story. When unsure it asks nothing."""
import json
import re

import config
import prompts

MOST_WORDS = 12
SECONDS = 8  # later than this the person is talking again
SCHEMA = {"type": "object", "additionalProperties": False, "required": ["hurts", "about", "question"],
          "properties": {"hurts": {"type": "boolean"}, "about": {"type": "string"}, "question": {"type": "string"}}}


def _plain(text):
    return " ".join(re.sub(r"[^\w\s]", " ", text.casefold()).split())


def usable(answer, said, asked):
    """The question, or None when it breaks a rule."""
    if answer["hurts"]:
        return None
    question, about = " ".join(answer["question"].split()), _plain(answer["about"])
    words = question.split()
    if not 3 <= len(words) <= MOST_WORDS or question[-1] not in "?؟" or sum(question.count(mark) for mark in "?؟") != 1:
        return None
    if not about or f" {about} " not in f" {_plain(said)} " or _plain(question) in {_plain(q) for q in asked}:
        return None
    # A name that this person has not said may belong to someone else's story.
    known = set(_plain(said).split())
    if any(w[:1].isupper() and w[0].isascii() and not set(_plain(w).split()) <= known | {"i"} for w in words[1:]):
        return None
    return question


def ask(client, said, asked):
    """One quick try. The words are not kept anywhere."""
    system = prompts.QUESTION_SYSTEM + "\n\n" + prompts.JSON_FORMAT.format(schema=json.dumps(SCHEMA))
    user = prompts.QUESTION_USER.format(said=said, asked="\n".join(f"- {q}" for q in asked) or "none")
    response = client.chat.completions_v2(
        model=config.LLM_MODEL, messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        temperature=config.TEMPERATURE, max_tokens=200, reasoning_effort=config.REASONING_EFFORT,
        response_format={"type": "json_schema", "json_schema": {"name": "answer", "strict": True, "schema": SCHEMA}},
        request_options={"max_retries": 0, "timeout_in_seconds": SECONDS})
    try:
        return usable(json.loads(response.choices[0].message.content or ""), said, asked)
    except json.JSONDecodeError:
        return None

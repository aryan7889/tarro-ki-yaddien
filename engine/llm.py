"""One helper for every LLM call: strict JSON, retries, token count."""
import json
import threading
import time

from sarvamai.errors import TooManyRequestsError

import config
import prompts

usage = {"calls": 0, "broken": 0, "prompt_tokens": 0, "completion_tokens": 0}
_lock = threading.Lock()


class NoAnswer(Exception):
    """The LLM gave nothing we can use."""


class InvalidAnswer(NoAnswer):
    """The LLM answered, but the answer breaks one of our rules."""


# The LLM sometimes gets stuck printing blank lines inside the JSON. Stop it at once.
BLANK_LOOP = ["\n  \n", "\n    \n", "\n\n", " " * 40]


def _patient(send):
    """The SDK already retries a few times. If the limit per minute is really used up, wait for the next one."""
    for wait in (15, 30, None):
        try:
            return send()
        except TooManyRequestsError:
            if wait is None:
                raise NoAnswer("Sarvam is busy (too many requests). Please try again in a minute.") from None
            time.sleep(wait)


def _call(client, messages, schema, max_tokens, temperature):
    response = _patient(lambda: client.chat.completions_v2(
        model=config.LLM_MODEL, messages=messages, temperature=temperature,
        max_tokens=max_tokens, reasoning_effort=config.REASONING_EFFORT, stop=BLANK_LOOP,
        response_format={"type": "json_schema",
                         "json_schema": {"name": "answer", "strict": True, "schema": schema}},
        # If Sarvam says "too many requests", the SDK waits and tries again.
        request_options={"max_retries": 6}))
    with _lock:  # calls can run at the same time
        usage["calls"] += 1
        usage["prompt_tokens"] += response.usage.prompt_tokens
        usage["completion_tokens"] += response.usage.completion_tokens
    return response.choices[0]


def _complete(client, messages, schema, temperature):
    """Return parsed JSON. A broken answer (cut off, empty or stuck) is asked for again,
    at most twice, with a higher token limit."""
    for max_tokens in (config.MAX_TOKENS, config.MAX_TOKENS * 2, config.MAX_TOKENS * 2):
        choice = _call(client, messages, schema, max_tokens, temperature)
        content = choice.message.content or ""
        try:
            if choice.finish_reason != "length":
                return json.loads(content)
        except json.JSONDecodeError:
            pass
        usage["broken"] += 1
        print(f"  note: broken answer ({choice.finish_reason}, {len(content)} characters), asking again")
    raise NoAnswer("The LLM gave no complete answer in 3 tries.")


def ask(client, system, user, schema, validate, rescue=None, temperature=config.TEMPERATURE):
    """Return checked JSON. If validate() rejects it, show the LLM the error and retry once.
    If the retry is rejected too, rescue() may return the usable part or raise."""
    # Strict mode forces the schema but does not show it to the LLM, so we show it here.
    system = system + "\n\n" + prompts.JSON_FORMAT.format(schema=json.dumps(schema))
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    for attempt in (1, 2):
        answer = _complete(client, messages, schema, temperature)
        try:
            validate(answer)
            return answer
        except InvalidAnswer as error:
            print(f"  note: answer {attempt} rejected: {error}")
            if attempt == 2:
                if rescue:
                    return rescue(answer)
                raise
            messages += [{"role": "assistant", "content": json.dumps(answer, ensure_ascii=False)},
                         {"role": "user", "content": prompts.RETRY.format(error=error)}]


def write(client, messages):
    """Free text, for the design programs. A higher temperature gives more varied designs."""
    response = _patient(lambda: client.chat.completions_v2(
        model=config.LLM_MODEL, messages=messages, temperature=config.DESIGN_TEMPERATURE,
        max_tokens=config.MAX_TOKENS, reasoning_effort=config.DESIGN_EFFORT, request_options={"max_retries": 6}))
    with _lock:
        usage["calls"] += 1
        usage["prompt_tokens"] += response.usage.prompt_tokens
        usage["completion_tokens"] += response.usage.completion_tokens
    return response.choices[0].message.content or ""

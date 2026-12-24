"""Design stage B: an art direction for every postcard, written by the AI in OpenUI Lang.

The AI can use only the components in web/src/schema.js. web/check.mjs parses what it wrote and lists
what cannot be printed or read. Of several checked attempts for each card, we keep the set whose
members look least alike."""
import colorsys
import itertools
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor

import config
import design_prompts
import llm

WEB = config.ROOT / "web"


def _node(script, data=None):
    result = subprocess.run(["node", script], cwd=WEB, input=data or "", capture_output=True, text=True, encoding="utf-8",
                            timeout=60)
    if result.returncode:
        raise RuntimeError(f"web/{script} failed. Did you run npm install in web/?\n{result.stderr[-600:]}")
    return result.stdout


def options():
    """The names the model may choose from, taken from the component library so they never drift apart."""
    return json.loads(_node("prompt.mjs", "options"))


def _concept_schema(o, objects):
    def one_of(values):
        return {"type": "string", "enum": values}

    text = {"type": "string"}
    fields = {"idea": text, "theme": text, "format": one_of(o["formats"]), "paper": text, "ink": text, "accent": text,
              "second": text, "display": one_of(o["display"]), "body": one_of(o["body"]), "hindi": one_of(o["hindi"]),
              "texture": one_of(o["textures"]), "picture": one_of(objects + o["fields"]), "arrangement": text}
    concept = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
    return {"type": "object", "properties": {"concepts": {"type": "array", "minItems": 5, "maxItems": 5, "items": concept}},
            "required": ["concepts"], "additionalProperties": False}


def _check_concepts(answer):
    concepts = answer["concepts"]
    for n, c in enumerate(concepts, 1):
        for role in ("paper", "ink", "accent", "second"):
            if not re.fullmatch(r"#[0-9a-fA-F]{6}", c[role]):
                raise llm.InvalidAnswer(f"concept {n}: {role} must be a hex code like #RRGGBB")
        c["theme"], c["idea"] = c["theme"].replace('"', "'"), c["idea"].replace('"', "'").replace("\n", " ")
    for key, least in (("display", 4), ("paper", 4), ("picture", 3), ("format", 2)):
        if len({c[key] for c in concepts}) < least:
            raise llm.InvalidAnswer(f"the concepts are too alike: use at least {least} different values for {key}")


def _words_for(portrait):
    """What the designer may place. A sentence that says the same as the quote would only repeat it."""
    slots = portrait["slots"]
    same = slots.get("quote_english", "").strip(" .").lower()
    return {k: v for k, v in slots.items() if k == "quote_english" or v.strip(" .").lower() != same}


def concepts(client, portrait, options):
    slots = "\n".join(f"- {k}: {v}" for k, v in _words_for(portrait).items())
    user = design_prompts.CONCEPT_USER.format(slots=slots, mood=portrait["mood"], things=", ".join(portrait["objects"]) or "none",
                                              fields=", ".join(options["fields"]))
    return llm.ask(client, design_prompts.CONCEPT_SYSTEM, user, _concept_schema(options, portrait["objects"]), _check_concepts,
                   rescue=lambda a: a, temperature=config.DESIGN_TEMPERATURE)["concepts"]


def _light(colour):
    parts = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [p / 12.92 if p <= 0.03928 else ((p + 0.055) / 1.055) ** 2.4 for p in parts]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    high, low = sorted((_light(a), _light(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def _move(colour, other, least):
    """Make a colour lighter or darker, keeping its hue, until it stands out enough from the other one."""
    h, l, s = colorsys.rgb_to_hls(*(int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)))
    best = colour
    for step in (0.02, -0.02):
        light, moved = l, colour
        while contrast(moved, other) < least and 0 < light < 1:
            light = min(1, max(0, light + step))
            moved = "#" + "".join(f"{round(v * 255):02X}" for v in colorsys.hls_to_rgb(h, light, s))
        if contrast(moved, other) >= least and (best == colour or (_light(colour) > _light(other)) == (step > 0)):
            best = moved
    return best


def fix_colours(c):
    """Models judge contrast badly, so Python corrects it: readable ink, and accents that do not vanish."""
    c = dict(c)
    for role in ("paper", "accent", "second"):  # neon colours glow on a screen but never look printed
        h, l, s = colorsys.rgb_to_hls(*(int(c[role][i:i + 2], 16) / 255 for i in (1, 3, 5)))
        if s > 0.72 and 0.35 < l < 0.8:
            c[role] = "#" + "".join(f"{round(v * 255):02X}" for v in colorsys.hls_to_rgb(h, l * 0.96, 0.72))
    if contrast(c["ink"], c["paper"]) < 7:
        c["ink"] = _move(c["ink"], c["paper"], 7)
    if contrast(c["ink"], c["paper"]) < 7:  # a middle tone of paper: pure black or white is the clearest
        c["ink"] = max(("#111111", "#FFFFFF"), key=lambda x: contrast(x, c["paper"]))
        c["paper"] = _move(c["paper"], c["ink"], 7)
    for role, least in (("accent", 2.2), ("second", 1.7)):
        c[role] = _move(c[role], c["paper"], least)
    return c


def _start(c):
    """The concept already fixes these lines, so Python writes them."""
    q = json.dumps
    return (f'root = Card({q(c["theme"])}, {q(c["idea"], ensure_ascii=False)}, {q(c["format"])}, colours, type, {q(c["texture"])}, page)\n'
            f'colours = Palette({q(c["paper"])}, {q(c["ink"])}, {q(c["accent"])}, {q(c["second"])})\n'
            f'type = Type({q(c["display"])}, {q(c["body"])}, {q(c["hindi"])})')


def check(program, slots, objects):
    data = [{"program": program, "slots": slots, "objects": objects}]
    return json.loads(_node("check.mjs", json.dumps(data)))[0]


def _lines(text):
    """Only the program lines, in case the model adds a code fence, a sentence or the first lines again."""
    lines = [l.strip() for l in text.splitlines()]
    names = [(l.split("=")[0].strip(), l) for l in lines if "=" in l]
    return "\n".join(l for name, l in names if name.isidentifier() and name not in ("root", "colours", "type"))


def build(client, system, portrait, concept):
    """One concept as a program, corrected up to twice with the exact problems. None if it cannot be printed."""
    concept = fix_colours(concept)
    slots, start = portrait["slots"], _start(concept)
    user = design_prompts.DESIGN_USER.format(
        slots="\n".join(f"- {k} ({len(v)} letters): {v}" for k, v in _words_for(portrait).items()), start=start, **concept)
    messages = [{"role": "system", "content": system.replace("{objects}", ", ".join(portrait["objects"]) or "none, use a Field instead")},
                {"role": "user", "content": user}]
    for _ in range(3):
        rest = _lines(llm.write(client, messages))
        result = check(f"{start}\n{rest}", slots, portrait["objects"])
        if not result["problems"]:
            return {"program": f"{start}\n{rest}", "look": result["look"], "concept": concept}
        messages = messages[:2] + [
            {"role": "assistant", "content": rest or "page ="},
            {"role": "user", "content": design_prompts.DESIGN_RETRY.format(
                problems="\n".join(f"- {p}" for p in result["problems"][:12]))}]
    print(f"  note: dropped the design '{concept['theme']}': {result['problems'][0]}")
    return None


def system_prompt():
    return _node("prompt.mjs").strip() + "\n\n" + design_prompts.DESIGN_RULES


def _raster(look, n=12):
    """What lies where, on a 12 by 12 sheet: used to see whether two layouts are alike."""
    height = max(a["y"] + a["h"] for a in look["areas"])
    cells = []
    for i in range(n * n):
        x, y = (i % n + 0.5) / n, (i // n + 0.5) / n * height
        area = next((a for a in look["areas"] if a["x"] <= x <= a["x"] + a["w"] and a["y"] <= y <= a["y"] + a["h"]),
                    look["areas"][-1])
        cells.append((area["type"], area["ground"]))
    return cells


def likeness(a, b):
    """0 = nothing in common, 1 = the same card."""
    x, y = a["look"], b["look"]
    layout = sum((p[0] == q[0]) * 0.6 + (p == q) * 0.4 for p, q in zip(_raster(x), _raster(y))) / 144
    papers = [[int(l["palette"]["paper"][i:i + 2], 16) for i in (1, 3, 5)] for l in (x, y)]
    paper = max(0, 1 - sum(abs(p - q) for p, q in zip(*papers)) / 260)
    pictures = [{r["picture"] for r in l["areas"] if r["type"] == "Art"} for l in (x, y)]
    return (0.35 * layout + 0.25 * paper + 0.15 * (x["type"]["display"] == y["type"]["display"])
            + 0.15 * bool(pictures[0] & pictures[1]) + 0.1 * (x["format"] == y["format"]))


def _flaws(design):
    """Signs of a weak composition: a tiny or drowning picture, too much crammed in, or nothing leading."""
    areas = design["look"]["areas"]
    total = sum(a["w"] * a["h"] for a in areas)
    art = sum(a["w"] * a["h"] for a in areas if a["type"] == "Art") / total
    lead = max((a["w"] * a["h"] for a in areas if any(t["size"] == "huge" for t in a["texts"])), default=0) / total
    words = sum(len(a["texts"]) for a in areas)
    # An object can only be as large as the short side of its area.
    picture = max((min(a["w"], a["h"]) ** 2 if a["isObject"] else a["w"] * a["h"] for a in areas if a["type"] == "Art"),
                  default=0) / total
    objects = {a["picture"] for a in areas if a["isObject"]}
    grounds = len({a["ground"] for a in areas})
    return ((0 if objects else 0.35) + max(0, grounds - 3) * 0.2 + max(0, 0.16 - picture) * 4 + max(0, 0.28 - art) * 2 + max(0, art - 0.65) * 2 + max(0, 0.16 - lead) * 2 + max(0, words - 5) * 0.1
            + max(0, len(areas) - 6) * 0.1)


def choose(designs):
    """designs: {who: [design, ...]}. Keep the set that is best composed and least alike."""
    def cost(cards):
        pairs = [likeness(a, b) for a, b in itertools.combinations(cards, 2)]
        return sum(map(_flaws, cards)) + 1.5 * max(pairs, default=0) + sum(pairs)

    best = min(itertools.product(*designs.values()), key=cost)
    return dict(zip(designs, best))


def make_designs(client, portraits):
    """Each card gets its own 5 concepts and its own 5 programs. At most 8 calls run at the same time."""
    system, names = system_prompt(), options()
    with ThreadPoolExecutor(8) as pool:
        pitched = {who: pool.submit(concepts, client, p, names) for who, p in portraits.items()}
        jobs = {who: [pool.submit(build, client, system, portraits[who], c) for c in job.result()]
                for who, job in pitched.items()}
        designs = {who: [d for d in (j.result() for j in js) if d] for who, js in jobs.items()}
    for who, found in designs.items():
        if not found:  # we never fall back to a fixed template
            raise llm.NoAnswer(f"No printable design for {who}. Please run: python run.py --step design")
        print(f"{who}: {len(found)} of 5 designs can be printed")
    return choose(designs)

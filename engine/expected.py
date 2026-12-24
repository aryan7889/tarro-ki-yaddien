"""The answers we expect for the two Diwali test recordings.

ONLY check.py may use this file, after the postcards are finished. Nothing here may ever reach an LLM prompt or
the pipeline. Each topic is recognised by words that the person really said, so no LLM has to judge."""

# topic: (expected type, {speaker: words that show they are talking about it})
TOPICS = {
    "Besan laddoos made": ("both_remember", {"dadi": "लड्डू", "grandchild": "लड्डू"}),
    "How long the light was gone": ("remembered_differently", {"dadi": "घंटे|घंटा", "grandchild": "मिनट"}),
    "Feeling when the light went": ("remembered_differently", {"dadi": "चिंता", "grandchild": "मज़ा|मजा"}),
    "Dada ji lit the diyas": ("only_dadi", {"dadi": "दीये|दीया|दीए"}),
    "Stomach ache from laddoos": ("only_grandchild", {"grandchild": "पेट"}),
    "Crackers on the roof with cousin": ("only_grandchild", {"grandchild": "पटाखे|पटाखा"}),
}
# Both people mention rain, so it must never be shown as something only one of them remembers.
TRAP = ("Rain", "बारिश")
TOPICS_NEEDED = 5  # of 6

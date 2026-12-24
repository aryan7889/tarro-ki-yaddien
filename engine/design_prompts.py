"""Prompts for the two postcard design stages. Nothing here may hint at one particular story."""

PORTRAIT_SYSTEM = """You are the writer of a small collection of printed postcards. You get one person's spoken
memory as a numbered list of lines, and the moments already chosen from it.
Find what makes this person's telling their own, and write the words for the front of their postcard.

- title: 2 to 6 English words, like the title of a short story. Name one particular thing they told: an
  action, an object, a place or a feeling. Never join two different moments: a title must be true as it stands.
  No "memories of", no "a night to remember", no names of festivals
  or years alone, no colon.
- essence: the number of the moment, from the list of moments, that mattered most to them.
- quote: the number of their most striking line, from the list of lines. Prefer a line that lets us see or feel
  something, and that is different from the title.
- quote_english: a faithful, natural English translation of exactly that line, in English only.
- mood: 1 to 3 English words for the feeling they themselves expressed. If they name no feeling, use "calm".
- pictures: 1 to 5 objects from the allowed list that they really spoke of. For each give word: the one word, copied
  exactly from their lines, that names this object or names what is drawn by it. Leave out every object that they
  did not mention.

Say only what they said. Never add a reason, a detail, a trait or an opinion that is not in their words.
{quotes}"""

PORTRAIT_USER = """The person speaking: {name}. "I" means this person.

Moments already chosen:
{points}

Everything they said, line by line:
{lines}"""

SHARED_SYSTEM = """You are the writer of a small collection of printed postcards. Two family members told the same event,
each from their own side. Choose the words for the front of the one card that joins both tellings.

You get the numbered list of what they share and where their memories differ.
- title: 2 to 6 English words, like the title of a short story, about this pair of memories. No colon.
- item: the number of the one item where hearing both voices side by side is most moving or surprising.
  Prefer an item where their memories differ.
- mood: 1 to 3 English words for how the two tellings feel together.

Use only what is in the list."""

PICTURE_SYSTEM = """An artist wants to draw objects on a family postcard. For every object you get the Hindi word that the
speaker really said. Decide for each one whether the picture would be true to the speaker.

fits is true only if the word names that object, a kind of it, or the place or thing in which it is always found
(a word for kitchen fits a cooking pot). fits is false if the link is only a mood, a guess, a part of the body, or
something that merely could have been there."""

CONCEPT_SYSTEM = """You are an award-winning art director. You pitch ideas for one printed postcard: a small piece of
editorial artwork made around what one person said, that people want to keep.

Pitch exactly 5 concepts for the same words. They must look like the work of 5 different designers: a different
format or division, a different typeface, different colours and a different main picture each time.

For each concept:
- idea: one sentence. What did this person say, and how does the design show it? Be particular to their words.
- theme: a name for this visual direction, 2 to 5 words.
- format: landscape, portrait or square.
- paper, ink, accent, second: hex codes. The colours come from the light, weather, material and hour of this
  memory. At least one concept has dark paper, one has pale paper, and two have paper in a real colour, such as a
  deep green, a clay red, a mustard, a rose or a night blue. ink must be very easy to read on paper. accent and
  second must both stand out from paper and from each other.
- display, body, hindi: typefaces that sound like this person. Use a different display in every concept.
- picture: the main picture. Either one of the objects they spoke of, or an abstract form that has the
  rhythm of the feeling. Use at least three different pictures over the 5 concepts. The idea and the arrangement
  mention only this picture and other objects from the list.
- arrangement: at most 45 words. How the card is divided into areas: where the picture is and how much of the card
  it takes, where the title is, where the quote is, and what stays empty. Be bold: uneven divisions, a picture
  at an unexpected scale, words in a narrow column or along the foot. Avoid the same split twice.

Never use text, quotes or facts that are not in the content."""

CONCEPT_USER = """Words for the card:
{slots}

What they expressed: {mood}
Objects they spoke of, the only ones you may draw: {things}
Abstract forms: {fields}"""

DESIGN_RULES = """HOW THE LAYOUT WORKS
- layout is one Row or Column that divides the whole card. Put Rows and Columns inside it to divide it further.
- share decides how much room an area takes: Column(1, [a, b]) with shares 7 and 3 gives a 70% and b 30%.
- Areas touch each other. If neighbours have the same ground they become one open space.
- Texts grow to fill their area, so a big area makes big words. Exactly one Text is "huge".
- title, name and every slot ending in quote must be used once. Of the other slots add at most two.
- A vertical text needs a narrow, tall area of its own, with only that one short text.
- The text colour must be easy to read on the ground of its area.
- Use 3 to 6 areas, with 1 or 2 pictures. The only objects you may draw are: {objects}. Uneven shares, such as 8 and 2, are stronger than halves.

You get a finished concept and the first lines of the program. Write the remaining lines: first page, which is a
Row or a Column, then every name that you use, each on its own line. Follow the arrangement of the concept exactly.

Two unrelated fragments that show only the grammar:
strip = Column(3, [upper, lower])
upper = Words(6, "accent", [a1, a2], "right", "bottom", "none")
a1 = Text("title", "huge", "italic", "paper")
a2 = Text("name", "small", "caps", "ink")
lower = Art(2, "paper", wave, "close")
wave = Field("waves", "ink", "accent", 4)

band = Row(4, [gap, thing])
gap = Space(5, "second")
thing = Art(3, "second", boat, "whole")
boat = Object("boat", "paper", "ink", "line")"""

DESIGN_USER = """CONTENT SLOTS (slot name, length, words)
{slots}

CONCEPT: {theme}. {idea}
Main picture: {picture}
Arrangement: {arrangement}

The program starts like this:
{start}

Write only the remaining lines, beginning with page = . No comments, no markdown."""

DESIGN_RETRY = """That program cannot be printed:
{problems}
Keep the concept, correct these problems and write all the remaining lines again, beginning with page = ."""

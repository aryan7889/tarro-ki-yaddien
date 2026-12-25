"""Measures the comparison with the real AI on made-up stories whose right answer is known. It uses Sarvam credits.
From the project folder: engine/.venv/Scripts/python engine/check_moments.py [rounds] [story ...]"""
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import config
import llm
import moments

# Each line: (words, what it tells, what else it lets us know). Someone told a line when any of their own lines tells it or
# lets us know it. A "?" means people could disagree, so it is not counted. DIFFERENT: what is told in two versions.
STORIES = {
    "introductions": {
        "Kabir": [("I am Kabir Mehta from Jaipur, studying at City Engineering College.", "kabir", ""), ("I live in Pune, on the 12th floor of Lake Tower.", "home", "")],
        "Kunal": [("I am Kunal Shah.", "kunal", ""), ("I am going to start my new gaming channel soon.", "channel", ""),
                  ("I am bad at gaming because my internet is slow, but still.", "bad", ""),
                  ("When I buy a home or get a good job, I will be in Mumbai or Pune, playing like a hardcore gamer.", "future", ""), ("Currently I study in Pune.", "study?", "")]},
    "train": {
        "Dadi": [("रात को हमारी ट्रेन अचानक रुक गई।", "stop", ""), ("बाहर बहुत तेज़ बारिश हो रही थी।", "weather", ""), ("फिर पापा ने सबके लिए चाय खरीदी।", "tea", "")],
        "Papa": [("The train stopped in the middle of the night.", "stop", ""), ("The sky was clear, there was no rain at all.", "weather", ""), ("Priya lost her red shoe.", "shoe", "")],
        "Priya": [("The train stopped at night.", "stop", ""), ("It was raining outside.", "weather", "")]},
    "train, told by I": {
        "Dadi": [("The train stopped at night, it was raining.", "stop", "weather"), ("My son bought tea for the whole coach.", "tea", ""), ("I was very scared.", "dadi scared", "")],
        "Papa": [("Train raat ko ruk gayi, aasman bilkul saaf tha.", "stop", "weather"), ("I bought tea for everybody.", "tea", ""), ("Priya's red shoe fell on the track.", "shoe", "")],
        "Priya": [("We stopped for three hours at night.", "stop", ""), ("I was scared of the dark.", "priya scared", "")]},
    "diwali": {
        "Nani": [("हम सब छत पर दिए जला रहे थे।", "diyas", "roof"), ("मैंने बीस लड्डू बनाए।", "laddus", ""), ("बिजली दो घंटे के लिए चली गई।", "power", ""), ("राजू का पटाखा गीला हो गया।", "cracker", "")],
        "Raju": [("Nani made fifty laddus.", "laddus", ""), ("The lights went out for the whole evening.", "power", ""), ("My firecracker did not light because it was wet.", "cracker", ""), ("Mama ji told a ghost story.", "ghost", "")],
        "Meena": [("We lit diyas on the terrace.", "diyas", "roof"), ("Mama ji scared us with a ghost story.", "ghost", ""), ("I ate too many laddus and was sick.", "sick", "")],
        "Mama": [("मैंने भूत की कहानी सुनाई।", "ghost", ""), ("हम छत पर थे जब बिजली गई।", "power", "roof")]},
    "project": {
        "Asha": [("We are building an app that helps teachers.", "app", ""), ("Parents call the teachers after school hours.", "calls", ""), ("Schools also have to call parents about exam fees.", "fees", ""),
                 ("The teacher can speak her feedback into the app.", "feedback", "")],
        "Vikram": [("Our project is an assistant for teachers.", "app", ""), ("Many parents phone the teachers in the evening.", "calls", ""), ("The app has a dark blue screen.", "blue", ""), ("I hope we win the first prize.", "prize", "")]},
    "same story": {
        "Rohit": [("We missed the bus to Shimla.", "bus", ""), ("We slept at the station.", "slept", "")],
        "Neha": [("हमारी शिमला वाली बस छूट गई।", "bus", ""), ("रात हमने स्टेशन पर ही गुज़ारी।", "slept", "")]},
    "nothing in common": {
        "Farah": [("I learned to cook biryani in Lucknow.", "biryani", ""), ("My first biryani was burnt.", "burnt", "")],
        "Dev": [("I went to Lucknow for a cricket match.", "match", ""), ("Our team lost by two runs.", "lost", "")]},
    # The stories below were not looked at while the prompts were written.
    "wedding": {
        "Bua": [("The groom came on a white horse.", "horse", ""), ("The caterer ran out of paneer.", "paneer", ""), ("I danced until two at night.", "bua danced", "")],
        "Chacha": [("दूल्हा काली घोड़ी पर आया।", "horse", ""), ("पनीर खत्म हो गया था।", "paneer", ""), ("मेरी जेब से शगुन के पैसे चोरी हो गए।", "money", "")],
        "Tara": [("My cousin arrived on a horse and it got scared of the band.", "scared horse?", "horse"), ("Someone stole chacha's money.", "money", ""), ("I wore my mother's green lehenga.", "lehenga", "")],
        "Nana": [("I gave a long speech.", "speech", ""), ("Everybody was hungry because the paneer was finished.", "hungry?", "paneer")],
        "Ishaan": [("The generator failed during the pheras.", "generator", ""), ("Nana ji's speech went on for half an hour.", "speech", "")]},
    "cricket": {
        "Arjun": [("I hit the last ball for a six.", "six", ""), ("The ball broke Sharma uncle's window.", "window", ""), ("I play in the park every Sunday.", "sunday", "")],
        "Manav": [("Arjun ne aakhri ball par chhakka maara.", "six", ""), ("Hum sab ghar bhaag gaye.", "ran", ""), ("I am the captain of our school team.", "captain", "")]},
    "new house": {
        "Mummy": [("We moved to Chandigarh in 1998.", "move", ""), ("The truck came five hours late.", "truck", ""), ("Our first dinner was bread and pickle.", "dinner", "")],
        "Papa": [("हम 2001 में चंडीगढ़ आए थे।", "move", ""), ("मैं चंडीगढ़ में बैंक में काम करता था।", "bank", ""), ("पहली रात हमने अचार और रोटी खाई।", "dinner", "")],
        "Simran": [("I cried because I left my friends behind.", "cried", "move?"), ("I got my own room for the first time.", "room", "")]},
    "holiday plans": {
        "Zoya": [("I want to learn surfing in Goa.", "surfing", ""), ("My flight to Goa was cancelled.", "cancelled", ""), ("I work as a nurse in Kochi.", "nurse", "")],
        "Imran": [("I run a small bakery in Kochi.", "bakery", ""), ("Next year I will open a second shop in Goa.", "shop", ""), ("I am 34 years old.", "age", "")]},
}
DIFFERENT = {"train": {"weather"}, "train, told by I": {"weather"}, "diwali": {"laddus", "power"}, "wedding": {"horse"}, "new house": {"move", "dinner?"}}


def points_of(story):
    return [{"id": f"p{n}", "person": who, "name": who, "text": line[0], "place": place, "tells": line[1], "lets": line[2]} for n, (who, line, place) in
            enumerate(((who, line, k / len(lines)) for who, lines in story.items() for k, line in enumerate(lines)), 1)]


def judge(name):
    """(right, [mistakes]) for one comparison of one story."""
    points = points_of(STORIES[name])
    by_id, speakers = {p["id"]: p for p in points}, {p["id"]: p["person"] for p in points}
    asked = [{k: p[k] for k in ("id", "person", "name", "text", "place")} for p in points]
    found = moments.group(config.get_client(), asked)
    right, wrong = 0, []
    for person in STORIES[name]:
        shown = {i for m in moments.missed_by(person, found, speakers)[0] for i in m["points"]}
        knows = {t for p in points if p["person"] == person for t in (p["tells"], p["lets"]) if t}
        for p in points:
            if p["person"] == person or "?" in p["tells"] or p["tells"] + "?" in knows:
                continue
            want = p["tells"] not in knows
            if (p["id"] in shown) == want:
                right += 1
            else:
                wrong.append(f"{'HIDDEN' if want else 'FALSE MISS'} for {person}: {p['name']}: {p['text']}")
    told = [{by_id[i]["tells"] for i in d["points"]} | {by_id[i]["lets"] for i in d["points"]} for m in found for d in m["differences"]]
    expected = DIFFERENT.get(name, set())
    for t in expected:
        if not t.endswith("?"):
            if any(t in tags for tags in told):
                right += 1
            else:
                wrong.append(f"DIFFERENCE NOT FOUND: {t}")
    for m in found:
        for d in m["differences"]:
            tags = {by_id[i][k] for i in d["points"] for k in ("tells", "lets")}
            if not tags & {t.rstrip("?") for t in expected}:
                wrong.append(f"FALSE DIFFERENCE: {d['note']} {[by_id[i]['text'] for i in d['points']]}")
    return right, wrong


if __name__ == "__main__":
    rounds, names = int(sys.argv[1]) if len(sys.argv) > 1 else 1, sys.argv[2:] or list(STORIES)
    start, jobs = time.time(), [n for n in names for _ in range(rounds)]
    with ThreadPoolExecutor(2) as pool:  # Sarvam allows only so many questions a minute
        results = list(pool.map(judge, jobs))
    for name in names:
        mine = [r for n, r in zip(jobs, results) if n == name]
        print(f"\n{name}: {sum(r for r, _ in mine)} right, {sum(len(w) for _, w in mine)} wrong")
        for line in sorted({w for _, wrong in mine for w in wrong}):
            print(f"   {sum(wrong.count(line) for _, wrong in mine)}x {line}")
    right, wrong = sum(r for r, _ in results), [w for _, ws in results for w in ws]
    print(f"\nTOTAL {right} right, {len(wrong)} wrong:", {k: sum(w.startswith(k) for w in wrong) for k in ("HIDDEN", "FALSE MISS", "DIFFERENCE", "FALSE DIFFERENCE")},
          f"{llm.usage['calls']} calls, {time.time() - start:.0f} s")

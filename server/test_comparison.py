"""python -m unittest server.test_comparison   (Sarvam is replaced by a stand-in; FFmpeg must be installed)"""
import unittest
from unittest.mock import patch

from server.test_app import host_with, join, phone  # first: it points the app at an empty folder
from server.test_recordings import member, save, sound

import llm
import moments
import prompts
from server import comparison, story

# The train example of docs/spec.pdf
TRAIN = {"Dadi": ["The train stopped at night", "Papa bought tea for everyone"],
         "Papa": ["The train stopped at night", "Priya lost her red shoe"], "Priya": ["The train stopped at night"]}


def by_text(points):
    """Stands in for the AI: the same words are the same moment."""
    texts = list(dict.fromkeys(p["text"] for p in points))
    return [{"summary": t, "points": [p["id"] for p in points if p["text"] == t], "differences": [], "mentioned": []} for t in texts]


class Comparison(unittest.TestCase):
    def setUp(self):
        self.compare = by_text
        self.calls = 0

        def compare(points):
            self.calls += 1
            return self.compare(points)
        for target, name, value in (
                (story, "transcriber", lambda *_: [{"text": f"w{n}.", "start": n * 0.4, "end": n * 0.4 + 0.3} for n in range(4)]),
                (story, "story_model", lambda name, _: ("", [{"text": t, "first": n, "last": n} for n, t in enumerate(self.told[name], 1)])),
                (comparison, "compare", compare), (comparison, "WAITS", (0, 0, 0))):
            change = patch.object(target, name, value)
            change.start()
            self.addCleanup(change.stop)
        self.told = {**TRAIN, "Aarav": ["The train stopped at night", "Papa bought tea for everyone", "Priya lost her red shoe"]}
        self.host, self.cid, links = host_with("Dadi", "Papa", "Priya")
        self.clients = {"Aarav": self.host, **{n: join(link) for n, link in links.items()}}
        self.tone = sound("webm", "-c:a", "libopus")

    def tell(self, *names):
        for name in names:
            save(self.clients[name], self.cid, self.tone).raise_for_status()

    def missed(self, name, client=None):
        return (client or self.host).get(f"/api/conversations/{self.cid}/missed/{member(self.host, self.cid, name)['id']}").json()

    def status(self):
        return self.host.get(f"/api/conversations/{self.cid}").json()["comparison"]

    def test_the_train_example_gives_priya_exactly_two_missed_points(self):
        self.tell("Dadi", "Papa", "Priya")
        self.assertEqual((self.status(), self.calls), ("none", 0))  # Aarav has not recorded
        self.tell("Aarav")
        self.assertEqual((self.status(), self.calls), ("ready", 1))  # it started by itself
        names = {member(self.host, self.cid, n)["id"]: n for n in self.told}
        for client in self.clients.values():  # everyone can open everyone's
            found = self.missed("Priya", client)
            self.assertEqual({(m["summary"], *sorted(names[p["member_id"]] for p in m["points"])) for m in found["missed"]},
                             {("Papa bought tea for everyone", "Aarav", "Dadi"), ("Priya lost her red shoe", "Aarav", "Papa")})
            self.assertEqual(len(found["missed"]), 2)
            for m in found["missed"]:
                for p in m["points"]:
                    self.assertEqual(client.get(p["clip_url"]).headers["content-type"], "audio/mpeg")
        self.assertEqual([len(self.missed(n)["missed"]) for n in ("Dadi", "Papa", "Aarav")], [1, 1, 0])

    def test_only_the_host_starts_early_and_strangers_see_nothing(self):
        url = f"/api/conversations/{self.cid}"
        self.tell("Dadi")
        self.assertEqual(self.host.post(f"{url}/compare").status_code, 409)
        self.tell("Priya")
        self.assertEqual([self.clients["Dadi"].post(f"{url}/compare").status_code, phone().post(f"{url}/compare").status_code], [404, 404])
        self.host.post(f"{url}/compare").raise_for_status()
        self.assertEqual([m["summary"] for m in self.missed("Priya")["missed"]], ["Papa bought tea for everyone"])
        self.assertEqual(self.missed("Papa"), {"included": False, "missed": [], "different": []})  # not recorded: nothing is "missed"
        self.assertEqual(phone().get(f"{url}/missed/{member(self.host, self.cid, 'Priya')['id']}").status_code, 404)
        self.assertEqual(self.host.get(f"{url}/missed/someone-else").status_code, 404)
        self.tell("Papa")  # a late story is compared by itself
        self.assertEqual([m["summary"] for m in self.missed("Priya")["missed"]], ["Papa bought tea for everyone", "Priya lost her red shoe"])

    def test_recording_again_deleting_and_failing(self):
        self.tell(*self.told)
        self.told["Priya"] = ["Papa bought tea for everyone"]
        self.tell("Priya")
        self.assertEqual([m["summary"] for m in self.missed("Priya")["missed"]], ["The train stopped at night", "Priya lost her red shoe"])

        def broken(_):
            raise llm.NoAnswer("busy")
        self.compare = broken
        self.clients["Papa"].delete(f"/api/recordings/{member(self.host, self.cid, 'Papa')['recording']['id']}").raise_for_status()
        self.assertEqual(self.status(), "failed")  # the last good version still shows, without the deleted voice
        shoe = self.missed("Priya")["missed"][1]
        self.assertEqual([p["member_id"] for p in shoe["points"]], [member(self.host, self.cid, "Aarav")["id"]])
        self.compare = by_text
        self.host.post(f"/api/conversations/{self.cid}/compare").raise_for_status()
        self.assertEqual(self.status(), "ready")
        for name in ("Priya", "Dadi"):
            self.clients[name].delete(f"/api/recordings/{member(self.host, self.cid, name)['recording']['id']}")
        self.assertEqual((self.status(), self.missed("Aarav")["included"]), ("none", False))

    def test_an_older_comparison_is_made_again_once(self):
        self.tell(*self.told)
        with comparison.db.connect() as con:
            con.execute("UPDATE comparisons SET method = 1 WHERE conversation_id = ?", (self.cid,))
        comparison.resume_unfinished()
        self.assertEqual((self.calls, self.status()), (2, "ready"))
        comparison.resume_unfinished()
        self.assertEqual(self.calls, 2)

    def test_a_summary_never_repeats_a_deleted_story(self):
        self.compare = lambda points: [{"summary": "Papa's secret", "points": [p["id"] for p in points], "mentioned": [],
                                        "differences": [{"points": ["p1", "p4"], "note": "Papa's secret note"}]}]
        self.tell(*self.told)
        self.assertEqual(self.missed("Aarav")["different"][0]["note"], "Papa's secret note")
        self.compare = lambda _: 1 / 0
        self.clients["Papa"].delete(f"/api/recordings/{member(self.host, self.cid, 'Papa')['recording']['id']}")
        self.assertNotIn("secret", str([self.missed(n) for n in ("Aarav", "Dadi", "Priya")]))

    def test_a_story_that_changes_meanwhile_is_compared_again(self):
        def slow(points):
            if self.calls == 1:  # Dadi deletes her story while the AI is thinking
                with comparison.db.connect() as con:
                    con.execute("DELETE FROM recordings WHERE member_id = ?", (member(self.host, self.cid, "Dadi")["id"],))
            return by_text(points)
        self.compare = slow
        self.tell(*self.told)
        self.assertEqual((self.calls, self.status(), self.missed("Dadi")["included"]), (2, "ready", False))


class Moments(unittest.TestCase):
    """The rules around the AI's answer. No server and no AI."""
    points = [{"id": f"p{n}", "person": who, "name": who, "text": text, "place": place} for n, (who, text, place) in enumerate([
        ("Dadi", "It rained when the train stopped", 0), ("Dadi", "Papa bought tea", 0.5), ("Papa", "The train stopped, the sky was clear", 0),
        ("Priya", "I slept", 0.9)], 1)]

    def test_every_point_is_in_exactly_one_moment(self):
        found = moments.tidy({"moments": [
            {"point_ids": ["P1", "p3", "p99"], "summary": "Stop", "differences": [
                {"point_ids": ["p1", "p3"], "note": "Dadi is wrong about the rain."}, {"point_ids": ["p1"], "note": "Alone"}]},
            {"point_ids": ["p1", "p2"], "summary": "Tea", "differences": []}, {"point_ids": ["p99"], "summary": "?", "differences": []}]}, self.points)
        self.assertEqual([(m["summary"], m["points"]) for m in found], [("Stop", ["p1", "p3"]), ("Tea", ["p2"]), ("I slept", ["p4"])])
        self.assertEqual(found[0]["differences"], [{"points": ["p1", "p3"], "note": "Dadi and Papa tell this differently."}])

    def reading(self, *groups):
        return [{"summary": "+".join(g), "points": list(g), "differences": [{"points": list(g), "note": "n"}] if len(g) > 1 else []} for g in groups]

    def test_only_a_checked_match_joins_two_points(self):
        readings = [self.reading(["p1", "p3"], ["p2", "p4"]), self.reading(["p1", "p3"], ["p2"], ["p4"])]
        self.assertEqual(moments.matches(readings, self.points), [("p1", "p3"), ("p2", "p4")])
        for answer, differences in (("two versions", 1), ("same", 0)):
            found = moments.agree(readings, self.points, {("p1", "p3"): answer})
            self.assertEqual([(m["points"], len(m["differences"])) for m in found], [(["p1", "p3"], differences), (["p2"], 0), (["p4"], 0)])

    def test_two_points_of_one_person_never_become_one(self):
        # All of one person's lines about gaming in one moment were once hidden because one of them named a town.
        self.assertEqual(moments.matches([self.reading(["p1", "p2"], ["p3"], ["p4"])], self.points), [])
        found = moments.agree([self.reading(["p1", "p2", "p3"], ["p4"])], self.points, {("p1", "p3"): "same", ("p2", "p3"): "same"})
        self.assertEqual([(m["points"], m["mentioned"]) for m in found], [(["p1", "p3"], []), (["p2"], ["Papa"]), (["p4"], [])])

    def test_nothing_is_hidden_without_a_checked_match(self):
        def ask(client, system, user, schema, validate):
            keys = schema["required"]
            if system == prompts.MOMENTS_SYSTEM:
                return {"moments": [{"point_ids": ["p1", "p2", "p3", "p4"], "summary": "All", "differences": [{"point_ids": ["p1", "p4"], "note": "n"}]}]}
            if system == prompts.SECOND_LOOK_SYSTEM:  # claims to find everything
                return {k: {"point": schema["properties"][k]["properties"]["point"]["enum"][1], "answer": "known"} for k in keys}
            return {k: {"answer": self.answer} for k in keys}
        speakers = {p["id"]: p["person"] for p in self.points}
        with patch.object(llm, "ask", ask):
            self.answer = "different"
            found = moments.group(None, self.points)
            self.assertEqual([len(moments.missed_by(who, found, speakers)[0]) for who in ("Dadi", "Papa", "Priya")], [2, 3, 3])
            self.assertEqual([m["differences"] for m in found], [[]] * 4)
            self.answer = "same"
            found = moments.group(None, self.points)
            self.assertEqual([len(moments.missed_by(who, found, speakers)[0]) for who in ("Dadi", "Papa", "Priya")], [0, 0, 0])

    def test_opposite_versions_become_one_moment_told_differently(self):
        found = [{"summary": t, "points": [i], "differences": [], "mentioned": []} for t, i in (("Rain", "p1"), ("Tea", "p2"), ("Clear", "p3"))]
        moments._join_versions(found, [(found[2], "p1"), (found[0], "p3")], self.points)  # both people were asked
        self.assertEqual([(m["points"], [d["points"] for d in m["differences"]]) for m in found], [(["p1", "p3"], [["p1", "p3"]]), (["p2"], [])])
        self.assertNotIn(found[0]["summary"], ("Rain", "Clear"))

    def test_a_mention_in_passing_is_not_missed(self):
        found = [{"points": ["p1"], "differences": [], "mentioned": ["Papa"]}]
        speakers = {"p1": "Dadi"}
        self.assertEqual([len(moments.missed_by(p, found, speakers)[0]) for p in ("Dadi", "Papa", "Priya")], [0, 0, 1])


if __name__ == "__main__":
    unittest.main()

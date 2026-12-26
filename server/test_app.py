"""python -m unittest server.test_app   (from the project folder, with engine/.venv)"""
import os
import tempfile
import unittest

folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["YAADEIN_DATA"] = folder.name
os.environ.pop("PUBLIC_URL", None)

from fastapi.testclient import TestClient  # noqa: E402

from server import cards, comparison, db, scrapbook, translation  # noqa: E402
from server.app import app  # noqa: E402

cards.compose = lambda *_: None  # no test may ask the real Sarvam for a design; test_cards has its own stand-in
comparison.compare = lambda points: []  # nor for a comparison
comparison.study = lambda *_: (set(), [])
scrapbook.sort = lambda points: {ref: {"page": "memories", "drawings": []} for ref in points}  # nor for the pages of a scrapbook
translation.translate = lambda text, source, target: f"{target}: {text}"  # nor for a translation

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 100


def phone():
    """A new phone: it has its own cookies and knows nothing."""
    client = TestClient(app, base_url="http://localhost:8000")
    client.__enter__()
    return client


def host_with(*names, type="memory"):
    host = phone()
    host.post("/api/me", data={"name": "Aarav"}).raise_for_status()
    ids = [host.post("/api/people", data={"name": n}).json()["id"] for n in names]
    made = host.post("/api/conversations", json={
        "type": type, "title": "Our Shimla trip", "people": [{"id": i} for i in ids]})
    made.raise_for_status()
    body = made.json()
    return host, body["id"], {link["name"]: link for link in body["links"]}


def token(link):
    return link["url"].rsplit("/", 1)[1]


def join(link):
    client = phone()
    answer = client.post(f"/api/join/{token(link)}")
    answer.raise_for_status()
    return client


class Joining(unittest.TestCase):
    def test_three_phones_join_one_conversation(self):
        host, cid, links = host_with("Dadi", "Papa", "Priya")
        phones = {name: join(link) for name, link in links.items()}
        for name, client in phones.items():
            seen = client.get(f"/api/conversations/{cid}").json()
            me = next(m for m in seen["members"] if m["id"] == seen["me"])
            self.assertEqual(me["person"]["name"], name)
            self.assertFalse(seen["is_host"])
            self.assertEqual([m["person"]["name"] for m in seen["members"]], ["Aarav", "Dadi", "Papa", "Priya"])
            self.assertTrue(all(m["joined"] for m in seen["members"]))
            self.assertEqual([c["id"] for c in client.get("/api/conversations").json()], [cid])
        self.assertTrue(host.get(f"/api/conversations/{cid}").json()["is_host"])

    def test_any_number_of_people(self):
        _, _, links = host_with(*[f"Person {n}" for n in range(30)])
        self.assertEqual(len({link["url"] for link in links.values()}), 30)

    def test_not_joined_until_the_link_is_opened(self):
        host, cid, links = host_with("Dadi", "Papa")
        join(links["Dadi"])
        joined = {m["person"]["name"]: m["joined"] for m in host.get(f"/api/conversations/{cid}").json()["members"]}
        self.assertEqual(joined, {"Aarav": True, "Dadi": True, "Papa": False})

    def test_opening_a_link_twice_is_fine(self):
        _, cid, links = host_with("Dadi")
        client = join(links["Dadi"])
        client.post(f"/api/join/{token(links['Dadi'])}").raise_for_status()
        self.assertEqual(len(client.get("/api/conversations").json()), 1)

    def test_links_work_from_other_phones(self):
        _, _, links = host_with("Dadi")
        self.assertNotIn("localhost", links["Dadi"]["url"])

    def test_only_a_hash_of_the_link_is_stored(self):
        _, _, links = host_with("Dadi")
        with db.connect() as con:
            dump = "\n".join(con.iterdump())
        self.assertNotIn(token(links["Dadi"]), dump)

    def test_new_link_replaces_the_old_one_but_nobody_is_thrown_out(self):
        host, cid, links = host_with("Dadi")
        dadi = join(links["Dadi"])
        new = host.post(f"/api/members/{links['Dadi']['member_id']}/link").json()
        self.assertEqual(phone().post(f"/api/join/{token(links['Dadi'])}").status_code, 404)
        self.assertEqual(join(new).get(f"/api/conversations/{cid}").status_code, 200)
        self.assertEqual(dadi.get(f"/api/conversations/{cid}").status_code, 200)

    def test_host_opens_their_own_link_on_a_second_device(self):
        host, cid, _ = host_with("Dadi")
        me = host.get(f"/api/conversations/{cid}").json()["me"]
        second = join(host.post(f"/api/members/{me}/link").json())
        self.assertTrue(second.get(f"/api/conversations/{cid}").json()["is_host"])


class Access(unittest.TestCase):
    def test_strangers_get_not_found(self):
        _, cid, links = host_with("Dadi")
        other_host, _, _ = host_with("Someone")
        for client in (phone(), other_host):
            self.assertEqual(client.get(f"/api/conversations/{cid}").status_code, 404)
            self.assertEqual(client.post(f"/api/members/{links['Dadi']['member_id']}/link").status_code, 404)
        self.assertEqual(phone().post("/api/join/not-a-real-link").status_code, 404)
        self.assertEqual(phone().get("/api/conversations").json(), [])

    def test_members_cannot_act_as_host(self):
        _, cid, links = host_with("Dadi", "Papa")
        dadi = join(links["Dadi"])
        self.assertEqual(dadi.post(f"/api/members/{links['Papa']['member_id']}/link").status_code, 404)
        self.assertEqual(dadi.post(f"/api/conversations/{cid}/members", json={"id": "x"}).status_code, 404)

    def test_other_names_stay_with_the_host(self):
        host = phone()
        host.post("/api/me", data={"name": "Dadi"})
        papa = host.post("/api/people", data={"name": "Papa"}).json()["id"]
        made = host.post("/api/conversations", json={
            "type": "family", "title": "Home", "people": [{"id": papa, "other_names": ["Rajesh", " son ", ""]}]}).json()
        self.assertEqual(host.get("/api/people").json()[0]["other_names"], ["Rajesh", "son"])
        self.assertNotIn("Rajesh", join(made["links"][0]).get(f"/api/conversations/{made['id']}").text)

    def test_cannot_add_someone_elses_people(self):
        other, _, _ = host_with("Secret")
        theirs = other.get("/api/people").json()[0]["id"]
        host = phone()
        host.post("/api/me", data={"name": "A"})
        answer = host.post("/api/conversations", json={"type": "memory", "title": "T", "people": [{"id": theirs}]})
        self.assertEqual(answer.status_code, 422)

    def test_photos_only_for_people_who_share_a_conversation(self):
        host = phone()
        host.post("/api/me", data={"name": "A"})
        dadi = host.post("/api/people", data={"name": "Dadi"}, files={"photo": ("d.jpg", JPEG)}).json()
        made = host.post("/api/conversations", json={
            "type": "memory", "title": "T", "people": [{"id": dadi["id"]}]}).json()
        member = join(made["links"][0])
        self.assertEqual(member.get(dadi["photo_url"]).content, JPEG)
        self.assertEqual(phone().get(dadi["photo_url"]).status_code, 404)

    def test_only_real_jpegs(self):
        host = phone()
        bad = host.post("/api/me", data={"name": "A"}, files={"photo": ("x.jpg", b"<svg onload=alert(1)>")})
        self.assertEqual(bad.status_code, 422)


class Creating(unittest.TestCase):
    def test_add_a_person_later(self):
        host, cid, _ = host_with("Dadi")
        papa = host.post("/api/people", data={"name": "Papa"}).json()["id"]
        link = host.post(f"/api/conversations/{cid}/members", json={"id": papa}).json()
        self.assertEqual(join(link).get(f"/api/conversations/{cid}").status_code, 200)
        self.assertEqual(host.post(f"/api/conversations/{cid}/members", json={"id": papa}).status_code, 409)

    def test_a_work_board_needs_a_password(self):
        host = phone()
        host.post("/api/me", data={"name": "A"})
        p = host.post("/api/people", data={"name": "B"}).json()["id"]
        answer = host.post("/api/conversations", json={"type": "work", "title": "T", "people": [{"id": p}]})
        self.assertEqual(answer.status_code, 422)

    def test_needs_a_title_and_another_person(self):
        host = phone()
        host.post("/api/me", data={"name": "A"})
        p = host.post("/api/people", data={"name": "B"}).json()["id"]
        for body in ({"title": "  ", "people": [{"id": p}]}, {"title": "T", "people": []}):
            self.assertEqual(host.post("/api/conversations", json={"type": "memory", **body}).status_code, 422)

    def test_unknown_api_paths_are_not_pages(self):
        self.assertEqual(phone().get("/api/nothing").status_code, 404)


if __name__ == "__main__":
    unittest.main()

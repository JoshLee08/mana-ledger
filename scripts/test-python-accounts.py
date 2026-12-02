import re
import sys
import sqlite3
from werkzeug.security import generate_password_hash
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import create_app


class AccountsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.database = Path(folder.name) / "test.sqlite3"
        self.app = create_app(self.database, secure_cookie=False)
        self.client = self.app.test_client()
        self.headers = {"X-Mana-Ledger-Sync": "1"}
        self.snapshot = {
            "deck": "sample", "phase": 0,
            "walletHistory": [{"at": "2026-12-02T12:00:00.000Z", "rarity": "uncommon", "before": 0, "after": 3}],
            "decks": [{"id": "sample", "name": "Sample", "lists": ["Deck\n2 Arcane Signet"]}],
            "collection": {"arcane signet": 1}, "rarities": {"arcane signet": "uncommon"},
            "wallet": {"common": 0, "uncommon": 3, "rare": 0, "mythic": 0},
            "settings": {
                "mode": "deck", "goalRarity": "uncommon", "eligible": True, "goalCount": 13,
                "gold": 1000, "daily": 500, "free": 2, "cost": 1000, "uncommonTrack": 0,
                "rareTrack": 0, "rareCycle": 0, "goldenTrack": 0,
            },
            "panels": {},
        }

    def csrf(self, client, path="/account"):
        return re.search(r'name="csrf" value="([^"]+)"', client.get(path).text)[1]

    def authenticate(self, client, username, register=False):
        path = "/account?mode=register" if register else "/account"
        response = client.post(path, data={
            "csrf": self.csrf(client, path), "email": username + "@example.com" if "@" not in username else username, "password": "example-test-password"
        })
        self.assertEqual(response.status_code, 302)
        return client.get("/api/account").json

    def test_save_reload_restart_and_isolation(self):
        self.assertEqual(self.client.get("/api/account").status_code, 401)
        first = self.authenticate(self.client, "first", register=True)
        body = {"accountId": first["account"]["id"], "progress": self.snapshot, "revision": 0}
        self.assertEqual(self.client.put("/api/account", json=body, headers=self.headers).json, {"revision": 1})
        stale = self.client.put("/api/account", json=body, headers=self.headers)
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json["progress"], self.snapshot)
        second_client = self.app.test_client()
        second = self.authenticate(second_client, "second", register=True)
        self.assertIsNone(second["progress"])
        self.assertEqual(second_client.put("/api/account", json=body, headers=self.headers).status_code, 403)
        restarted = create_app(self.database, secure_cookie=False).test_client()
        self.assertEqual(self.authenticate(restarted, "first")["progress"], self.snapshot)

    def test_email_validation_and_duplicates(self):
        path = "/account?mode=register"
        for email, password in [("bad-email", "example-test-password"), ("a@example.com", "short")]:
            response = self.client.post(path, data={"csrf": self.csrf(self.client, path), "email": email, "password": password})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(self.client.get("/api/account").status_code, 401)
        first = self.authenticate(self.client, "Mixed.Case@Example.com", register=True)
        self.assertEqual(first["account"]["email"], "mixed.case@example.com")
        other = self.app.test_client()
        response = other.post(path, data={"csrf": self.csrf(other, path), "email": "MIXED.CASE@example.com", "password": "example-test-password"})
        self.assertIn("already in use", response.text)
        self.assertEqual(other.get("/api/account").status_code, 401)
        self.assertEqual(self.authenticate(other, "MIXED.CASE@EXAMPLE.COM")["account"], first["account"])

    def test_session_survives_server_restart(self):
        first = self.authenticate(self.client, "first", register=True)
        body = {"accountId": first["account"]["id"], "progress": self.snapshot, "revision": 0}
        self.client.put("/api/account", json=body, headers=self.headers)
        cookie = self.client.get_cookie("session")
        self.assertIsNotNone(cookie.expires)
        restarted = create_app(self.database, secure_cookie=False).test_client()
        restarted.set_cookie("session", cookie.value)
        self.assertEqual(restarted.get("/api/account").json["progress"], self.snapshot)

    def test_legacy_database_and_add_email(self):
        legacy = self.database.parent / "legacy.sqlite3"
        with sqlite3.connect(legacy) as db:
            db.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL)")
            db.execute("INSERT INTO users VALUES (1, 'original', ?)", (generate_password_hash("example-test-password"),))
        client = create_app(legacy, secure_cookie=False).test_client()
        response = client.post("/account", data={"csrf": self.csrf(client), "email": "original", "password": "example-test-password"})
        self.assertEqual(response.status_code, 302)
        original = client.get("/api/account").json["account"]["id"]
        response = client.post("/account", data={"csrf": self.csrf(client), "email": "owner@example.com", "password": "example-test-password"})
        self.assertEqual(response.status_code, 302)
        client.post("/account/sign-out", data={"csrf": self.csrf(client)})
        self.assertEqual(self.authenticate(client, "owner@example.com")["account"]["id"], original)

    def test_invalid_requests_and_sign_out(self):
        first = self.authenticate(self.client, "first", register=True)
        body = {"accountId": first["account"]["id"], "progress": self.snapshot, "revision": 0}
        self.assertEqual(self.client.put("/api/account", json=body).status_code, 403)
        self.assertEqual(self.client.put("/api/account", json={**body, "progress": {}}, headers=self.headers).status_code, 400)
        malformed = {**self.snapshot, "walletHistory": [{"rarity": "invalid"}]}
        self.assertEqual(self.client.put("/api/account", json={**body, "progress": malformed}, headers=self.headers).status_code, 400)
        self.assertEqual(self.client.post("/account/sign-out").status_code, 403)
        self.assertEqual(self.client.post("/account/sign-out", data={"csrf": self.csrf(self.client)}).status_code, 302)
        self.assertEqual(self.client.get("/api/account").status_code, 401)
        self.assertEqual(self.client.get("/server.py").status_code, 404)
        self.assertIn('content="python"', self.client.get("/").text)


if __name__ == "__main__":
    unittest.main()

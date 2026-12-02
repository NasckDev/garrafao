from typing import Any

import pytest

from app import polls, security
from app.security import EdgeGuard, client_key, origin_allowed
from tests.support import Api, MemoryStore, open_api

PREGAME = "401909317"
DEVICE = "6f1c1e9a-1d2b-4c3d-8e4f-5a6b7c8d9e0f"
BALLOT = {"side": "home", "device": DEVICE}


def post(api: Api, headers: dict[str, str], **kwargs: Any) -> Any:
    return api.http.post(f"/api/v1/polls/{PREGAME}", headers=headers, **kwargs)


class TestOrigin:
    @pytest.mark.parametrize(
        "headers",
        [
            {},
            {"Origin": "https://evil.test"},
            {"Origin": "https://garrafao-app.vercel.app.evil.test"},
            {"Origin": "https://garrafao-x-other-projects.vercel.app"},
            {"Origin": "null"},
            {"Sec-Fetch-Site": "cross-site"},
            {"Sec-Fetch-Site": "same-site"},
        ],
    )
    def test_write_from_another_origin_is_403(self, headers: dict[str, str]) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = post(api, headers, json=BALLOT)
            assert res.status_code == 403
            assert res.json() == {"error": "Origem não permitida."}
            assert res.headers["cache-control"] == "no-store"
            assert api.origin.calls == []
        assert memory.votes == {}

    @pytest.mark.parametrize(
        "headers",
        [
            {"Origin": "https://garrafao-app.vercel.app"},
            {"Origin": "https://garrafao-git-feat-v2-nasckdevs-projects.vercel.app"},
            {"Origin": "http://localhost:3000"},
            {"Sec-Fetch-Site": "same-origin"},
        ],
    )
    def test_own_site_can_write(self, headers: dict[str, str]) -> None:
        with open_api(store=MemoryStore()) as api:
            assert post(api, headers, json=BALLOT).status_code == 200

    def test_localhost_is_refused_on_vercel(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("VERCEL_ENV", "production")
        assert not origin_allowed({"origin": "http://localhost:3000"})
        assert origin_allowed({"origin": "https://garrafao-app.vercel.app"})
        monkeypatch.setenv("VERCEL_ENV", "preview")
        assert not origin_allowed({"origin": "http://127.0.0.1:8000"})

    def test_reads_do_not_need_origin(self, api: Api) -> None:
        assert api.get(f"/api/v1/polls/{PREGAME}").status_code == 200


class TestBody:
    SITE = {"Origin": "https://garrafao-app.vercel.app"}

    @pytest.mark.parametrize(
        "content_type", ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", ""]
    )
    def test_only_json_is_accepted(self, content_type: str) -> None:
        with open_api(store=MemoryStore()) as api:
            headers = {**self.SITE, "Content-Type": content_type}
            res = post(api, headers, content=b'{"side":"home","device":"' + DEVICE.encode() + b'"}')
            assert res.status_code == 415
            assert res.json() == {"error": "Envie o corpo como application/json."}

    def test_json_with_charset_is_accepted(self) -> None:
        with open_api(store=MemoryStore()) as api:
            headers = {**self.SITE, "Content-Type": "application/json; charset=utf-8"}
            content = b'{"side":"home","device":"' + DEVICE.encode() + b'"}'
            assert post(api, headers, content=content).status_code == 200

    def test_body_over_1kb_is_413(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            res = post(api, self.SITE, json={**BALLOT, "pad": "x" * 2000})
            assert res.status_code == 413
            assert res.json() == {"error": "Corpo grande demais."}
        assert memory.votes == {}

    async def test_streamed_body_over_1kb_is_cut_even_without_content_length(self) -> None:
        reached: list[bool] = []

        async def app(scope: Any, receive: Any, send: Any) -> None:
            reached.append(True)

        chunks = [{"type": "http.request", "body": b"x" * 600, "more_body": True}] * 3
        sent: list[dict[str, Any]] = []

        async def receive() -> dict[str, Any]:
            return chunks.pop(0)

        async def send(message: dict[str, Any]) -> None:
            sent.append(message)

        scope = {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/polls/1",
            "query_string": b"",
            "client": ("10.0.0.1", 1),
            "headers": [(b"origin", b"https://garrafao-app.vercel.app"), (b"content-type", b"application/json")],
        }
        await EdgeGuard(app)(scope, receive, send)
        assert reached == []
        assert sent[0]["status"] == 413


class TestRequestLimits:
    def test_query_string_over_1kb_is_414(self, api: Api) -> None:
        res = api.get("/api/v1/search?q=" + "a" * 1100)
        assert res.status_code == 414
        assert api.origin.calls == []

    def test_requests_per_client_are_limited_with_retry_after(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(security, "REQUESTS_PER_WINDOW", 3)
        with open_api() as api:
            statuses = [api.get("/api/v1/standings").status_code for _ in range(4)]
            res = api.get("/api/v1/teams")
        assert statuses == [200, 200, 200, 429]
        assert res.status_code == 429
        assert 1 <= int(res.headers["retry-after"]) <= 60
        assert res.json() == {"error": "Muitas requisições. Tente de novo em instantes."}

    def test_client_key_is_an_hmac_not_the_ip(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("VERCEL", "1")

        def scope(ip: str) -> dict[str, Any]:
            return {"headers": [(b"x-real-ip", ip.encode())], "client": ("10.0.0.9", 1)}

        a, b = client_key(scope("203.0.113.7")), client_key(scope("203.0.113.8"))
        assert a != b and len(a) == 32
        assert "203" not in a and client_key(scope("203.0.113.7")) == a

    def test_forwarded_headers_are_ignored_outside_vercel(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.delenv("VERCEL", raising=False)
        spoofed = {"headers": [(b"x-forwarded-for", b"1.2.3.4")], "client": ("10.0.0.9", 1)}
        assert client_key(spoofed) == client_key({"headers": [], "client": ("10.0.0.9", 1)})

    def test_vote_limits_are_named_constants(self) -> None:
        assert polls.VOTES_PER_DEVICE == (1, 2)
        assert polls.VOTES_PER_CLIENT == (20, 60)


class TestHeaders:
    @pytest.mark.parametrize(
        "path", ["/api/v1/standings", "/api/v1/nada", "/api/v1/seasons/1990", "/api/v1/players/1/x", "/api/v1/docs"]
    )
    def test_security_headers_on_every_response(self, api: Api, path: str) -> None:
        res = api.get(path)
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["x-frame-options"] == "DENY"
        assert res.headers["referrer-policy"] == "no-referrer"

    def test_json_responses_forbid_active_content(self, api: Api) -> None:
        csp = api.get("/api/v1/standings").headers["content-security-policy"]
        assert csp == "default-src 'none'; frame-ancestors 'none'"
        assert "content-security-policy" not in api.get("/api/v1/docs").headers

    def test_errors_are_never_cached_except_the_v1_not_found(self, api: Api) -> None:
        assert api.get("/api/v1/seasons/1990").headers["cache-control"] == "no-store"
        assert api.get("/api/v1/nada").headers["cache-control"] == "no-store"


class TestMaliciousInput:
    @pytest.mark.parametrize(
        ("path", "status"),
        [
            ("/api/v1/players/..%2F..%2Fetc%2Fpasswd", 404),
            ("/api/v1/players/1%00", 400),
            ("/api/v1/players/%2e%2e", 400),
            ("/api/v1/games/1%27%20OR%20%271%27%3D%271", 400),
            ("/api/v1/games/1;DROP%20TABLE%20x", 400),
            ("/api/v1/teams/25%2F..%2F1/roster", 404),
            ("/api/v1/scoreboard?date=20261124%00", 400),
            ("/api/v1/scoreboard?date=20261124&date=..%2F", 200),
            ("/api/v1/search?q=%27%20OR%201%3D1--", 400),
            ("/api/v1/search?q=curry%00", 400),
            ("/api/v1/search?q=http%3A%2F%2Fevil.test", 400),
            ("/api/v1/players?ids=1,..%2F2", 400),
            ("/api/v1/seasons/2027%0d%0aX-Injected:1", 400),
            ("/api/v1/standings?__proto__=1", 400),
        ],
    )
    def test_malicious_ids_never_reach_the_origin(self, api: Api, path: str, status: int) -> None:
        res = api.get(path)
        assert res.status_code == status
        assert "x-injected" not in res.headers
        if status != 200:
            assert all("evil" not in url and ".." not in url for url in api.origin.calls)
            assert api.origin.calls == []


class TestUnexpectedErrors:
    def test_unhandled_error_is_generic_500_and_logged_without_detail(self, monkeypatch: pytest.MonkeyPatch) -> None:
        def explode(raw: Any) -> Any:
            raise RuntimeError("select * from garrafao.poll_votes -- https://site.api.espn.com")

        monkeypatch.setattr(polls, "normalize_summary", explode)
        with open_api(store=MemoryStore()) as api:
            res = api.http.post(
                f"/api/v1/polls/{PREGAME}", json=BALLOT, headers={"Origin": "https://garrafao-app.vercel.app"}
            )
            assert res.status_code == 500
            assert res.json() == {"error": "Erro interno. Tente de novo em instantes."}
            assert "select" not in res.text and "espn" not in res.text
            assert res.headers["cache-control"] == "no-store"
            assert api.logs == [f"[api/v1] unhandled RuntimeError on POST /api/v1/polls/{PREGAME}"]

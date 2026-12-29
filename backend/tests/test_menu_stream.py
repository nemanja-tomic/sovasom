"""The menu stream endpoint, driven as an ASGI app: TestClient buffers streamed responses."""

import asyncio

import pytest
from conftest import sign_in
from sqlalchemy import update
from test_colleagues import create_colleague

from office.accounts.models import Membership

EVENTS = "/api/office/menus/events"


class MenuStream:
    """One open request screen: runs the app until it is cancelled."""

    def __init__(self, client):
        self.first_menu = asyncio.Event()
        self.requested = False
        self.cookies = "; ".join(f"{name}={value}" for name, value in client.cookies.items())
        self.task = asyncio.create_task(client.app(self.scope(), self.receive, self.send))

    def scope(self):
        return {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.4"},
            "http_version": "1.1",
            "method": "GET",
            "scheme": "https",
            "path": EVENTS,
            "raw_path": EVENTS.encode(),
            "root_path": "",
            "query_string": b"",
            "headers": [(b"host", b"testserver"), (b"cookie", self.cookies.encode())],
            "client": ("127.0.0.1", 50000),
            "server": ("testserver", 443),
        }

    async def receive(self):
        if not self.requested:
            self.requested = True
            return {"type": "http.request", "body": b"", "more_body": False}
        # The screen stays open.
        return await asyncio.Future()

    async def send(self, message):
        if b"event: menu" in message.get("body", b""):
            self.first_menu.set()


def test_open_menu_streams_hold_no_database_connection_between_checks(office):
    client, _, sessions = office
    sign_in(client)
    pool = sessions.kw["bind"].pool

    async def scenario():
        streams = [MenuStream(client) for _ in range(10)]
        try:
            async with asyncio.timeout(10):
                await asyncio.gather(*(stream.first_menu.wait() for stream in streams))
            # Each stream borrows a connection for a moment once a second, so look between checks.
            fewest = pool.checkedout()
            for _ in range(300):
                if fewest == 0:
                    break
                await asyncio.sleep(0.01)
                fewest = min(fewest, pool.checkedout())
            assert not any(stream.task.done() for stream in streams)
            return fewest
        finally:
            for stream in streams:
                stream.task.cancel()
            await asyncio.gather(*(stream.task for stream in streams), return_exceptions=True)

    assert asyncio.run(scenario()) == 0


@pytest.mark.parametrize(
    ("visitor", "status"),
    [("signed out", 401), ("without office access", 403), ("with a temporary password", 403)],
)
def test_visitor_without_office_access_is_rejected_before_a_stream_starts(office, visitor, status):
    client, _, sessions = office
    if visitor != "signed out":
        token = sign_in(client).json()["csrf_token"]
    if visitor == "without office access":
        with sessions.begin() as db:
            db.execute(update(Membership).values(active=False))
    elif visitor == "with a temporary password":
        temporary = create_colleague(client, token).json()["temporary_password"]
        assert sign_in(client, temporary, "new@example.com").status_code == 200
    response = client.get(EVENTS)
    assert response.status_code == status
    assert response.headers["content-type"] == "application/json"

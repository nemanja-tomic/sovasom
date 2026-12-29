"""Many requests at once must not leave threads and connections waiting for each other."""

import asyncio

import httpx
import pytest
from conftest import PUBLIC_ORIGIN, sign_in
from test_menu_stream import MenuStream

from office.dependencies import MAX_REQUEST_SESSIONS

# More than the 40 worker threads and 15 database connections together.
REQUESTS = 60


@pytest.mark.parametrize("screens", [0, 60], ids=["alone", "while-menu-streams-open"])
def test_simultaneous_requests_are_all_answered(office, screens):
    client, _, sessions = office
    sign_in(client)
    pool = sessions.kw["bind"].pool

    async def scenario():
        streams = []
        transport = httpx.ASGITransport(app=client.app)
        try:
            async with (
                asyncio.timeout(10),
                httpx.AsyncClient(
                    transport=transport, base_url=PUBLIC_ORIGIN, cookies=client.cookies
                ) as browser,
                asyncio.TaskGroup() as group,
            ):
                requests = [
                    group.create_task(browser.get("/api/office/menus")) for _ in range(REQUESTS)
                ]
                # The worst moment for a stream to need a connection: requests hold all they can.
                while pool.checkedout() < MAX_REQUEST_SESSIONS:
                    await asyncio.sleep(0)
                streams += [MenuStream(client) for _ in range(screens)]
                await asyncio.gather(*(stream.first_menu.wait() for stream in streams))
            return [request.result().status_code for request in requests]
        finally:
            for stream in streams:
                stream.task.cancel()
            await asyncio.gather(*(stream.task for stream in streams), return_exceptions=True)

    assert asyncio.run(scenario()) == [200] * REQUESTS

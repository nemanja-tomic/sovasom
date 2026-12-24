from uuid import UUID

import pytest
from test_requests import prepare
from test_run_lifecycle import headers_for

from office.accounts.models import Grant

pytest_plugins = ["test_run_lifecycle"]


@pytest.mark.parametrize("ending", ["collect", "cancel"])
def test_terminal_history_is_admin_only_and_known_links_keep_only_own_outcomes(
    office, colleague, ending
):
    admin, _, headers, item, request_path = prepare(office)
    path = request_path.removesuffix("/request")
    for client, note in [(admin, "Private administrator note"), (colleague, "My own note")]:
        response = client.post(
            request_path,
            headers=headers_for(client),
            json={
                "lines": [
                    {"item_id": item["id"], "quantity": 2, "coffee_choice": "blend", "note": note}
                ]
            },
        )
        assert response.status_code == 201
    run = admin.get("/api/office/runs/active").json()
    run = admin.post(f"{path}/close", headers=headers, json={"revision": run["revision"]}).json()
    own_request = colleague.get(request_path).json()
    run = admin.put(
        f"{path}/requests/{own_request['id']}/lines/{own_request['lines'][0]['id']}/unavailable",
        headers=headers,
        json={"revision": run["revision"], "quantity": 1},
    ).json()
    assert (
        admin.post(
            f"{path}/{ending}", headers=headers, json={"revision": run["revision"]}
        ).status_code
        == 200
    )
    assert colleague.get("/api/office/runs/history").status_code == 403
    own = colleague.get(path).json()
    assert own["shopping"] is None
    assert len(own["requests"]) == 1
    assert own["requests"][0]["lines"][0]["note"] == "My own note"
    assert own["requests"][0]["lines"][0]["unavailable_quantity"] == 1
    assert "Private administrator note" not in str(own)
    assert "Private administrator note" not in str(colleague.get(request_path).json())
    assert len(admin.get(path).json()["requests"]) == 2
    assert admin.get("/api/office/runs/history").status_code == 200
    account_id = admin.get("/api/auth/session").json()["account"]["id"]
    with office[2].begin() as db:
        db.delete(db.get(Grant, (UUID(account_id), "administrator")))
    former_runner = admin.get(path).json()
    assert former_runner["shopping"] is None
    assert len(former_runner["requests"]) == 1
    assert "My own note" not in str(former_runner)


def test_known_ended_link_without_own_request_has_empty_outcomes(office, colleague):
    admin, _, headers, item, request_path = prepare(office)
    run = admin.get("/api/office/runs/active").json()
    path = request_path.removesuffix("/request")
    admin.post(
        request_path,
        headers=headers,
        json={
            "lines": [
                {
                    "item_id": item["id"],
                    "quantity": 1,
                    "coffee_choice": "blend",
                    "note": "Private note",
                }
            ]
        },
    )
    assert (
        admin.post(
            f"{path}/cancel", headers=headers, json={"revision": run["revision"]}
        ).status_code
        == 200
    )
    detail = colleague.get(path).json()
    assert detail["requests"] == []
    assert detail["shopping"] is None
    assert "Private note" not in str(detail)

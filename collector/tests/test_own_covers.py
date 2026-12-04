import httpx

from gachacheck_collector import own_covers

BASE = "https://ik.imagekit.io/wyokynuaq4/Covers"


def client_with(files: set[str]) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "HEAD"
        if str(request.url) in files:
            return httpx.Response(200, headers={"content-type": "image/jpeg"})
        return httpx.Response(404, headers={"content-type": "text/html"})

    return httpx.Client(transport=httpx.MockTransport(handler))


def payload(*observations: dict) -> dict:
    return {"articles": [{"observations": list(observations)}]}


def test_event_names_are_listed_once_and_only_for_events():
    p = payload(
        {"kind": "event", "name": "Lollo Campaign: Groundwork"},
        {"kind": "web_event", "name": "Dreamfield Odyssey"},
        {"kind": "endgame_cycle", "name": "Tower of Adversity"},
        {"kind": "event", "name": "lollo campaign groundwork"},
        {"kind": "event", "name": "  "},
    )
    assert own_covers.event_names(p) == ["Lollo Campaign: Groundwork", "Dreamfield Odyssey"]


def test_finds_covers_by_event_name_in_the_games_folder():
    files = {f"{BASE}/wuwa/lollo-campaign-groundwork.png", f"{BASE}/nte/dreamfield-odyssey.jpg"}
    found = own_covers.find("wuwa", ["Lollo Campaign: Groundwork", "Dreamfield Odyssey"], client_with(files))
    assert found == [{"name": "Lollo Campaign: Groundwork", "image_url": f"{BASE}/wuwa/lollo-campaign-groundwork.png"}]


def test_a_page_that_is_not_a_picture_does_not_count():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "text/html"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    assert own_covers.find("wuwa", ["Gifts of Bygone Dreams"], client) == []

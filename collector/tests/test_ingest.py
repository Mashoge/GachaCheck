"""Tests for sending to the ingest function (the network is replaced by a stand-in)."""

import json

import httpx
import pytest

from gachacheck_collector import __main__ as cli
from gachacheck_collector.ingest import IngestError, report_run, send

URL = "https://example.supabase.co/functions/v1/ingest"


def client_answering(status: int, body: dict, seen: list):
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(status, json=body)

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_send_posts_the_payload_with_the_secret_header():
    seen = []
    with client_answering(200, {"counts": {"created": 1}, "dry_run": False}, seen) as client:
        reply = send({"source": "x"}, URL, "s3cret", client=client)
    request = seen[0]
    assert reply["counts"] == {"created": 1}
    assert request.method == "POST"
    assert request.headers["x-ingest-secret"] == "s3cret"
    assert json.loads(request.content) == {"source": "x"}
    assert "dry" not in request.url.params


def test_dry_run_adds_the_flag():
    seen = []
    with client_answering(200, {"counts": {}, "dry_run": True}, seen) as client:
        send({}, URL, "s3cret", dry_run=True, client=client)
    assert seen[0].url.params["dry"] == "1"


def test_a_rejected_payload_raises_with_the_details_and_request_id():
    seen = []
    body = {"error": "Payload rejected; nothing was saved", "details": ["articles[0].title: required"], "request_id": "abc-123"}
    with client_answering(400, body, seen) as client:
        with pytest.raises(IngestError) as err:
            send({}, URL, "s3cret", client=client)
    message = str(err.value)
    assert "400" in message and "articles[0].title: required" in message and "abc-123" in message


def test_the_secret_never_appears_in_an_error():
    seen = []
    with client_answering(401, {"error": "Not allowed", "request_id": "r1"}, seen) as client:
        with pytest.raises(IngestError) as err:
            send({}, URL, "s3cret-value", client=client)
    assert "s3cret-value" not in str(err.value)


def test_printing_works_whatever_the_console_encoding(monkeypatch, capsys):
    """Piped output on Windows is cp1252; the official pages use characters it cannot hold."""
    import io
    import sys

    from gachacheck_collector import __main__ as cli
    from gachacheck_collector.models import Article

    narrow = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")
    monkeypatch.setattr(sys, "stdout", narrow)
    monkeypatch.setattr(cli.ADAPTERS["nte"], "collect", lambda: [Article(external_id="1", title="Ver. 1.4 「Test」 Patch Notes ✦")])
    assert cli.main(["nte", "--print"]) == 0
    narrow.flush()
    assert "「Test」".encode("utf-8") in narrow.buffer.getvalue()


# ---------- G2-7: run reports ----------

def test_a_run_report_says_how_the_run_went():
    seen = []
    with client_answering(200, {"saved": True}, seen) as client:
        assert report_run(URL, "s3cret", "wuwa", False, None, "x" * 400, client=client) is True
    request = seen[0]
    assert request.url.params["report"] == "1"
    assert request.headers["x-ingest-secret"] == "s3cret"
    assert json.loads(request.content) == {"source": "wuwa", "ok": False, "found": None, "note": "x" * 300}


def test_a_report_that_cannot_be_sent_never_raises():
    def handler(request):
        raise httpx.ConnectError("down")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert report_run(URL, "s3cret", "wuwa", True, 3, client=client) is False
    with client_answering(500, {"error": "no"}, []) as client:
        assert report_run(URL, "s3cret", "wuwa", True, 3, client=client) is False


@pytest.fixture
def reports(monkeypatch):
    sent = []
    monkeypatch.setenv("INGEST_URL", URL)
    monkeypatch.setenv("INGEST_SECRET", "s3cret")
    monkeypatch.setattr(cli, "report_run", lambda url, secret, game, ok, found, note=None: sent.append((game, ok, found, note)) or True)
    return sent


def test_a_source_that_cannot_be_read_is_reported_as_failed(monkeypatch, reports):
    def broken():
        raise ValueError("The article index is not a list")

    monkeypatch.setattr(cli.wuwa, "collect", broken)
    assert cli.main(["wuwa"]) == 1
    assert reports == [("wuwa", False, None, "Could not read the source: The article index is not a list")]


def test_nothing_current_to_read_is_reported_as_fine_with_nothing_found(monkeypatch, reports):
    monkeypatch.setattr(cli.nte, "collect", lambda: [])
    assert cli.main(["nte"]) == 0
    assert reports == [("nte", True, None, None)]


def test_print_and_dry_runs_send_no_report(monkeypatch, reports):
    monkeypatch.setattr(cli.nte, "collect", lambda: [])
    cli.main(["nte", "--print"])
    cli.main(["nte", "--dry-run"])
    assert reports == []

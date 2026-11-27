"""Verify DSH WebUI admission and its preinstalled market in an isolated container."""

import json
from pathlib import Path
import socket
from urllib.parse import urlsplit, urlunsplit

from playwright.sync_api import Error, sync_playwright


launch = urlsplit(Path("/workspace/.runtime/dsh/launch-url").read_text().strip())
interface = socket.gethostbyname(socket.gethostname()) + ":3080"
origin = f"http://{interface}"
target = urlunsplit(("http", interface, "/", launch.query, ""))
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
    context = browser.new_context()
    page = context.new_page()
    assert page.request.get(origin, timeout=5000).status == 401
    portal = "https://console.example.test/"
    context.route(portal, lambda route: route.fulfill(
        content_type="text/html", body='<a id="launch">Open DSH</a>',
    ))
    page.goto(portal, wait_until="domcontentloaded", timeout=5000)
    page.locator("#launch").evaluate("(link, url) => link.href = url", target)
    try:
        page.locator("#launch").click(timeout=5000)
        page.wait_for_function("document.title.includes('DeepSeek Harness')", timeout=15000)
    except Error:
        raise AssertionError("Could not open the authenticated WebUI") from None
    assert page.url == f"{origin}/"
    assert page.reload(wait_until="domcontentloaded", timeout=8000).status == 200
    market = page.request.get(f"{origin}/dsh-market/status", timeout=8000)
    assert market.status == 200, f"market returned HTTP {market.status}"
    assert isinstance(market.json(), dict)
    browser.close()
print(json.dumps({"web_ui": True, "launch_auth": True, "market_status": 200}))

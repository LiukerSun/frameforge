"""Run against the local server, or set FRAMEFORGE_TEST_URL to check a release."""
import io
import os
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

site = os.getenv("FRAMEFORGE_TEST_URL", "http://127.0.0.1:4173/").rstrip("/") + "/#image"
fixture = (Path(__file__).parent / "fixtures/colors.heic").read_bytes()

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(accept_downloads=True)
    page = ctx.new_page()
    page.goto(site)
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=120000)
    for fmt, expected in [("jpg", "JPEG"), ("png", "PNG"), ("webp", "WEBP")]:
        if fmt == "png":
            ctx.set_offline(True)
            page.reload()
        limited = fmt == "webp"
        page.locator("label.mode").nth(0 if limited else 1).click()
        page.locator("#format").select_option(fmt)
        if limited:
            page.locator("#limit-mb").fill("0.0008")
        with page.expect_file_chooser() as chooser:
            page.locator("#pick").click()
        chooser.value.set_files({"name": "colors.HEIF", "mimeType": "", "buffer": fixture})
        page.locator("#run").click()
        page.wait_for_selector(".job.done, .job.failed")
        assert page.locator(".job.done").count() == 1, page.locator(".job-message").inner_text()
        with page.expect_download() as result:
            page.locator(".job a[download]").click()
        raw = Path(result.value.path()).read_bytes()
        with Image.open(io.BytesIO(raw)) as img:
            assert img.format == expected
            if limited:
                assert len(raw) < 800
            else:
                assert img.size == (192, 128), "Wrong primary image"
            rgb = img.convert("RGB")
            assert rgb.getpixel((img.width // 4, img.height // 2))[0] > 180
            assert rgb.getpixel((img.width * 3 // 4, img.height // 2))[2] > 180
        page.locator("#clear").click()
        print(expected, len(raw), "bytes; verified color and primary image")
    accept = page.locator("#files").get_attribute("accept").split(",")
    assert ".heic" in accept and ".heif" in accept
    browser.close()

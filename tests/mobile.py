"""Touch layout, shared settings and download regression. Set FRAMEFORGE_TEST_URL to test production."""
import os
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

site = os.getenv("FRAMEFORGE_TEST_URL", "http://127.0.0.1:4173/").rstrip("/") + "/"
engine = os.getenv("FRAMEFORGE_TEST_ENGINE", "chromium")
fixture = Path(__file__).parent / "fixtures/colors.heic"
screens = Path(tempfile.mkdtemp(prefix="frameforge-phone-"))

with sync_playwright() as pw:
    options = {"channel": "chrome"} if engine == "chromium" else {}
    browser = getattr(pw, engine).launch(headless=True, **options)
    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(site + "#image")
    edit = page.locator("#edit-settings")
    sheet = page.locator("#settings-sheet")
    expect(edit).to_be_in_viewport()
    expect(page.locator("#pick")).to_be_in_viewport()
    expect(page.locator("#run")).to_be_disabled()
    expect(page.locator("#settings-summary")).to_contain_text("JPEG")
    page.screenshot(path=str(screens / "home.png"))
    edit.tap()
    expect(sheet).to_be_visible()
    page.locator("#limit-mb").fill("0")
    page.locator("#sheet-done").tap()
    expect(sheet).to_be_visible()
    page.locator("#limit-mb").fill("0.015")
    page.screenshot(path=str(screens / "sheet.png"))
    page.locator("#sheet-done").tap()
    expect(edit).to_contain_text("0.015 MB")
    with page.expect_file_chooser() as pick:
        page.locator("#pick").tap()
    pick.value.set_files(str(fixture))
    expect(page.locator("#run")).to_be_enabled()
    page.locator("#run").tap()
    download = page.locator("#dock-download")
    expect(download).to_be_in_viewport()
    with page.expect_download() as result:
        download.tap()
    assert result.value.suggested_filename.endswith(".jpg")
    raw = Path(result.value.path()).read_bytes()
    assert raw.startswith(bytes.fromhex("ffd8ff")) and len(raw) < 15000
    page.screenshot(path=str(screens / "result.png"))
    for width, height in [(320, 568), (375, 667), (430, 932), (844, 390)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(edit).to_be_in_viewport()
        expect(download).to_be_in_viewport()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert edit.bounding_box()["height"] >= 44
    edit.tap()
    expect(sheet).to_be_visible()
    page.set_viewport_size({"width": 1280, "height": 800})
    expect(sheet).not_to_be_visible()
    expect(page.locator(".settings-body #format")).to_be_visible()
    expect(page.locator(".settings-body #limit-mb")).to_have_value("0.015")
    expect(page.locator(".job.done a[download]")).to_be_visible()
    expect(edit).not_to_be_visible()

    page.set_viewport_size({"width": 390, "height": 844})
    for kind, filename in [("video", "color-bars.mp4"), ("audio", "tone.wav")]:
        page.locator('[data-kind="' + kind + '"]').tap()
        edit.tap()
        expect(page.locator("#sheet-fields #format")).to_be_visible()
        page.locator("#sheet-done").tap()
        page.locator("#files").set_input_files(fixture.with_name(filename))
        page.locator("#run").tap()
        expect(download).to_be_visible(timeout=60000)
    page.locator("#files").set_input_files(fixture.with_name("tone.wav"))
    page.locator("#run").tap()
    expect(page.locator("#dock-queue")).to_be_visible(timeout=60000)
    page.locator("#dock-queue").tap()
    expect(page.locator("#queue-title")).to_be_in_viewport()
    assert page.locator(".job.done").count() == 2 and not errors, errors
    browser.close()
print(engine, "mobile picker, settings, HEIC download, all workspaces, batch results, rotation and desktop restore passed.")
print("Screens:", screens)

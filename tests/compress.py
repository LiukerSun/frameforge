"""Local Chrome regression for disk-backed video exports. Requires FFmpeg and ffprobe on PATH."""
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright

site = os.getenv("FRAMEFORGE_TEST_URL", "http://127.0.0.1:4173/")


def make_inputs(folder):
    clip = folder / "motion.mp4"
    subprocess.run([
        "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24",
        "-f", "lavfi", "-i", "sine=sample_rate=48000", "-t", "4", "-c:v", "libx264",
        "-preset", "ultrafast", "-crf", "14", "-c:a", "aac",
        "-movflags", "+frag_keyframe+empty_moov+default_base_moof+skip_trailer", str(clip)
    ], check=True)
    # Put the actual media beyond 10 GB. Relative fragment offsets remain valid after insertion.
    source = clip.read_bytes()
    pos = 0
    while source[pos + 4:pos + 8] != b"moof":
        pos += struct.unpack_from(">I", source, pos)[0]
    large = folder / "large.mp4"
    hole = 10_000_000_000
    with large.open("wb") as out:
        if os.name == "nt":
            subprocess.run(["fsutil", "sparse", "setflag", str(large)], check=True, capture_output=True)
        out.write(source[:pos] + struct.pack(">I4sQ", 1, b"free", hole))
        out.seek(pos + hole)
        out.write(source[pos:])
    return clip, large


def verify_output(page, folder, stem, extension, size, width, height):
    page.locator("#run").click()
    page.wait_for_selector(".job.done, .job.failed", timeout=120000)
    assert page.locator(".job.done").count(), page.locator(".job-message").inner_text()
    expect(page.locator(".job-meta")).to_contain_text("节省")
    with page.expect_download() as result:
        page.locator(".job a[download]").click()
    assert result.value.suggested_filename == f"{stem}.compressed.{extension}"
    exported = folder / result.value.suggested_filename
    result.value.save_as(exported)
    report = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(exported)
    ]))
    video, audio = report["streams"]
    assert [video["codec_name"], audio["codec_name"]] == (["h264", "aac"] if extension == "mp4" else ["vp9", "opus"])
    assert (video["width"], video["height"]) == (width, height)
    assert 3.9 < float(report["format"]["duration"]) < 4.2
    subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(exported), "-f", "null", "-"], check=True)
    assert 0 < exported.stat().st_size < size
    print(stem, size, "bytes ->", exported.stat().st_size, extension)


count_exports = """async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('frameforge-video-exports');
    let count = 0;
    for await (const name of dir.keys()) count++;
    return count;
}"""

with tempfile.TemporaryDirectory(prefix="frameforge-video-") as temp, sync_playwright() as pw:
    folder = Path(temp)
    clip, large = make_inputs(folder)
    browser = pw.chromium.launch(channel="chrome", headless=True)
    context = browser.new_context(accept_downloads=True)
    page = context.new_page()
    page.goto(site)
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=120000)
    context.set_offline(True)
    page.reload()
    page.locator("#files").set_input_files(large)
    expect(page.locator("input[value=compress]")).to_be_checked()
    expect(page.locator("#track-options")).to_be_hidden()
    page.locator("label.mode").filter(has_text="无损换封装").click()
    page.locator("#run").click()
    expect(page.locator(".job.waiting")).to_be_visible()
    page.locator("label.mode").filter(has_text="大视频压缩").click()
    verify_output(page, folder, "large", "mp4", large.stat().st_size, 852, 480)
    other = context.new_page()
    other.goto(site)
    expect(other.locator("#pick")).to_be_visible()
    assert other.evaluate(count_exports) == 1
    page.locator("#clear").click()
    page.wait_for_function(f"async () => await ({count_exports})() === 0")
    page.locator("#files").set_input_files(clip)
    page.locator("#format").select_option("webm")
    page.locator("#compression-level").select_option("balanced")
    # Cancel on the first encoded frames, even on machines that finish this short clip in milliseconds.
    page.evaluate("""() => {
        const meta = document.querySelector('.job-meta');
        const watch = new MutationObserver(() => {
            if (/正在压缩视频 [1-9]/.test(meta.textContent)) {
                watch.disconnect();
                document.querySelector('#cancel').click();
            }
        });
        watch.observe(meta, { childList: true });
    }""")
    page.locator("#run").click()
    expect(page.locator(".job.canceled")).to_be_visible()
    assert page.evaluate(count_exports) == 0
    page.get_by_role("button", name="加入队列重试").click()
    verify_output(page, folder, "motion", "webm", clip.stat().st_size, 1280, 720)
    page.close()
    other.reload()
    other.wait_for_function(f"async () => await ({count_exports})() === 0")
    browser.close()

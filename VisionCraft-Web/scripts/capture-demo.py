"""Run real demo workflows and capture their visible stages for a later slide deck.

Usage: python scripts/capture-demo.py [--url http://127.0.0.1:5178]
Requires Playwright and its Chromium browser. The local GPU server must be running.
"""

import argparse
import io
import json
import urllib.request
import zipfile
from pathlib import Path

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "demo-screenshots"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:5178")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    if not base.startswith(("http://127.0.0.1:", "http://localhost:")):
        raise ValueError("Only local demo URLs are supported")
    OUT.mkdir(parents=True, exist_ok=True)
    report = {"url": base, "screenshots": [], "jobs": [], "checks": []}

    def status():
        with urllib.request.urlopen(base + "/api/status", timeout=5) as response:
            return json.load(response)

    def image(url):
        with urllib.request.urlopen(base + url, timeout=10) as response:
            return Image.open(io.BytesIO(response.read())).copy()

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1600, "height": 1140}, device_scale_factor=1)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/#/studio")
        page.wait_for_function("document.querySelector('#device').dataset.status === 'ready'", timeout=60000)
        page.emulate_media(reduced_motion='reduce')

        def capture(name):
            page.wait_for_function("[...document.images].filter(e => e.offsetWidth && e.loading !== 'lazy').every(e => e.complete && e.naturalWidth > 0)")
            page.evaluate('document.fonts.ready')
            page.evaluate('window.scrollTo(0, 0)')
            page.mouse.move(1, 1)
            page.wait_for_timeout(150)
            page.screenshot(path=str(OUT / f"{name}.png"), animations="disabled")
            report["screenshots"].append(f"{name}.png")
            print("Captured", name, flush=True)

        def run_case(example):
            if page.locator('#studio-page').get_attribute('data-flow') == 'result':
                page.locator('#flow-next').click()
            page.locator(f'[data-home-example="{example}"]').click()
            if example == 0:
                capture('01-input-and-settings')
            elif example == 2:
                page.locator('#clear-target').click()
            previous = {job["id"] for job in status()["jobs"]}
            page.locator("#run").click()
            page.wait_for_function("document.querySelector('#state').dataset.status === 'ready' || document.querySelector('#state').dataset.status === 'failed'", timeout=180000)
            assert page.locator("#state").get_attribute("data-status") == "ready", page.locator("#notice").inner_text()
            job = next(job for job in status()["jobs"] if job["id"] not in previous)
            assert job["status"] == "ready", job
            assert page.locator('#studio-page').get_attribute('data-flow') == 'process'
            page.locator('#flow-next').click()
            assert page.locator('#result-panel').is_visible()
            report["jobs"].append(job)
            print("Processed", job["name"], job["mode"], job["elapsed"], flush=True)
            return job

        capture('00-upload')
        replace = run_case(0)
        for key, filename in [("detect", "02-target-detection"), ("mask", "03-segmentation-mask"),
                              ("cutout", "04-transparent-extraction"), ("restore", "05-background-replacement")]:
            page.locator(f'[data-stage="{key}"]').click()
            capture(filename)
        page.locator("#compare").click()
        capture("06-before-after-comparison")
        page.locator("#split").focus()
        page.keyboard.press("Home")
        page.keyboard.press("ArrowRight")
        assert page.locator("#split").input_value() == "1"
        page.locator("#split").evaluate("e => { e.value=76; e.dispatchEvent(new Event('input',{bubbles:true})); }")
        assert page.locator("#percent").inner_text() == "76%"
        page.wait_for_timeout(3200)
        assert page.locator("#percent").inner_text() == "76%", "Polling reset the slider"
        page.locator("#split").evaluate("e => { e.value=50; e.dispatchEvent(new Event('input',{bubbles:true})); }")
        report["checks"].append("Comparison slider supports keyboard and retains its position after polling")
        with page.expect_download() as download_info:
            page.locator("#bundle").click()
        archive = ROOT / ".local-demo" / "browser-export.zip"
        download_info.value.save_as(str(archive))
        with zipfile.ZipFile(archive) as bundle:
            assert set(bundle.namelist()) == {"original.png", "detect.png", "mask.png", "cutout.png", "restore.png", "result.json"}
            assert json.loads(bundle.read("result.json"))["id"] == replace["id"]
        cutout = image(replace["files"]["cutout"])
        assert cutout.mode == "RGBA" and cutout.getchannel("A").getextrema() == (0, 255)
        original = image(replace["files"]["original"])
        restored = image(replace["files"]["restore"])
        assert original.size == restored.size
        assert ImageChops.difference(original, restored).getbbox()
        report["checks"].append("Downloaded ZIP has all real stage images and record; cutout has transparency; restored pixels differ")

        extracted = run_case(2)
        assert not extracted["target"] and extracted.get("prompt"), "BLIP was not used"
        page.locator('[data-stage="detect"]').click()
        capture("07-automatic-caption-detection")
        page.locator('[data-stage="cutout"]').click()
        capture("08-automatic-transparent-extraction")
        removed = run_case(1)
        assert removed.get("method") == "opencv-ns+sd-inpaint"
        capture("09-local-background-restoration")

        page.locator('#flow-next').click()

        def drop(file_name, alias):
            values = list((ROOT / "public" / "cases" / file_name).read_bytes())
            page.evaluate("""({values,name}) => {
              const transfer=new DataTransfer();
              transfer.items.add(new File([new Uint8Array(values)], name, {type:'image/png'}));
              document.querySelector('#home-drop').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer}));
            }""", {"values": values, "name": alias})

        drop("extract-bus-before.png", "batch-bus.png")
        page.wait_for_function("document.querySelectorAll('.file-card').length === 1")
        drop("extract-glass-before.png", "batch-glass.png")
        page.wait_for_function("document.querySelectorAll('.file-card').length === 2")
        capture("10-append-upload-queue")
        page.locator('#flow-next').click()
        page.locator('[data-mode="extract"]').click()
        page.locator('#target').fill('')
        previous = {job["id"] for job in status()["jobs"]}
        page.locator("#run").click()
        page.wait_for_function("document.querySelectorAll('.file-card').length === 2 && [...document.querySelectorAll('.file-card')].every(e=>e.dataset.status==='ready' || e.dataset.status==='failed')", timeout=180000)
        batch = [job for job in status()["jobs"] if job["id"] not in previous]
        assert len(batch) == 2 and all(job["status"] == "ready" for job in batch), batch
        page.locator('#flow-next').click()
        capture("11-batch-completed")
        report["jobs"].extend(batch)
        report["checks"].append("Two separate drag-and-drop operations append files; both complete through the real GPU queue")

        page.locator("#history").click()
        page.locator('#records').wait_for(state='visible')
        page.locator(f'[data-record="{replace["id"]}"]').click()
        page.wait_for_url(f'**/#/result/{replace["id"]}')
        page.reload()
        page.wait_for_function("document.querySelector('#state').dataset.status === 'ready'")
        assert page.locator("#split").is_visible()
        report["checks"].append("History is selectable and completed runs remain available after a refresh")

        page.locator('[data-nav="studio"]').click()
        page.locator('#input-panel').wait_for(state='visible')
        page.locator('[data-home-example="0"]').click()
        for width, height in ((1366, 768), (390, 844)):
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_timeout(200)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"Horizontal overflow at {width}"
            if width == 1366:
                assert page.locator("#run").bounding_box()["y"] < height
                assert page.locator('#workspace').is_hidden()
        report["checks"].append("Desktop 1366x768 and mobile 390x844 have no horizontal overflow")
        assert not errors, errors
        report["checks"].append("No browser JavaScript errors")
        browser.close()

    (OUT / "capture.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f'PASS: {len(report["screenshots"])} screenshots, {len(report["jobs"])} real jobs, {len(report["checks"])} browser checks', flush=True)


if __name__ == "__main__":
    main()

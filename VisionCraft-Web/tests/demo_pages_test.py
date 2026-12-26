"""Check the live local demo's pages without submitting GPU tasks."""

import argparse
import json
import urllib.request
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "demo-screenshots"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:5178")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    if not base.startswith(("http://127.0.0.1:", "http://localhost:")):
        raise ValueError("Only local demo URLs are supported")
    with urllib.request.urlopen(base + "/api/status", timeout=5) as response:
        data = json.load(response)
    completed = [job for job in data["jobs"] if job["status"] == "ready"]
    assert completed, "A completed local job is needed to verify the result page"
    job = next((item for item in completed if item["mode"] == "replace"), completed[0])
    OUT.mkdir(parents=True, exist_ok=True)
    report = {"url": base, "checks": [], "screenshots": []}

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def ready():
            page.wait_for_function("document.querySelector('#device').dataset.status === 'ready'")
            page.evaluate("document.fonts.ready")

        def navigate(name):
            page.locator(f'[data-nav="{name}"]').click()
            page.wait_for_function("name => document.body.dataset.page === name", arg=name)

        def choose(control, value):
            text = page.locator(f'#{control} option[value="{value}"]').text_content()
            page.locator(f'#{control}-trigger').click()
            page.locator(f'#{control}-listbox').get_by_role('option', name=text, exact=True).click()

        def drop(file_name, name):
            values = list((ROOT / "public" / "cases" / file_name).read_bytes())
            page.evaluate("""({values, name}) => {
                const transfer = new DataTransfer();
                transfer.items.add(new File([new Uint8Array(values)], name, {type: 'image/png'}));
                document.dispatchEvent(new DragEvent('drop', {bubbles: true, dataTransfer: transfer}));
            }""", {"values": values, "name": name})

        page.goto(base)
        ready()
        assert page.locator("#home-page").is_visible()
        expect(page.locator('.brand-mark')).to_have_css('background-color', 'rgba(0, 0, 0, 0)')
        for family in ('Fredoka', 'ChillRoundF'):
            assert page.evaluate('''family => [...document.fonts].some(face =>
                face.family === family && face.status === 'loaded')''', family), family
        report['checks'].append('The home logo is transparent and both rounded font families load')
        assert page.locator('#hero-gallery img').count() == 12
        assert page.locator('#background-strip img').count() == 6
        for side in ('prev', 'next'):
            expect(page.locator(f'#background-{side}')).to_be_in_viewport(ratio=1)
        page.locator('#background-next').click()
        expect(page.locator('#background-strip button').nth(1)).to_have_attribute('aria-current', 'true')
        page.keyboard.press('ArrowLeft')
        expect(page.locator('#background-strip button').first).to_have_attribute('aria-current', 'true')
        assert page.locator('#home-drop').is_hidden()
        assert page.locator('#hero-title').inner_text() == 'VisionCraft'
        page.locator('#hero-start').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'upload')
        assert page.locator('#home-drop').is_visible()
        expect(page.locator('#home-samples')).to_be_visible()
        assert page.locator('#home-sample-grid img').count() == 4
        assert page.locator('input[type="password"]').count() == 0
        page.set_viewport_size({'width': 1150, 'height': 974})
        expect(page.locator('#flow-next')).to_be_in_viewport(ratio=1)
        expect(page.locator('#flow-next')).to_be_disabled()
        expect(page.locator('#flow-next')).to_have_css('animation-name', 'none')
        sample = page.locator('.entry-sample').first
        sample.hover(position={'x': 12, 'y': 20})
        expect(sample.locator('svg')).to_have_css('transform', 'matrix(1, 0, 0, 1, 3, 0)')
        expect(sample).to_have_attribute('aria-label', '薄荷机车 · 更换背景')
        page.wait_for_function('''() => {
            const sample = document.querySelector('.entry-sample');
            return parseFloat(getComputedStyle(sample, '::after').opacity) > 0.5 &&
                parseFloat(sample.style.getPropertyValue('--glint')) < 20;
        }''')
        sample.hover(position={'x': 90, 'y': 20})
        page.wait_for_function("parseFloat(document.querySelector('.entry-sample').style.getPropertyValue('--glint')) > 80")
        page.mouse.move(1, 1)
        page.set_viewport_size({'width': 1440, 'height': 1000})
        report['checks'].append('Gallery controls stay on screen; sample highlights follow the pointer; the next step fits at 1150x974')
        page.reload()
        ready()
        expect(page.locator('body')).to_have_attribute('data-page', 'upload')
        tile = page.locator('.upload-tile')
        assert page.locator('.upload-grid > span').count() == 41 * 11
        expect(page.locator('.file-upload')).to_have_css('width', '896px')
        expect(page.locator('#upload-title')).to_have_css('font-size', '16px')
        expect(page.locator('#upload-prompt')).to_have_css('margin-top', '8px')
        page.mouse.move(1, 1)
        page.wait_for_timeout(550)
        start = tile.bounding_box()
        assert (start['width'], start['height']) == (128, 128)
        page.locator('#home-drop').hover()
        page.wait_for_timeout(700)
        end = tile.bounding_box()
        assert abs(end['x'] - start['x'] - 20) < 1 and abs(start['y'] - end['y'] - 20) < 1
        expect(page.locator('.upload-outline')).to_have_css('opacity', '1')
        page.screenshot(path=str(OUT / 'upload-hover.png'), full_page=True)
        with page.expect_file_chooser() as chooser:
            page.locator('#home-drop').click()
        chooser.value.set_files([ROOT / 'src/assets/demo-samples/mint-scooter.webp', ROOT / 'src/assets/demo-samples/blue-bottle.webp'])
        expect(page.locator('.file-card')).to_have_count(2)
        expect(page.locator('.file-card').first).to_have_css('width', '576px')
        expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'upload')
        expect(page.locator('.file-card').first).to_contain_text('image/webp')
        expect(page.locator('.file-card').first).to_contain_text('修改于')
        expect(page.locator('.file-size').first).to_contain_text(' MB')
        expect(page.locator('#flow-next')).to_have_css('animation-name', 'glass-pass')
        expect(page.locator('#flow-next')).to_have_css('animation-iteration-count', '1')
        page.locator('#flow-next').click()
        page.wait_for_function("document.querySelector('#studio-page').dataset.flow === 'configure'")
        assert page.locator('[data-select]').count() == 2
        navigate('home')
        page.locator('#hero-start').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'upload')
        assert page.locator('#home-resume').is_visible()
        page.locator('#home-resume').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'studio')
        assert page.locator('#config-panel').is_visible()
        assert page.locator('[data-select]').count() == 2
        navigate('home')
        page.locator('#hero-start').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'upload')
        expect(page.locator('#home-samples')).to_be_visible()
        assert page.locator('[data-select]').count() == 2
        page.keyboard.press('Escape')
        expect(page.locator('#home-samples')).to_be_visible()
        page.locator('#home-resume').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'studio')
        expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'configure')
        assert page.locator('[data-select]').count() == 2
        page.go_back()
        expect(page.locator('body')).to_have_attribute('data-page', 'upload')
        page.locator('[data-home-example="2"]').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'studio')
        expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'configure')
        expect(page.locator('.file-card')).to_have_count(2)
        assert page.locator('[data-mode="extract"]').get_attribute('aria-pressed') == 'true'
        assert page.locator('#target').input_value() == '背包'
        page.go_back()
        expect(page.locator('body')).to_have_attribute('data-page', 'upload')
        expect(page.locator('#home-samples')).to_be_visible()
        page.locator('[data-home-example="2"]').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'studio')
        expect(page.locator('.file-card')).to_have_count(2)
        page.go_back()
        expect(page.locator('body')).to_have_attribute('data-page', 'upload')
        page.go_forward()
        expect(page.locator('body')).to_have_attribute('data-page', 'studio')
        report['checks'].append('Upload tile spring, grid and file data match the reference; multi-file selection waits for Next and draft resume preserves uploads')
        report['checks'].append('Four examples stay visible; sample selection opens settings and repeated selection does not duplicate it')
        page.locator('#flow-back').click()
        page.locator('[data-remove]').first.click()
        expect(page.locator('.file-card')).to_have_count(1)
        page.locator('[data-remove]').first.click()
        expect(page.locator('.upload-tile')).to_be_visible()
        transfer = page.evaluate_handle('''async () => {
            const transfer = new DataTransfer();
            const src = document.querySelector('#home-sample-grid img').src;
            const blob = await (await fetch(src)).blob();
            transfer.items.add(new File([blob], 'drag-in.webp', {type: 'image/webp'}));
            return transfer;
        }''')
        dropzone = page.locator('#home-drop')
        dropzone.dispatch_event('dragenter', {'dataTransfer': transfer})
        expect(tile).to_contain_text('松开上传')
        expect(page.locator('#upload-prompt')).to_have_text('松开即可添加图片')
        dropzone.dispatch_event('drop', {'dataTransfer': transfer})
        transfer.dispose()
        expect(page.locator('.file-card')).to_have_count(1)
        expect(page.locator('.file-card')).to_contain_text('drag-in.webp')
        expect(page.locator('#flow-hint')).to_have_text('已选择 1 张图片')
        page.locator('[data-remove]').click()
        expect(tile).to_be_visible()
        report['checks'].append('Direct drag shows drop feedback, adds one card exactly once and restores the upload tile after removal')
        for mode, sample in (("extract", "2"), ("remove", "1"), ("replace", "0")):
            page.goto(base + '/?check-mode=' + mode + '#/studio?mode=' + mode)
            ready()
            page.wait_for_function("document.body.dataset.page === 'studio'")
            assert page.locator(f'[data-mode="{mode}"]').get_attribute("aria-pressed") == "true"
            assert page.locator(f'[data-home-example="{sample}"]').get_attribute("aria-pressed") == "true"
            navigate("home")
        page.goto(base + "/?check-mode=fresh#/studio?mode=extract")
        ready()
        assert page.locator('[data-mode="extract"]').get_attribute("aria-pressed") == "true"
        page.reload()
        ready()
        report["checks"].append("Direct mode links open the matching sample on fresh loads; the normalized studio address reloads successfully")

        drop("extract-bus-before.png", "draft-bus.png")
        drop("extract-glass-before.png", "draft-glass.png")
        assert page.locator("[data-select]").count() == 2
        assert page.locator('#config-panel').is_hidden()
        assert page.locator('button[data-flow="process"]').is_disabled()
        page.locator('#flow-next').click()
        page.locator('[data-mode="replace"]').click()
        page.locator("#target").fill("custom target")
        choose('scene', 'custom')
        page.locator("#description").fill("a park in autumn")
        page.locator("#split").evaluate("e => e.value = '71'")
        navigate("home")
        navigate("history")
        assert page.locator("[data-record]").count() == len(data["jobs"])
        choose('record-filter', 'extract')
        assert page.locator("[data-record]").count() == sum(item["mode"] == "extract" for item in data["jobs"])
        choose('record-filter', 'all')
        page.locator("#record-search").fill("no-such-record-20261213")
        assert page.locator("[data-record]").count() == 0
        assert "没有找到" in page.locator("#record-list").inner_text()
        page.locator("#record-search").fill(job["name"])
        assert page.locator("[data-record]").count() > 0
        page.locator("#record-search").fill("")
        page.locator(f'[data-record="{job["id"]}"]').click()
        page.wait_for_function("document.body.dataset.page === 'result'")
        assert page.locator('#flow-panels').is_hidden()
        assert page.locator("#split-row").is_visible()
        page.go_back()
        page.wait_for_function("document.body.dataset.page === 'history'")
        page.go_forward()
        page.wait_for_function("document.body.dataset.page === 'result'")
        navigate("studio")
        assert page.locator("[data-select]").count() == 2
        assert page.locator("#target").input_value() == "custom target"
        assert page.locator("#scene").input_value() == "custom"
        assert page.locator("#description").input_value() == "a park in autumn"
        assert page.locator("#split").input_value() == "71"
        assert page.locator('#studio-page').get_attribute('data-flow') == 'configure'
        page.locator('#flow-back').click()
        assert page.locator('#input-panel').is_visible()
        assert page.locator('#config-panel').is_hidden()
        page.locator('#flow-next').click()
        assert page.locator('#description').input_value() == 'a park in autumn'
        report["checks"].append("Two successive drops append; queue, settings and slider survive home/history/result navigation and browser back/forward")
        report["checks"].append("History mode filters, text search and no-match state work")

        page.goto(base + f'/#/result/{job["id"]}')
        ready()
        page.wait_for_function("document.querySelector('#output').naturalWidth > 0")
        for key in ("original", "detect", "mask", "cutout", "restore"):
            if key not in job["files"]:
                continue
            page.locator(f'[data-stage="{key}"]').click()
            assert page.locator("#output").get_attribute("src") == job["files"][key]
        page.locator("#compare").click()
        handle = page.locator('#reveal-handle')
        expect(handle).to_be_visible()
        expect(page.locator('#before')).to_have_attribute('src', job['files']['original'])
        assert page.locator('#output').get_attribute('src') != job['files']['original']
        handle.focus()
        page.keyboard.press('End')
        expect(page.locator('#split')).to_have_value('100')
        page.keyboard.press('ArrowLeft')
        page.wait_for_timeout(500)
        frame = page.locator('#frame').bounding_box()
        assert abs((100 - int(page.locator('#split').input_value())) * frame['width'] / 100 - 50) < 4
        y = frame['y'] + frame['height'] / 2
        page.mouse.move(frame['x'] + frame['width'] - 50, y)
        page.mouse.down()
        page.mouse.move(frame['x'] + frame['width'] * .27, y, steps=8)
        page.mouse.up()
        expect(page.locator('#split')).to_have_value('27')
        page.mouse.move(frame['x'] + frame['width'] * .75, y)
        expect(handle).to_have_attribute('aria-valuenow', '27')
        expect(page.locator('#percent')).to_have_text('27%')
        page.locator("#split").focus()
        page.keyboard.press("Home")
        page.keyboard.press("ArrowRight")
        assert page.locator("#split").input_value() == "1"
        expect(handle).to_have_attribute('aria-valuenow', '1')
        page.locator("#split").evaluate("e => {e.value='73';e.dispatchEvent(new Event('input',{bubbles:true}));}")
        page.wait_for_timeout(3200)
        assert page.locator("#percent").inner_text() == "73%"
        assert page.locator("#split").bounding_box()["y"] >= page.locator("#board").bounding_box()["y"] + page.locator("#board").bounding_box()["height"]
        page.locator("#expand").click()
        assert "expanded" in page.locator("body").get_attribute("class")
        page.keyboard.press("Escape")
        assert "expanded" not in page.locator("body").get_attribute("class")
        with page.expect_download() as info:
            page.locator("#bundle").click()
        with zipfile.ZipFile(info.value.path()) as archive:
            assert json.loads(archive.read("result.json"))["id"] == job["id"]
        page.reload()
        ready()
        assert job["name"] in page.locator("#page-kicker").inner_text()
        navigate("studio")
        expect(page.locator('#input-panel')).to_be_visible()
        expect(page.locator('#workspace')).to_be_hidden()
        report["checks"].append("Direct result URLs reload; real stage files, below-image keyboard slider, retained split, fullscreen, ZIP and return to workbench work")

        page.goto(base + "/#/result/" + "0" * 32)
        ready()
        assert "不存在" in page.locator("#route-message").inner_text()
        page.goto(base + "/#/unknown")
        assert page.locator("#route-error").is_visible()
        page.locator("#route-error a").click()
        page.wait_for_function("document.body.dataset.page === 'history'")
        report["checks"].append("Missing records and unknown routes show a recovery link")

        for width, height, label in ((1440, 1000, "desktop"), (1366, 768, "laptop"), (390, 844, "mobile"), (320, 740, "small-mobile")):
            page.set_viewport_size({"width": width, "height": height})
            for name in ("home", "upload", "studio", "history", "result"):
                page.goto(base + (f'/#/result/{job["id"]}' if name == "result" else "/#/" + ("" if name == "home" else name)))
                ready()
                if name == 'studio':
                    page.locator('button[data-flow="upload"]').click()
                page.wait_for_function("[...document.images].filter(e=>e.getBoundingClientRect().width>0 && e.loading!=='lazy').every(e=>e.complete && e.naturalWidth>0)")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (name, width)
                nav = page.locator('.site-nav')
                box = nav.bounding_box()
                assert abs(box['x'] + box['width'] / 2 - width / 2) <= 1, (name, width, box)
                current_nav = {'upload': 'studio', 'result': 'history'}.get(name, name)
                expect(nav.locator('[aria-current=page]')).to_have_attribute('data-nav', current_nav)
                if name == 'home':
                    page.locator('#hero-gallery img').evaluate_all('images => Promise.all(images.map(img => img.decode()))')
                    assert page.locator('#hero-start').bounding_box()['y'] + 48 <= height
                    assert page.locator('#hero-gallery').evaluate('e => [...e.querySelectorAll(".arc-tile")].every(tile => { const r = tile.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0; })')
                    assert page.locator('#hero-title').bounding_box()['y'] > page.locator('#hero-gallery .arc-position').nth(3).bounding_box()['y'] + page.locator('#hero-gallery .arc-position').nth(3).bounding_box()['height']
                if name == "history":
                    assert page.locator(".record-picture img").first.bounding_box()["width"] <= 84
                if name == "studio" and width == 1366:
                    next_button = page.locator('#flow-next').bounding_box()
                    assert next_button['y'] + next_button['height'] <= height, next_button
                filename = f"pages-{name}-{label}.png"
                page.mouse.move(1, 1)
                page.screenshot(path=str(OUT / filename), animations="disabled")
                report["screenshots"].append(filename)
                if name == 'upload':
                    expect(page.locator('#home-samples')).to_be_visible()
                    assert page.locator('[data-home-example]').count() == 4
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                    assert page.locator('[data-home-example]').evaluate_all('els=>els.every(e=>e.getBoundingClientRect().width>=44 && e.getBoundingClientRect().height>=44)')
                    filename = f'pages-upload-examples-{label}.png'
                    page.screenshot(path=str(OUT / filename), animations='disabled', full_page=True)
                    report['screenshots'].append(filename)
                if name == 'studio':
                    page.locator('[data-home-example="0"]').click()
                    assert page.locator('#config-panel').is_visible()
                    assert page.locator('#workspace').is_hidden()
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                    if width >= 911:
                        assert page.locator('#run').bounding_box()['y'] + 44 <= height
                        assert page.locator('#scene-trigger').bounding_box()['y'] + 42 <= page.locator('#flow-footer').bounding_box()['y']
                    else:
                        assert page.locator('#flow-footer').bounding_box()['y'] >= page.locator('.settings').bounding_box()['y'] + page.locator('.settings').bounding_box()['height'] - 1
                    filename = f'flow-configure-{label}.png'
                    page.screenshot(path=str(OUT / filename), animations='disabled', full_page=width < 911)
                    report['screenshots'].append(filename)
                    page.locator('#scene-trigger').click()
                    popup = page.locator('#scene-listbox').bounding_box()
                    assert popup['x'] >= 0 and popup['y'] >= 0
                    assert popup['x'] + popup['width'] <= width
                    assert popup['y'] + popup['height'] <= height
                    page.keyboard.press('End')
                    page.keyboard.press('Enter')
                    assert page.locator('#scene').input_value() == 'custom'
                    assert page.locator('#scene-options').is_hidden()
                    assert page.locator('#description').is_visible()
                    if width < 911:
                        assert page.locator('#flow-footer').bounding_box()['y'] >= page.locator('#description').bounding_box()['y'] + page.locator('#description').bounding_box()['height']
                    page.locator('#scene-trigger').click()
                    page.keyboard.press('Home')
                    page.keyboard.press('Escape')
                    assert page.locator('#scene').input_value() == 'custom'
                    assert page.locator('#scene-trigger').get_attribute('aria-expanded') == 'false'
                    assert page.locator('#scene-trigger').evaluate('e=>e===document.activeElement')
        report["checks"].append("All five pages fit 1440, 1366, 390 and 320 pixel widths; gallery tiles stay inside viewport and homepage actions are visible")
        report['checks'].append('Step navigation keeps settings; themed selects support pointer/keyboard selection, Escape and viewport-aware placement at all four sizes')

        for width in (361, 375, 520, 521, 720, 721, 910, 911):
            page.set_viewport_size({'width': width, 'height': 900})
            page.goto(base + '/#/')
            ready()
            assert page.locator('#hero-gallery').evaluate('e => [...e.querySelectorAll(".arc-tile")].every(tile => { const r = tile.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })'), width
        page.emulate_media(reduced_motion='reduce')
        assert page.locator('.arc-reveal').first.evaluate('e => getComputedStyle(e).animationName') == 'none'
        page.emulate_media(reduced_motion='no-preference')
        report['checks'].append('Gallery fits narrow widths and both sides of responsive breakpoints; reduced-motion disables its entrance animation')

        page.set_viewport_size({'width': 1366, 'height': 768})
        page.goto(base + '/#/')
        ready()
        timing = page.locator('.arc-reveal').evaluate_all('els=>els.map(e=>({duration:getComputedStyle(e).animationDuration,delay:getComputedStyle(e).animationDelay}))')
        assert all(item['duration'] == '0.8s' for item in timing), timing
        assert [round(float(item['delay'][:-1]), 2) for item in timing] == [i / 10 for i in range(12)], timing
        assert page.locator('.arc-copy').evaluate('e=>getComputedStyle(e).animationDelay') == '0.8s'
        animation = page.locator('.arc-reveal').first.evaluate("e=>{const a=e.getAnimations()[0];a.pause();a.currentTime=0;const before=getComputedStyle(e).opacity;a.currentTime=400;const during=getComputedStyle(e).opacity;a.currentTime=800;const after=getComputedStyle(e).opacity;a.play();return {before,during,after};}")
        assert float(animation['before']) == 0 and 0 < float(animation['during']) < 1 and float(animation['after']) == 1, animation
        page.locator('.arc-copy').evaluate('async e=>{await Promise.all(e.getAnimations().map(a=>a.finished))}')
        tile = page.locator('.arc-tile').nth(0)
        resting = tile.evaluate('e=>getComputedStyle(e).transform')
        tile.hover()
        page.wait_for_function('(value)=>getComputedStyle(document.querySelector(".arc-tile")).transform!==value', arg=resting)
        assert tile.evaluate('e=>getComputedStyle(e).transform') != resting
        page.mouse.move(1, 1)
        page.locator('#hero-start').hover()
        page.wait_for_function('getComputedStyle(document.querySelector("#hero-start")).transform!=="none"')
        arrow = page.locator('#hero-start > svg')
        expect(arrow).to_have_css('transform', 'matrix(1, 0, 0, 1, 3, 0)')
        page.mouse.move(1, 1)
        expect(arrow).to_have_css('transform', 'none')
        navigate('history')
        navigate('home')
        assert page.locator('.arc-copy').evaluate('e=>e.getAnimations().some(a=>a.playState==="running")')
        page.emulate_media(reduced_motion='reduce')
        assert page.locator('.arc-copy').evaluate('e=>getComputedStyle(e).animationName') == 'none'
        assert page.locator('#hero-start').evaluate('e=>getComputedStyle(e).transform') == 'none'
        expect(page.locator('#hero-start')).to_have_css('animation-name', 'none')
        page.locator('#hero-start').hover()
        expect(arrow).to_have_css('transform', 'none')
        report['checks'].append('Primary glass highlights run once when enabled; arrows reset after hover and respect reduced motion')
        page.emulate_media(reduced_motion='no-preference')
        report['checks'].append('Original hero timing is preserved: 800ms fade-up with 100ms stagger, delayed copy, hover feedback and replay on return; reduced-motion stays immediate')

        empty = browser.new_page()
        empty.route("**/api/status", lambda route: route.fulfill(json={**data, "jobs": []}))
        empty.goto(base + "/#/history")
        empty.wait_for_function("document.querySelector('#device').dataset.status === 'ready'")
        assert "还没有处理记录" in empty.locator("#record-list").inner_text()
        empty.close()
        offline = browser.new_page()
        offline.route("**/api/status", lambda route: route.abort())
        offline.goto(base + "/#/result/" + "0" * 32)
        offline.wait_for_function("document.querySelector('#device').dataset.status === 'offline'")
        assert "本地服务未连接" in offline.locator("#route-message").inner_text()
        offline.close()
        report["checks"].append("Empty history and unavailable service states render without misleading results")
        assert not errors, errors
        report["checks"].append("No browser JavaScript errors")
        browser.close()
    (OUT / "pages-checks.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f'PASS: {len(report["checks"])} page checks, {len(report["screenshots"])} screenshots, no GPU submissions')


if __name__ == "__main__":
    main()

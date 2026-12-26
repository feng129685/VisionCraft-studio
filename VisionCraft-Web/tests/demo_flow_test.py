"""Exercise workflow failures and state transitions with isolated API responses."""

import copy
import json
import urllib.request
from urllib.parse import parse_qs, urlparse
from pathlib import Path

from playwright.sync_api import sync_playwright, expect


BASE = 'http://127.0.0.1:5178'
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs' / 'demo-screenshots'


def main():
    with urllib.request.urlopen(BASE + '/api/status') as response:
        data = json.load(response)
    real = next(job for job in data['jobs'] if job['status'] == 'ready' and job['mode'] == 'replace')
    state = {**data, 'jobs': []}
    calls = []
    failure = [True]
    errors = []
    checks = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={'width': 1366, 'height': 768})
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('**/api/status', lambda route: route.fulfill(json=state))

        def submit(route):
            calls.append(route.request.url)
            if failure[0]:
                failure[0] = False
                return route.fulfill(status=503, json={'detail': '测试：本机队列暂不可用，请重试。'})
            job = {**copy.deepcopy(real), 'id': f'{len(calls):032x}', 'status': 'queued', 'stage': 'queue',
                   'files': {'original': real['files']['original']}, 'error': '', 'step': 0}
            query = parse_qs(urlparse(route.request.url).query, keep_blank_values=True)
            job.update({key: query[key][0] for key in ('mode', 'name', 'target', 'scene', 'description')})
            state['jobs'].insert(0, job)
            route.fulfill(status=202, json=job)

        page.route('**/api/jobs?*', submit)
        page.goto(BASE + '/#/studio')
        page.wait_for_function("document.querySelector('#device').dataset.status==='ready'")
        page.evaluate('document.fonts.ready')
        expect(page.locator('#home-samples')).to_be_visible()
        for index, target in [(1, '瓶子'), (2, '背包'), (3, 'camera'), (0, '摩托车')]:
            page.locator(f'[data-home-example="{index}"]').click()
            expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'configure')
            expect(page.locator('#target')).to_have_value(target)
            expect(page.locator('#run')).to_be_enabled()
            expect(page.locator('#workspace')).to_be_hidden()
            if index:
                page.locator('#flow-back').click()
                expect(page.locator('.upload-tile')).to_be_visible()
                expect(page.locator('.file-card')).to_have_count(0)
        page.wait_for_timeout(3500)
        assert not calls
        expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'configure')
        checks.append('All examples open settings; neither the old timer nor status polling submits jobs')
        assert page.locator('#config-heading').evaluate('e=>e===document.activeElement')
        page.locator('#scene-trigger').click()
        page.keyboard.press('End')
        page.keyboard.press('Enter')
        page.locator('#run').click()
        assert len(calls) == 0
        expect(page.locator('#description')).to_have_attribute('aria-invalid', 'true')
        expect(page.locator('#description')).to_be_focused()
        page.locator('#description').fill('a quiet seaside road at sunset')
        page.locator('#run').click()
        expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'process')
        expect(page.locator('#notice')).to_contain_text('测试：')
        assert page.locator('#run').is_enabled()
        assert page.locator('[data-flow="result"]').is_disabled()
        page.locator('#run').click()
        expect(page.locator('#processing-list')).to_contain_text('排队中')
        expect(page.locator('#task-count')).to_contain_text('0 张完成')
        assert len(calls) == 2
        checks.append('Custom scene validates near the field; failed submission remains recoverable and retry queues one task')

        job = state['jobs'][0]
        job.update(status='processing', stage='mask', step=2)
        job['files'].update({key: real['files'][key] for key in ('detect', 'mask')})
        expect(page.locator('#progress-message')).to_contain_text('分割掩膜')
        page.locator('[data-stage="original"]').click()
        expect(page.locator('#follow-progress')).to_be_visible()
        page.locator('#follow-progress').click()
        expect(page.locator('#output')).to_have_attribute('src', real['files']['mask'])
        page.screenshot(path=str(OUT / 'flow-processing-laptop.png'), animations='disabled')

        job.update(status='failed', error='测试：显存暂时不足。')
        expect(page.locator('#notice')).to_contain_text('显存')
        expect(page.locator('#run')).to_be_visible()
        page.locator('#flow-back').click()
        assert page.locator('#description').input_value() == 'a quiet seaside road at sunset'
        page.locator('#run').click()
        expect(page.locator('#processing-list')).to_contain_text('排队中')
        assert len(calls) == 3
        job = state['jobs'][0]
        job.update(status='ready', stage='done', elapsed=real['elapsed'], files=real['files'])
        expect(page.locator('#flow-next')).to_be_visible()
        page.wait_for_timeout(3200)
        expect(page.locator('#flow-next')).to_contain_text('查看结果')
        expect(page.locator('#split-row')).to_be_hidden()
        assert page.locator('#studio-page').get_attribute('data-flow') == 'process'
        page.locator('#flow-next').click()
        expect(page.locator('#result-panel')).to_be_visible()
        expect(page.locator('#split-row')).to_be_visible()
        assert page.locator('#download').is_visible()
        assert page.locator('#bundle').is_visible()
        page.screenshot(path=str(OUT / 'flow-result-laptop.png'), animations='disabled')
        checks.append('Processing follows real stage files, permits manual review, surfaces failure, and preserves settings on retry')

        page.locator('#open-result').click()
        expect(page.locator('body')).to_have_attribute('data-page', 'result')
        page.locator('[data-nav="studio"]').click()
        expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'result')
        page.locator('#flow-next').click()
        expect(page.locator('#studio-page')).to_have_attribute('data-flow', 'upload')
        assert page.locator('#flow-next').is_disabled()
        checks.append('Completed work opens comparison/export, round-trips through a result URL and starts a clean group without deleting history')

        # Invalid drops must not discard the current group or advance the flow.
        page.evaluate("""() => {
          const dt=new DataTransfer();
          dt.items.add(new File(['text'], 'invalid.txt', {type:'text/plain'}));
          document.dispatchEvent(new DragEvent('drop', {bubbles:true,dataTransfer:dt}));
        }""")
        expect(page.locator('#notice')).to_contain_text('已跳过')
        assert page.locator('#flow-next').is_disabled()
        page.emulate_media(reduced_motion='reduce')
        page.locator('#file').set_input_files(ROOT / 'src/assets/demo-samples/blue-bottle.webp')
        page.locator('[data-home-example="0"]').click()
        assert page.evaluate("document.querySelector('.studio-surface').getAnimations().length") == 0
        page.locator('#scene-trigger').click()
        page.locator('#page-title').click()
        expect(page.locator('#scene-trigger')).to_have_attribute('aria-expanded', 'false')
        page.locator('#flow-back').click()
        page.locator('#flow-next').click()
        page.locator('#run').click()
        expect(page.locator('#processing-list')).to_contain_text('排队中')
        assert len(calls) == 4 and 'mint-scooter.webp' in calls[-1], calls
        expect(page.locator('.file-card')).to_have_count(1)
        expect(page.locator('.file-card')).to_contain_text('blue-bottle.webp')
        checks.append('Starting a selected example, including after going back, never submits a separate uploaded draft')
        checks.append('Invalid uploads give an actionable message; reduced-motion and outside-click menu dismissal work')
        assert not errors, errors
        browser.close()
    (OUT / 'flow-checks.json').write_text(json.dumps({'checks': checks, 'api': 'isolated test responses; no GPU submissions', 'errors': errors}, ensure_ascii=False, indent=2), encoding='utf8')
    print(f'PASS: {len(checks)} workflow checks, {len(calls)} intercepted requests, no GPU submissions')


if __name__ == '__main__':
    main()

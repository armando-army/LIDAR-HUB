const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME, args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
  try {
    const page = await browser.newPage({viewport:{width:820,height:560}});
    const errors = [];
    page.on('pageerror', error => { errors.push(error.stack); console.log('PAGE ERROR:', error.stack); });
    page.on('console', message => {
      if (['warning','error'].includes(message.type())) console.log(message.type(), message.text().slice(0, 650));
    });
    await page.goto('http://127.0.0.1:8848/projects/text-scroll-distort/');
    await page.waitForTimeout(2200);
    console.log('App state', await page.evaluate(() => ({
      status:document.getElementById('status').textContent,
      projection:document.getElementById('projectionView').width,
      patch:!!window.CABLES?.patch, frames:window.CABLES?.patch?.renderloop?.frameNum,
      paint:typeof paint, font:typeof fontRevision === 'undefined' ? null : fontRevision
    })));
    await page.waitForFunction(() => typeof fontRevision !== 'undefined' && projectionView.width > 500, undefined, {timeout:5000});
    await page.waitForFunction(() => CABLES.patch.renderloop.frameNum > 5);
    const patchPixels = await page.evaluate(() => new Promise(resolve => {
      function check() {
        const gl = CABLES.patch.cgl.gl;
        const data = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        resolve({status:statusLabel.textContent, nonzero:data.some((value, index) => index % 4 === 0 && value > 15)});
      }
      settings.speed = 1800;
      travel = 400;
      setTimeout(() => requestAnimationFrame(check), 120);
    }));
    assert.equal(patchPixels.status, '');
    assert.equal(patchPixels.nonzero, true, 'The Cables patch must output moving text');
    console.log('Original Cables output renders moving text');

    const loops = await page.evaluate(() => {
      const results = [];
      settings.distortion = 0;
      settings.speed = 1200;
      settings.size = 16;
      settings.written = 'PRIMERO ' + 'la voz permanece entre reflejos '.repeat(24) + ' ÚLTIMO';
      for (const direction of ['left','right']) {
        settings.direction = direction;
        travel = 0;
        paint(now);
        const reach = metrics.width + layout.width + 2 * metrics.padding;
        const alphaCount = () => context.getImageData(0, 0, mask.width, mask.height).data
          .reduce((n, p, i) => n + (i % 4 === 3 && p > 10), 0);
        const start = alphaCount();
        travel = metrics.padding + metrics.width / 2;
        paint(now);
        const firstEdge = alphaCount();
        travel = reach - metrics.padding - metrics.width / 2;
        paint(now);
        const lastEdge = alphaCount();
        travel = reach - 1;
        paint(now);
        const end = alphaCount();
        paint(now + 10);
        const wrapped = travel;
        const afterWrap = alphaCount();
        setPaused(true);
        paint(now + 80);
        const held = travel === wrapped;
        setPaused(false);
        paint(now + 10);
        results.push({direction, start, firstEdge, lastEdge, end, afterWrap, wrapped, held, resumed:travel > wrapped, long:layout.width > metrics.width * 10, final:layout.runs.at(-1).text});
      }
      return results;
    });
    for (const loop of loops) {
      assert.equal(loop.start + loop.end + loop.afterWrap, 0);
      assert.ok(loop.firstEdge > 100 && loop.lastEdge > 100);
      assert.ok(loop.wrapped > 0 && loop.wrapped < 20 && loop.held && loop.resumed && loop.long);
      assert.equal(loop.final, 'ÚLTIMO');
    }
    console.log('Full long-text loops and pause/resume pass in both directions');

    await page.locator('#written').fill('MAPPING TEST');
    await page.locator('#mapping').click();
    assert.equal(await page.evaluate(() => document.fullscreenElement?.id), 'work');
    assert.equal(await page.evaluate(() => mapper.editing), true);
    await page.locator('#mapPanel [data-mirror]').click();
    await page.locator('#mapPanel [data-invert]').click();
    assert.equal(await page.evaluate(() => settings.mirrored && settings.background === '#ffffff' && settings.ink === '#000000'), true);
    await page.locator('#mapAdd').click();
    await page.mouse.click(260, 420);
    assert.equal(await page.locator('.mesh-pin').count(), 1);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('m');
    assert.equal(await page.evaluate(() => mapper.active && !mapper.editing && byId('mapPanel').hidden), true);
    const pixels = await page.evaluate(() => new Promise(resolve => {
      settings.effect = 'data';
      settings.distortion = 75;
      requestAnimationFrame(() => {
        const gl = projectionView.getContext('webgl');
        const pixel = new Uint8Array(4);
        gl.readPixels(100, projectionView.height - 100, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        resolve(Array.from(pixel));
      });
    }));
    assert.deepEqual(pixels, [255, 255, 255, 255], 'inverted background reaches the projected WebGL output');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.reload();
    await page.waitForFunction(() => typeof settings !== 'undefined' && settings.mirrored && settings.background === '#ffffff' && settings.written === 'MAPPING TEST');
    await page.locator('#mapping').click();
    assert.equal(await page.locator('.mesh-pin').count(), 1);
    console.log('Fullscreen, mirror, inversion, internal point, clean output and persisted calibration pass');

    const mic = await page.evaluate(() => {
      selectSource('mic');
      lastVoice = now - 7990;
      const listening = sourceMode();
      lastVoice = now - 8000;
      const silent = sourceMode();
      speechSession = {speaking:true};
      const resumed = sourceMode();
      speechSession = null;
      setTest(true);
      paint(now);
      const first = autoIndex;
      travel = metrics.width + layout.width + 2 * metrics.padding - 1;
      paint(now + 30);
      return {listening, silent, resumed, first, next:autoIndex, micOff:!speechSession};
    });
    assert.deepEqual(mic, {listening:'mic', silent:'auto', resumed:'mic', first:0, next:1, micOff:true});
    console.log('Eight-second silence, voice return and both automatic texts pass');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

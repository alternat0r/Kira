"""Regenerate the documentation screenshots. Needs: pip install playwright, and Google Chrome."""
import base64, pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
out = root / 'docs' / 'img'
out.mkdir(parents=True, exist_ok=True)
server = subprocess.Popen([sys.executable, '-m', 'http.server', '8766', '--bind', '127.0.0.1'], cwd=root,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

SEED = """() => {
  const { app } = kira;
  app.newDoc();
  app.wb.name = 'Sales 2026';
  const put = (r, c, v, s) => {
    const cell = typeof v === 'string' && v[0] === '=' ? { f: v.slice(1), s } : { v, s };
    app.sheet.cells.set(r * 16384 + c, cell);
  };
  app.change(() => {
    ['Item', 'State', 'Qty', 'Price', 'Total'].forEach((t, c) => put(0, c, t));
    const items = ['Nasi lemak', 'Teh tarik', 'Roti canai', 'Mee goreng', 'Kuih lapis'];
    const states = ['Perak', 'Johor', 'Sabah', 'Kedah'];
    for (let r = 1; r <= 130; r++) {
      put(r, 0, items[r % 5]); put(r, 1, states[r % 4]); put(r, 2, (r * 7) % 23 + 3);
      put(r, 3, 1.5 + (r % 5), { nf: '"RM"#,##0.00' }); put(r, 4, `=C${r + 1}*D${r + 1}`, { nf: '"RM"#,##0.00' });
    }
    app.sheet.colW[0] = 140; app.sheet.colW[4] = 110;
    app.sheet.tables = [{ id: 't', r1: 0, c1: 0, r2: 130, c2: 4, style: 'TableStyleMedium7', header: true, banded: true }];
    app.sheet.freeze = { r: 1, c: 0 };
  });
  app.doc.dirty = false;
}"""

try:
    time.sleep(1)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        page = browser.new_page(viewport={'width': 1200, 'height': 750})
        page.set_default_timeout(10000)
        ev = page.evaluate

        def shot(name, locator=None):
            page.wait_for_timeout(600)
            ev("document.querySelectorAll('.toast').forEach(t => t.remove())")
            (page.locator(locator) if locator else page).screenshot(path=str(out / f'{name}.png'))

        def tab(t):
            page.click(f'#ribbonTabs [role=tab]:has-text("{t}")')

        def close_dialog():
            page.keyboard.press('Escape')
            page.wait_for_timeout(200)

        page.goto('http://127.0.0.1:8766/')
        ev("localStorage.setItem('kira.theme', 'light')")
        page.reload()
        shot('home')
        page.click('#themeToggle')
        shot('home-dark')
        page.click('#themeToggle')

        ev(SEED)
        page.wait_for_timeout(900)
        shot('editor')
        page.locator('.thumb').nth(1).click()
        shot('pages')
        page.locator('.thumb').nth(0).click()

        ev("kira.app.select(1, 2, 130, 2)")
        tab('Home'); page.click('[data-cmd=cf]'); page.get_by_role('menuitem', name='Data bars').click()
        ev("kira.app.select(1, 4, 130, 4)")
        page.click('[data-cmd=cf]'); page.get_by_role('menuitem', name='Colour scale green').click()
        shot('conditional')

        ev("kira.app.select(2, 1)")
        tab('Home'); page.click('[data-cmd=tableStyle]')
        shot('table-dialog', 'dialog')
        close_dialog()

        tab('Formulas'); page.click('[data-cmd=functions]')
        shot('functions', 'dialog')
        close_dialog()

        tab('Data'); page.click('[data-cmd=filter]')
        ev("""(() => { const s = document.querySelector('#stage'); s.scrollTop = 0; })()""")
        page.wait_for_timeout(400)
        box = page.locator('#stage').bounding_box()
        z = ev('kira.grid.zoom')
        page.mouse.click(box['x'] + (46 + 140 + 80 - 9) * z, box['y'] + (22 + 21 - 10) * z)
        shot('filter', 'dialog')
        close_dialog()
        page.click('[data-cmd=filter]')

        ev("kira.app.select(1, 0)")
        page.click('[data-cmd=pivot]')
        page.locator('dialog label:has-text("Rows") select').select_option('0')
        page.locator('dialog label:has-text("Columns") select').select_option('1')
        page.get_by_role('button', name='Create').click()
        page.wait_for_timeout(500)
        shot('pivot')

        ev("kira.app.select(0, 0, 5, 1)")
        ev("kira.app.view.range = null")
        ev("kira.app.select(0, 0, 5, 1)")
        tab('Insert'); page.click('[data-cmd=chart]')
        page.locator('dialog label:has-text("Title") input').fill('Sales by item (RM)')
        page.get_by_role('button', name='Insert', exact=True).click()
        shot('chart')

        picture = ev("""(() => {
          const c = document.createElement('canvas'); c.width = 900; c.height = 600; const g = c.getContext('2d');
          const sky = g.createLinearGradient(0, 0, 0, 600); sky.addColorStop(0, '#1f4a14'); sky.addColorStop(1, '#f2a33a');
          g.fillStyle = sky; g.fillRect(0, 0, 900, 600);
          g.fillStyle = '#ffe3a3'; g.beginPath(); g.arc(450, 330, 110, 0, 7); g.fill();
          g.fillStyle = '#1d4d3f'; g.beginPath(); g.moveTo(0, 600); g.lineTo(0, 440); g.quadraticCurveTo(230, 300, 470, 470); g.quadraticCurveTo(700, 340, 900, 420); g.lineTo(900, 600); g.fill();
          return c.toDataURL('image/png');
        })()""")
        with page.expect_file_chooser() as chooser:
            page.click('[data-cmd=image]')
        chooser.value.set_files({'name': 'view.png', 'mimeType': 'image/png', 'buffer': base64.b64decode(picture.split(',')[1])})
        page.wait_for_selector('.cropbox')
        page.wait_for_timeout(500)
        page.get_by_role('button', name='4:3').click()
        shot('crop', 'dialog')
        close_dialog()

        tab('File'); page.click('[data-cmd=saveVersion]')
        page.locator('dialog input').fill('Before year-end review')
        page.get_by_role('button', name='OK').click()
        page.wait_for_timeout(300)
        page.click('[data-cmd=history]')
        shot('versions', 'dialog')
        browser.close()
finally:
    server.kill()
print('screenshots written to', out)

from playwright.sync_api import sync_playwright
import json
import secrets
import tempfile
from urllib.request import urlopen
from pathlib import Path

folder = Path(tempfile.mkdtemp(prefix="kriyant-layout-"))
print(folder, flush=True)
url = "http://127.0.0.1:3000"
with urlopen("http://127.0.0.1:8000/api/auth/options", timeout=5) as response:
    assert json.load(response)["registration"], (
        "Use a disposable local workstation database."
    )
failures = []
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    w = b.new_page()
    w.set_default_timeout(18000)
    w.route("https://fonts.**/*", lambda r: r.abort())
    w.on("pageerror", lambda err: failures.append(str(err)[:180]))
    w.goto(url + "/operations", wait_until="domcontentloaded")
    w.get_by_text("Create an account").click()
    assert w.locator("header").count() == 0
    w.get_by_label("Full name").fill("Independent QA Reviewer")
    w.get_by_label("Email", exact=True).fill(secrets.token_hex(8) + "@example.invalid")
    w.get_by_label("Password", exact=True).fill(secrets.token_urlsafe(20))
    w.get_by_text("Create account", exact=True).click()
    w.locator(".kr-tabbar").wait_for()
    w.goto(url + "/?view=new", wait_until="domcontentloaded")
    for key, value in (
        ("org", "International Manufacturing Company"),
        ("site", "Plant One"),
        ("line", "Assembly line"),
    ):
        w.locator('[name="' + key + '"]').fill(value)
    w.get_by_text("Continue", exact=True).click()
    w.get_by_text("Discover assets", exact=True).click()
    w.get_by_role("checkbox").first.check()
    w.get_by_text("Connect selected").click()
    w.get_by_text("Receiving", exact=True).wait_for()

    def audit(name):
        for width in (1366, 820, 390, 320):
            w.set_viewport_size({"width": width, "height": 850})
            w.wait_for_timeout(140)
            issues = w.evaluate("""()=>{
    const issues=[];
    if(document.documentElement.scrollWidth>innerWidth)issues.push('width '+document.documentElement.scrollWidth)
    for(const p of document.querySelectorAll('.kr-bar,.kr-tools,.kr-tabbar nav,.kr-commands,.kr-commands>div>div,.kr-title,.kr-model,.kr-top,.kr-pair,.ent-term-bar,.ent-term-actions,main article,main [class*=panelHead],main [class*=grid2],main [class*=header]')){
      const rects=Array.from(p.children).filter(el=>el.offsetWidth>0&&getComputedStyle(el).position!=='absolute').map(el=>el.getBoundingClientRect())
      rects.forEach((a,i)=>{for(const b of rects.slice(i+1))if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)issues.push(p.className+' intersects')})
      if(p.scrollWidth>p.clientWidth+2&&!['auto','scroll'].includes(getComputedStyle(p).overflowX))issues.push(p.className+' cropped '+(p.scrollWidth-p.clientWidth))
    }
    return issues.slice(0,5)
   }""")
            if issues:
                failures.append((name, width, issues))
            if width == 390 or issues:
                w.screenshot(path=folder / f"{name}-{width}.png", timeout=10000)
        w.set_viewport_size({"width": 1366, "height": 850})
        print(name, "checked", flush=True)

    audit("home")
    w.get_by_label("Open terminal", exact=True).click()
    w.locator(".ent-term-input").wait_for()
    audit("terminal")
    w.get_by_label("Close terminal drawer").click()
    for path in (
        "organisation",
        "factory",
        "machine-twin",
        "experience-twin",
        "process-twin",
        "agent-studio",
        "operations",
        "inventory",
        "integrations",
        "intelligence",
        "administration",
        "overview",
        "handover",
        "incidents",
    ):
        w.goto(url + "/" + path, wait_until="domcontentloaded")
        w.locator(".kr-tabbar").wait_for()
        w.wait_for_timeout(650)
        audit(path)
    b.close()
assert not failures, failures

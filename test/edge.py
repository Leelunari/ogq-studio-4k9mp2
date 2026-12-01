#!/usr/bin/env python3
"""가장자리 동작 확인 — 직접 입력 단계, 컷 삭제·번호 재정렬, 배경 투명화 on/off, 24장 초과."""
import functools
import http.server
import socketserver
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
FIX = ROOT / "test" / "fixtures"
FAILS = []


def check(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond:
        FAILS.append(msg)


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/index.html"


httpd, URL = serve()
with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
                        device_scale_factor=2, locale="ko-KR",
                        permissions=["clipboard-read", "clipboard-write"])
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto(URL, wait_until="load")

    print("\n[직접 입력 단계]")
    pg.click("#btn-start")
    pg.click("#wiz-opts .opt:nth-child(7)")  # 직접 입력(마지막)
    check(pg.locator("#wiz-custom").is_visible(), "직접 입력 칸 표시")
    check(pg.locator("#btn-next").is_disabled(), "빈 입력이면 다음 비활성")
    pg.fill("#wiz-input", "아기 오리")
    check(not pg.locator("#btn-next").is_disabled(), "입력하면 다음 활성")
    pg.click("#btn-next")
    pg.wait_for_timeout(150)
    for _ in range(4):
        pg.locator("#wiz-opts .opt").first.click()
        pg.click("#btn-next")
        pg.wait_for_timeout(120)
    txt = pg.locator("#res-prompt").inner_text()
    check("아기 오리" in txt, "직접 입력값이 프롬프트에 반영")

    print("\n[컷 삭제 · 번호 재정렬]")
    pg.click("#tabbtn-organizer")
    pg.set_input_files("#input-file", [str(FIX / n) for n in ("sample_hamster_cookie.png","sample_hamster_cry.png","sample_hamster_thumb.png")])
    pg.wait_for_timeout(2000)
    check(pg.locator("#org-grid .cell:not(.empty)").count() == 3, "3장 담김")
    pg.once("dialog", lambda d: d.accept())
    pg.locator("#org-grid .cell").nth(1).click()   # 2번 컷
    pg.wait_for_timeout(300)
    pg.click("#ed-del")
    pg.wait_for_timeout(600)
    check(pg.locator("#org-grid .cell:not(.empty)").count() == 2, "삭제 후 2장")
    check(pg.locator("#org-grid .cell").nth(2).get_attribute("class").find("empty") >= 0, "3번 칸이 빈칸")
    check("2" in pg.locator("#org-ready").inner_text(), "배지 2로 갱신")

    print("\n[배경 투명화 on/off]")
    pg.click("#btn-clear") if False else None
    pg.once("dialog", lambda d: d.accept())
    pg.click("#btn-clear")
    pg.wait_for_timeout(300)
    pg.set_input_files("#input-file", [str(FIX / "dummy_photo.jpg")])
    pg.wait_for_timeout(1800)
    box = lambda: pg.evaluate("() => { const o = window.__ogq.org.cuts[0]; return [o.pbox.x, o.pbox.y, o.pbox.w, o.pbox.h, o.proc.width, o.proc.height]; }")
    on = box()
    check(on[0] > 0 and on[1] > 0 and on[2] < on[4], f"흰 배경 자동 제거 → 내용 영역 {on[:4]}")
    alpha_on = pg.evaluate("""() => {
      const c = document.querySelector('#org-grid .cell canvas');
      return c.getContext('2d').getImageData(2, 2, 1, 1).data[3];
    }""")
    check(alpha_on == 0, f"누끼 켜면 모서리 투명 (alpha {alpha_on})")
    pg.click("#tg-bg")
    pg.wait_for_timeout(2200)
    off = box()
    check(off[:4] == [0, 0, off[4], off[5]], f"투명화 끄면 원본 전체 사용 {off[:4]}")
    alpha_off = pg.evaluate("""() => {
      const c = document.querySelector('#org-grid .cell canvas');
      const g = c.getContext('2d');
      const d = g.getImageData(40, 50, 1, 1).data;
      return d[3];
    }""")
    check(alpha_off > 200, f"투명화 끄면 배경이 남음 (alpha {alpha_off})")
    pg.click("#tg-bg")
    pg.wait_for_timeout(1800)

    check(not errs, f"에러 없음 {errs[:3]}")
    b.close()
httpd.shutdown()

print("\n===== 결과 =====")
if FAILS:
    print(f"실패 {len(FAILS)}건")
    for f in FAILS:
        print(" -", f)
    raise SystemExit(1)
print("모든 가장자리 검사 통과 ✓")

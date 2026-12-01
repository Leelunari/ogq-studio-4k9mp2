#!/usr/bin/env python3
"""OGQ 이모티콘 스튜디오 E2E (모바일 390×844 + 데스크톱)

- 콘솔/페이지 에러 0건
- 외부 네트워크 요청 0건(같은 출처만)
- 탭1: 5단계 완주 → 프롬프트 생성·복사
- 탭2: 카테고리 25/9/6개, 손글씨 문구 포함 복사
- 탭3: PNG 4장 업로드 → 어둡게 → 키라인 → 문구 → ZIP(740×640/240/96) 검증
스크린샷은 screens/ 에 저장.
"""
import io
import json
import os
import sys
import tempfile
import threading
import functools
import http.server
import socketserver
import zipfile
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SCREENS = ROOT / "screens"
FIX = ROOT / "test" / "fixtures"
SCREENS.mkdir(exist_ok=True)

TARGET = sys.argv[1] if len(sys.argv) > 1 else None  # 배포 URL이면 넘겨 주세요
MODE = sys.argv[2] if len(sys.argv) > 2 else "all"    # all | mobile | desktop

FAILS = []


def check(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond:
        FAILS.append(msg)


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/index.html"


def watch(pg, bucket):
    def on_console(m):
        if m.type in ("error", "warning"):
            bucket["console"].append(f"{m.type}: {m.text}")

    def on_error(e):
        bucket["pageerror"].append(str(e))

    def on_req(r):
        u = r.url
        if u.startswith("blob:") or u.startswith("data:"):
            return
        if not (u.startswith("http://127.0.0.1") or u.startswith("https://leelunari.github.io")
                or u.startswith("https://api.github.com")):
            bucket["external"].append(u)

    pg.on("console", on_console)
    pg.on("pageerror", on_error)
    pg.on("request", on_req)


def tab1(pg):
    print("\n[탭 1 · 캐릭터 프롬프트]")
    pg.goto(URL, wait_until="load")
    pg.wait_for_timeout(400)
    check(pg.locator("#maker-intro").is_visible(), "인트로 카드 표시")
    pg.screenshot(path=str(SCREENS / "tab1_maker.jpg"))
    pg.click("#btn-start")
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(SCREENS / "tab1_wizard.jpg"))
    steps = [
        ("햄스터", None),
        ("손그림 굵은 외곽선", None),
        ("무념무상 시크", None),
        ("크림/베이지", None),
        ("육아/엄마", None),
    ]
    for i, (label, _) in enumerate(steps):
        check(pg.locator("#wiz-step-num").inner_text().replace(" ", "") == f"{i+1}/5", f"{i+1}/5 진행 표시")
        pg.locator(".opt", has_text=label).first.click()
        if i == 4:
            check("프롬프트 만들기" in pg.locator("#btn-next").inner_text(), "마지막 단계 버튼 라벨")
        pg.click("#btn-next")
        pg.wait_for_timeout(120)
    pg.wait_for_timeout(300)
    check(pg.locator("#maker-result").is_visible(), "완료 화면 표시")
    text = pg.locator("#res-prompt").inner_text()
    check("손그림" in text and "흰색" in text and "기준 도안" in text, "프롬프트에 손그림·흰 배경·기준 도안 지시 포함")
    check("햄스터" in text and "육아" in text, "선택값이 프롬프트에 반영")
    pg.click("#btn-copy-char")
    pg.wait_for_timeout(300)
    check("복사" in pg.locator("#toast").inner_text(), "복사 토스트 표시")
    clip = pg.evaluate("navigator.clipboard.readText().catch(()=> '')")
    if clip:
        check(clip.strip() == text.strip(), "클립보드 내용 = 화면 프롬프트")
    # 새로고침 후에도 저장된 캐릭터 유지
    pg.reload(wait_until="load")
    pg.wait_for_timeout(400)
    check(pg.locator("#maker-saved").is_visible(), "새로고침 후 저장된 캐릭터 카드")
    pg.locator("#maker-saved .go").click()
    pg.wait_for_timeout(400)
    pg.screenshot(path=str(SCREENS / "tab1_result.jpg"))
    return text


def tab2(pg):
    print("\n[탭 2 · 포즈]")
    pg.click("#tabbtn-poses")
    pg.wait_for_timeout(300)
    counts = {}
    for key, label, expect in (("daily", "일상·감정", 25), ("blog", "블로그 정보", 9), ("deco", "라인·데코", 6)):
        pg.locator(".cat", has_text=label).first.click()
        pg.wait_for_timeout(200)
        n = pg.locator("#pose-list .pose").count()
        counts[key] = n
        check(n == expect, f"{label} 장면 {n}개 (기대 {expect})")
    check("6개 장면" in pg.locator("#pose-count").inner_text(), "장면 수 표시")
    # 손글씨 문구 → 복사
    pg.locator(".cat", has_text="일상·감정").first.click()
    pg.fill("#pose-phrase", "오늘도 화이팅!")
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(SCREENS / "tab2_poses.jpg"))
    pg.locator("#pose-list .pose").first.locator(".btn-copy").click()
    pg.wait_for_timeout(300)
    check("복사" in pg.locator("#toast").inner_text(), "포즈 프롬프트 복사 토스트")
    clip = pg.evaluate("navigator.clipboard.readText().catch(()=> '')")
    check("오늘도 화이팅!" in clip, "복사문에 손글씨 문구 포함")
    check("햄스터" in clip and "빼꼼" in clip, "복사문에 캐릭터·장면 포함")
    if not clip:
        print("    (클립보드 읽기 불가 — 토스트로만 확인)")


def export_zip(pg, tag):
    print("\n[탭 3 · 정리기]")
    pg.click("#tabbtn-organizer")
    pg.wait_for_timeout(200)
    check(pg.locator("#emptystate").is_visible(), "이미지 없을 때 안내 카드")
    pg.set_input_files("#input-file", [str(FIX / f"dummy_{i}.png") for i in (1, 2, 3, 4)])
    pg.wait_for_timeout(2500)
    check(pg.locator("#org-grid .cell:not(.empty)").count() == 4, "4장 업로드 → 4칸 채움")
    check("4" in pg.locator("#org-ready").inner_text(), "N/24 배지 갱신")
    check(pg.locator("#org-grid .cell .cmain").count() == 1, "대표 배지 1개")
    check(not pg.locator("#btn-export").is_disabled(), "내보내기 버튼 활성화")
    # 어둡게 + 키라인
    pg.click("#seg-dark")
    pg.wait_for_timeout(200)
    check("dark" in (pg.get_attribute("#panel-organizer", "class") or ""), "어둡게 모드 적용")
    check(pg.get_attribute("#tg-keyline", "aria-pressed") == "true", "키라인 기본 켜짐")
    pg.click("#tg-keyline")
    pg.wait_for_timeout(200)
    check(pg.get_attribute("#tg-keyline", "aria-pressed") == "false", "키라인 토글 꺼짐")
    pg.click("#tg-keyline")
    pg.wait_for_timeout(200)
    check(pg.get_attribute("#tg-keyline", "aria-pressed") == "true", "키라인 다시 켜짐")
    # 편집 시트: 손글씨 문구
    pg.locator("#org-grid .cell").first.click()
    pg.wait_for_timeout(400)
    check(pg.locator("#editor").is_visible(), "컷 편집 시트 열림")
    pg.fill("#ed-text", "안녕!")
    pg.click("#ed-pos button[data-pos='bottom']")
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(SCREENS / "tab3_editor.png"))
    pg.click("#ed-close")
    pg.wait_for_timeout(300)
    check("✍️" in pg.locator("#org-grid .cell").first.inner_text(), "셀에 문구 배지 표시")
    # 대표 변경: 3번 컷을 대표로
    pg.locator("#org-grid .cell").nth(2).click()
    pg.wait_for_timeout(300)
    pg.click("#ed-main")
    pg.wait_for_timeout(300)
    pg.click("#ed-close")
    pg.wait_for_timeout(300)
    check(pg.locator("#org-grid .cell").nth(2).locator(".cmain").count() == 1, "3번 컷이 대표로 변경")
    pg.wait_for_timeout(2400)
    pg.screenshot(path=str(SCREENS / "tab3_organizer_dark.jpg"))
    # 손글씨 색을 보라로 바꾸면 ZIP에서 보라 픽셀로 확인할 수 있어요 (스크린샷은 이미 촬영)
    pg.locator("#org-grid .cell").first.click()
    pg.wait_for_timeout(300)
    pg.click("#ed-colors button[data-color='#7A5AF8']")
    pg.wait_for_timeout(200)
    pg.click("#ed-close")
    pg.wait_for_timeout(300)
    # ZIP
    with pg.expect_download(timeout=60000) as dl_info:
        pg.click("#btn-export")
        pg.wait_for_timeout(200)
    dl = dl_info.value
    out = FIX.parent / f"out_{tag}.zip"
    dl.save_as(str(out))
    check(dl.suggested_filename.startswith("ogq-emoticon-4cut"), f"ZIP 파일명 {dl.suggested_filename}")
    zf = zipfile.ZipFile(io.BytesIO(out.read_bytes()))
    names = zf.namelist()
    check(names[:4] == ["01.png", "02.png", "03.png", "04.png"], f"스티커 이름 01~04: {names[:4]}")
    check("main_240x240.png" in names and "tab_96x74.png" in names, "메인·탭 이미지 포함")
    sizes = {"01.png": (740, 640), "02.png": (740, 640), "03.png": (740, 640), "04.png": (740, 640),
             "main_240x240.png": (240, 240), "tab_96x74.png": (96, 74)}
    for name, size in sizes.items():
        im = Image.open(io.BytesIO(zf.read(name)))
        check(im.size == size and im.mode == "RGBA", f"{name} {im.size} {im.mode}")
        if name == "01.png":
            check(im.getpixel((0, 0))[3] == 0, "01.png 모서리 투명")
            alpha = im.getchannel("A")
            bbox = alpha.getbbox()
            check(bbox is not None and bbox[2] - bbox[0] > 300, f"01.png 내용 영역 {bbox}")
    # 손글씨 문구가 실제로 그려졌는지 — 보라색 글자 픽셀로 확인
    im1 = Image.open(io.BytesIO(zf.read("01.png"))).convert("RGBA")
    def violet(im, box=None):
        tgt = im.crop(box) if box else im
        return sum(1 for p in tgt.getdata() if p[3] > 40 and p[2] > 140 and p[0] < 170 and p[1] < 120)
    v_all = violet(im1)
    v_bottom = violet(im1, (0, 400, 740, 640))
    check(v_all > 200, f"보라색 손글씨 글자가 그려짐 ({v_all}px)")
    check(v_bottom == v_all, f"글자가 모두 아래쪽에 위치 ({v_bottom}/{v_all})")
    im1.save(str(SCREENS / "export_01_sample.png"))
    im2 = Image.open(io.BytesIO(zf.read("main_240x240.png"))).convert("RGBA")
    im2.save(str(SCREENS / "export_main_sample.png"))
    out.unlink(missing_ok=True)
    return names


def badge24(b, tmpdir):
    print("\n[탭 3 · 24장 준비 배지]")
    files = []
    for i in range(24):
        src = FIX / f"dummy_{i % 4 + 1}.png"
        dst = Path(tmpdir) / f"set_{i+1:02d}.png"
        dst.write_bytes(src.read_bytes())
        files.append(str(dst))
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True, locale="ko-KR")
    pg = ctx.new_page()
    pg.goto(URL, wait_until="load")
    pg.click("#tabbtn-organizer")
    pg.set_input_files("#input-file", files)
    pg.wait_for_timeout(9000)
    n = pg.locator("#org-grid .cell:not(.empty)").count()
    check(n == 24, f"24장 모두 담김 ({n})")
    txt = pg.locator("#org-ready").inner_text()
    cls = pg.get_attribute("#org-ready", "class") or ""
    check("24장 준비" in txt and "ok" in cls, f"24장 준비 배지 초록 강조 ({txt})")
    check(pg.locator("#org-grid .cell").count() == 24, "그리드 24칸 유지")
    pg.screenshot(path=str(SCREENS / "tab3_organizer_24.jpg"))
    ctx.close()


def main():
    httpd = None
    global URL
    if TARGET:
        URL = TARGET
    else:
        httpd, URL = serve()
    print("URL:", URL)
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--no-sandbox", "--disable-gpu"])
        results = {}
        if MODE in ("all", "mobile"):
            ctx = b.new_context(
                viewport={"width": 390, "height": 844}, device_scale_factor=2,
                is_mobile=True, has_touch=True, locale="ko-KR",
                permissions=["clipboard-read", "clipboard-write"],
            )
            bucket = {"console": [], "pageerror": [], "external": []}
            pg = ctx.new_page()
            watch(pg, bucket)
            tab1(pg)
            tab2(pg)
            names = export_zip(pg, "mobile")
            results["mobile"] = (bucket, names)
            print("\n[검사] 콘솔 경고/에러:", bucket["console"] or "없음")
            print("[검사] 페이지 에러:", bucket["pageerror"] or "없음")
            print("[검사] 외부 요청:", bucket["external"] or "없음")
            check(not bucket["pageerror"], "페이지 에러 0건")
            check(len(bucket["console"]) == 0, "콘솔 경고·에러 0건")
            check(len(bucket["external"]) == 0, "외부 요청 0건")
            ctx.close()
        if MODE in ("all", "desktop"):
            ctx = b.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR",
                                permissions=["clipboard-read", "clipboard-write"])
            bucket = {"console": [], "pageerror": [], "external": []}
            pg = ctx.new_page()
            watch(pg, bucket)
            pg.goto(URL, wait_until="load")
            pg.wait_for_timeout(400)
            pg.screenshot(path=str(SCREENS / "tab1_desktop.jpg"))
            pg.click("#tabbtn-organizer")
            pg.set_input_files("#input-file", [str(FIX / "dummy_1.png"), str(FIX / "dummy_2.png"),
                                               str(FIX / "dummy_3.png"), str(FIX / "dummy_4.png")])
            pg.wait_for_timeout(2200)
            cols = pg.evaluate("getComputedStyle(document.querySelector('#org-grid')).gridTemplateColumns.split(' ').length")
            check(cols == 4, f"데스크톱 그리드 4열 ({cols})")
            pg.screenshot(path=str(SCREENS / "tab3_desktop.jpg"))
            check(not bucket["pageerror"], "데스크톱 페이지 에러 0건")
            check(len(bucket["external"]) == 0, "데스크톱 외부 요청 0건")
            check(len(bucket["console"]) == 0, f"데스크톱 콘솔 경고·에러 0건 {bucket['console'][:3]}")
            ctx.close()
        with tempfile.TemporaryDirectory() as td:
            badge24(b, td)
        b.close()
    if httpd:
        httpd.shutdown()

    print("\n===== 결과 =====")
    if FAILS:
        print(f"실패 {len(FAILS)}건")
        for f in FAILS:
            print(" -", f)
        sys.exit(1)
    print("모든 검사 통과 ✓")


if __name__ == "__main__":
    main()

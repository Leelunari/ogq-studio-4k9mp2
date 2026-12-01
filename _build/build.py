#!/usr/bin/env python3
# index.html = template.html + styles.css + data.js + app.js (+ 히어로/예시 이미지 인라인)
import base64
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parent

tpl = (here / "template.html").read_text(encoding="utf-8")
css = (here / "styles.css").read_text(encoding="utf-8")
data = (here / "data.js").read_text(encoding="utf-8")
app = (here / "app.js").read_text(encoding="utf-8")


def data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


hero_uri = data_uri(here / "art" / "hero.webp", "image/webp")
strip_uri = data_uri(here / "art" / "style_strip.webp", "image/webp")

for name, body in (("styles.css", css), ("data.js", data), ("app.js", app)):
    if "</script" in body.lower():
        raise SystemExit(f"{name}에 </script> 문자열이 있어 인라인으로 넣을 수 없습니다")

out = (tpl
       .replace("/*__STYLES__*/", css.rstrip())
       .replace("/*__DATA__*/", data.rstrip())
       .replace("/*__APP__*/", app.rstrip())
       .replace("__HERO__", hero_uri)
       .replace("__STRIP__", strip_uri))

for token in ("__HERO__", "__STRIP__"):
    if token in out:
        raise SystemExit(f"{token} 자리표시자가 남아 있습니다")

(root / "index.html").write_text(out, encoding="utf-8")
print(f"index.html: {len(out):,} bytes (hero {len(hero_uri)//1024}KB + strip {len(strip_uri)//1024}KB)")

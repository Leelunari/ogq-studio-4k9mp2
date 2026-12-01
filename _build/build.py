#!/usr/bin/env python3
# index.html = template.html + styles.css + data.js + app.js
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parent

tpl = (here / "template.html").read_text(encoding="utf-8")
css = (here / "styles.css").read_text(encoding="utf-8")
data = (here / "data.js").read_text(encoding="utf-8")
app = (here / "app.js").read_text(encoding="utf-8")

for name, body in (("styles.css", css), ("data.js", data), ("app.js", app)):
    if "</script" in body.lower():
        raise SystemExit(f"{name}에 </script> 문자열이 있어 인라인으로 넣을 수 없습니다")

out = (tpl
       .replace("/*__STYLES__*/", css.rstrip())
       .replace("/*__DATA__*/", data.rstrip())
       .replace("/*__APP__*/", app.rstrip()))

(root / "index.html").write_text(out, encoding="utf-8")
print(f"index.html: {len(out):,} bytes")

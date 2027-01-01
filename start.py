"""Обновляет список дат и запускает сайт: python start.py
Только обновить список (для хостинга): python start.py --update"""
import functools, http.server, json, re, sys, webbrowser
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).parent

def update():
    files = []
    for path in (ROOT / "data").glob("*.kmz"):
        try:
            if not re.fullmatch(r"\d\d\.\d\d\.\d{4}", path.stem):
                raise ValueError
            datetime.strptime(path.stem, "%d.%m.%Y")
            files.append(path.name)
        except ValueError:
            print("Пропущен (нужно имя дд.мм.гггг.kmz):", path.name)
    files.sort(key=lambda f: datetime.strptime(f[:10], "%d.%m.%Y"))
    (ROOT / "data" / "index.json").write_text(json.dumps(files), encoding="utf-8")
    print("Дат найдено:", len(files))

class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] == "/data/index.json":
            update()  # новые файлы видны после обновления страницы
        super().do_GET()

update()
if "--update" not in sys.argv:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 8000), functools.partial(Handler, directory=str(ROOT)))
    print("Сайт: http://127.0.0.1:8000  (остановить: Ctrl+C)")
    webbrowser.open("http://127.0.0.1:8000")
    server.serve_forever()

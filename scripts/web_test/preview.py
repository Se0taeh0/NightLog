"""Local-only preview. Run from NightLog with Python 3.11."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / "web"
VIDEOS = {p.stem for p in (WEB / "media").glob("*.mp4")}


class Preview(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def do_GET(self):
        name = self.path[1:]
        if name.startswith("check-") and name[6:] in VIDEOS | {"chain","live","tight","ok","feed"}:
            scene = name[6:]
            html = (WEB / "index.html").read_text(encoding="utf8")
            test = """<script>
            window.addEventListener('load', async () => {
              const scene = 'SCENE';
              while (!CITY || !ROADS.length) await new Promise(resolve=>setTimeout(resolve,50));
              if (['tight','ok','feed'].includes(scene)) {
                playing=false;
                T=scene==='tight'?223:227;
                rebuild();
                const entry=[...document.querySelectorAll('#feed li')].find(li=>li.textContent.includes(scene==='tight'?'21:43':'21:47'));
                if (scene!=='feed') entry.click();
              } else if (scene === 'chain') {
                playing=false;
                T=330;
                await rebuildChain();
                await document.querySelector('#verify').onclick();
                document.querySelector('#chain').scrollIntoView(false);
              } else if (scene === 'live') setLive(true);
              else await openCam(EVENTS.find(e=>e.cam?.v===scene) ||
                {t:223,s:'B',k:'fix',cam:{v:scene,mode:'ok'}});
            });
            </script>""".replace("SCENE",scene)
            return self.send_html(html.replace("</body>",test+"</body>").encode())
        if name not in VIDEOS | {"_mock"}:
            return super().do_GET()
        html = (WEB / "index.html").read_text(encoding="utf8")
        dialog = html[html.index('<dialog id="cam">'):html.index("</dialog>")+9]
        source = "pocha1" if name == "_mock" else name
        body = f"""<!doctype html><html lang="ko"><meta charset="utf-8">
        <title>평면도 시험 · {name}</title><link rel="stylesheet" href="style.css">
        <link rel="stylesheet" href="geo.css">{dialog}
        <script src="geo.js"></script><script type="module">
        const c = await Geo.load({{cam:{{v:'{name}',mode:'ok'}}}},()=>null);
        document.querySelector('#camTitle').textContent = '{name} · 평면도 시험';
        if (!c.g) document.body.textContent='평면 파일 또는 인식 파일 없음 / poor';
        else {{
          Geo.mount(c);
          const vid=document.querySelector('#vid');
          vid.src='media/{source}.mp4';
          document.querySelector('#cam').showModal();
          document.querySelector('#camClose').onclick=()=>document.querySelector('#cam').close();
          function tick() {{
            Geo.draw(c,vid,document.querySelector('#ov'));
            requestAnimationFrame(tick);
          }}
          tick();
        }}</script></html>""".encode()
        self.send_html(body)

    def send_html(self,body):
        self.send_response(200)
        self.send_header("Content-Type","text/html; charset=utf-8")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    import sys
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv)>1 else 8766), Preview).serve_forever()

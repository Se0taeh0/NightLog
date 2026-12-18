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
        if name.startswith("phone-") and name[6:] in {"intro","scene","sources","mobile","ok","sceneEnd"}:
            # Chrome desktop has a minimum window width. Use a real 390px viewport instead of cropping it.
            page = f"""<!doctype html><meta charset="utf-8"><style>body{{margin:0;background:#101622}}
              iframe{{display:block;border:0}}</style><iframe width="390" height="844" src="/check-{name[6:]}"></iframe>"""
            return self.send_html(page.encode())
        if name.startswith("check-") and name[6:] in VIDEOS | {
            "chain","live","tight","ok","feed","gu","owner","resident","council",
            "intro","scene","sources","privacy","mobile","race","title","report","sceneEnd","walk","reopen"
        }:
            scene = name[6:]
            html = (WEB / "index.html").read_text(encoding="utf8")
            test = """<script>
            window.addEventListener('load', async () => {
              const scene = 'SCENE';
              while (!CITY || !ROADS.length) await new Promise(resolve=>setTimeout(resolve,50));
              const select = r => document.querySelector('[data-role="'+r+'"]').click();
              if (['intro','scene','sceneEnd'].includes(scene)) {
                if (scene!=='intro') await document.querySelector('#introScene').onclick();
                if (scene==='sceneEnd') document.querySelector('.judge').scrollIntoView(false);
                return;
              }
              document.querySelector('#introClose').click();
              playing=false;
              T=scene==='resident'?390:scene==='tight'?223:['ok','feed'].includes(scene)?227:330;
              if (scene==='walk' || scene==='reopen') T=scene==='walk'?270:281;
              select(['gu','owner','resident','council'].includes(scene)?scene:
                ['tight','ok','feed','chain','race'].includes(scene)?'owner': ['privacy','sources','mobile','title','report'].includes(scene)?'gu':'council');
              if (scene==='title') {
                const msg=document.createElement('div');
                msg.className='toast';
                msg.textContent='시험용 DOM 확인 · 구청 핀 title = '+markers.B.getElement().title;
                document.querySelector('#toasts').append(msg);
                return;
              }
              if (scene==='report') {
                // Render the button's actual target inside the screenshot instead of opening another tab.
                window.open=url=>{
                  if (!url.startsWith('report.html#')) return;
                  const report=document.createElement('iframe');
                  report.style='position:fixed;inset:12% 10% 0;width:80%;height:88%;background:white;z-index:2000';
                  report.src=url;
                  document.body.append(report);
                };
                document.querySelector('#report').click();
                return;
              }
              if (['gu','owner','resident','council','mobile'].includes(scene)) return;
              if (scene==='sources') {
                document.querySelector('details.src').open=true;
                if (innerWidth<500) document.querySelector('#city').scrollIntoView();
                return;
              }
              if (scene==='privacy' || scene==='race') {
                if (scene==='race') { openStore('B'); select('gu'); }
                else {
                  markers.B.fire('click');
                  document.querySelector('#feed li.out').click();
                  document.querySelector('details.src').open=true;
                  document.querySelector('.localData button')?.click();
                }
                return;
              }
              if (['tight','ok','feed'].includes(scene)) {
                const entry=[...document.querySelectorAll('#feed li')].find(li=>li.textContent.includes(scene==='tight'?'21:43':'21:47'));
                if (scene!=='feed') entry.click();
              } else if (scene === 'chain') {
                playing=false;
                T=330;
                while (!phone.length || phone.length!==chain.length) await new Promise(resolve=>setTimeout(resolve,50));
                await document.querySelector('#verify').onclick();
                document.querySelector('#chain').scrollIntoView(false);
              } else if (scene === 'live') setLive(true);
              else {
                const event = ['walk','reopen'].includes(scene) ? EVENTS.find(e=>e.t===T) : EVENTS.find(e=>e.cam?.v===scene);
                if (event) [...document.querySelectorAll('#feed li')].find(li=>li.textContent.includes(hhmm(event.t))).click();
                else await openCam({t:223,s:'B',k:'fix',cam:{v:scene,mode:'ok'}});
              }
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

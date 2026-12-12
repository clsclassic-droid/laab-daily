import http.server, threading, socketserver, os, json, functools
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    h.log_message = lambda *a, **k: None
    class S(socketserver.TCPServer): allow_reuse_address = True
    s = S(("127.0.0.1", 0), h); threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, s.server_address[1]
def open_page(p, seed, rpc, url_path, bundle, route_pat):
    s, port = serve()
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 820, "height": 1100})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.add_init_script("window.__seed=%s;window.__rpc=%s;" % (json.dumps(seed), json.dumps(rpc)))
    pg.on("dialog", lambda d: d.accept())
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1") else r.abort())   # ลงทะเบียนก่อน (อันหลังสุดมีสิทธิ์ก่อน)
    pg.route(route_pat, lambda r: r.fulfill(path=bundle, content_type="application/javascript"))
    pg.goto("http://127.0.0.1:%d%s" % (port, url_path)); return b, pg, errs

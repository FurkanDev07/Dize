"""Dize → Sunucular → Python dosyası. Yalnızca standart kitaplık gerekir."""
import json
import os
import platform
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Durum(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != '/':
            self.send_error(404)
            return
        veri = {
            'proje': 'Palet Studio',
            'durum': 'Çalışıyor',
            'python': platform.python_version(),
            'adres': self.server.server_address[0],
            'port': self.server.server_port,
        }
        cevap = json.dumps(veri, ensure_ascii=False, indent=2).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(cevap)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(cevap)


if __name__ == '__main__':
    adres = os.environ.get('HOST', '127.0.0.1')
    port = int(os.environ.get('PORT', '8000'))
    if adres != '127.0.0.1':
        raise SystemExit('Bu örnek yalnızca 127.0.0.1 üzerinde çalışır.')
    with ThreadingHTTPServer((adres, port), Durum) as sunucu:
        print(f'Palet Studio hazır: http://{adres}:{port}/')
        sunucu.serve_forever()

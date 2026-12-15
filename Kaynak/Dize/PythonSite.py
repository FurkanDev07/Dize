"""Dize'nin tek EXE içine gömülen, sadece yerel Python HTTP önizlemesi."""
import os
import socket
import stat
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(sys.argv[1])
PORT = int(sys.argv[2])
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
# Komşu yapılandırmalar, sanal ortamlar, betikler ve özel dosyalar servis edilmez.
WEB = set(("html htm css js mjs cjs json map txt md csv xml webmanifest wasm svg svgz "
           "woff woff2 ttf otf png jpg jpeg webp apng gif avif bmp ico jfif jpe "
           "mp4 m4v webm ogv mov mkv mp3 ogg wav vtt pdf").split())


def visible(path):
    record = path.lstat()
    flags = getattr(record, 'st_file_attributes', 0)
    return not stat.S_ISLNK(record.st_mode) and not flags & 0x406  # hidden, system, reparse point


class Preview(SimpleHTTPRequestHandler):
    server_version = 'Dize'
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{
        '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
        '.wasm': 'application/wasm', '.html': 'text/html', '.svg': 'image/svg+xml'
    })
    sys_version = ''
    timeout = 10

    def log_message(self, *unused):
        pass

    def log_request(self, code='-', size='-'):
        # Terminale URL sorgusu veya denetim karakteri aktarma.
        name = unquote(getattr(self, 'path', '').partition('?')[0][:360])
        method = self.command if self.command in ('GET', 'HEAD') else '-'
        print(f'{code}  {method}  {name!r}', flush=True)

    def resolve(self):
        raw = unquote(self.path.partition('?')[0], errors='strict')
        if not raw.startswith('/') or any(ch in raw for ch in ('\\', ':', '\0')):
            return None
        if raw.endswith('/'):
            raw += 'index.html'
        path = ROOT
        if not visible(path):
            return None
        for part in raw[1:].split('/'):
            if not part or part.startswith('.') or part.endswith('.') or part.strip() != part:
                return None
            if part.lower() in ('venv', 'node_modules', '__pycache__') or any(ord(ch) < 32 for ch in part):
                return None
            path = path / part
            if not visible(path):
                return None
        if path.suffix[1:].lower() not in WEB or not path.is_file():
            return None
        return path

    def send_head(self):
        hosts = self.headers.get_all('Host', [])
        if len(hosts) != 1 or hosts[0].lower() not in HOSTS:
            self.send_error(403)
            return None
        try:
            path = self.resolve()
            file = path.open('rb') if path else None
        except (OSError, ValueError, UnicodeError):
            file = None
        if file is None:
            self.send_error(404)
            return None
        try:
            self.send_response(200)
            self.send_header('Content-Type', self.guess_type(str(path)))
            self.send_header('Content-Length', str(os.fstat(file.fileno()).st_size))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.end_headers()
            return file
        except Exception:
            file.close()
            raise


class LocalHTTP(ThreadingHTTPServer):
    allow_reuse_address = os.name != 'nt'

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        elif os.name != 'nt':
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        # Yerel önizleme için ana bilgisayar adı çözümlemesine ihtiyaç yok.
        self.socket.bind(self.server_address)
        self.server_name, self.server_port = self.socket.getsockname()


with LocalHTTP(('127.0.0.1', PORT), Preview) as server:
    print(f'DIZE_HTTP_READY {PORT}', flush=True)
    server.serve_forever()

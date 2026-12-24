#!/usr/bin/env python3
"""Local CONNECT proxy for the current GitHub IPv4 outage.
For github.com, prefer addresses that pass a real TLS+HTTP health check.
Other hosts use normal DNS. Traffic is only relayed, never inspected/stored.
"""
import socket, socketserver, ssl, threading
LISTEN = ("127.0.0.1", 18080)
GITHUB_IPS = [
    "20.205.243.166", "20.26.156.215", "20.207.73.82",
    "20.233.83.145", "140.82.114.4", "140.82.113.4", "20.200.245.247",
]

def healthy_github(ip):
    try:
        raw = socket.create_connection((ip, 443), timeout=3)
        ctx = ssl.create_default_context()
        s = ctx.wrap_socket(raw, server_hostname="github.com")
        s.settimeout(3)
        s.sendall(b"HEAD /login/device HTTP/1.1\r\nHost: github.com\r\nUser-Agent: curl/8\r\nAccept: */*\r\nConnection: close\r\n\r\n")
        data = s.recv(512)
        s.close()
        return data.startswith(b"HTTP/") and (b" 302 " in data or b" 200 " in data or b" 301 " in data or b" 303 " in data)
    except OSError:
        return False

def connect_target(host, port):
    if host == "github.com":
        for ip in GITHUB_IPS:
            if not healthy_github(ip):
                print("unhealthy github.com", ip, flush=True)
                continue
            try:
                s = socket.create_connection((ip, port), timeout=3)
                print("connect github.com", ip, flush=True)
                return s
            except OSError as e:
                print("connect-failed github.com", ip, type(e).__name__, flush=True)
        raise OSError("no healthy github.com ip")
    s = socket.create_connection((host, port), timeout=15)
    print("connect", host, port, flush=True)
    return s

class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        line = self.rfile.readline(65536).decode("latin1")
        if not line: return
        try: method, target, _ = line.split()
        except ValueError:
            self.wfile.write(b"HTTP/1.1 400 Bad Request\r\n\r\n"); return
        while True:
            h = self.rfile.readline(65536)
            if h in (b"\r\n", b"\n", b""): break
        if method != "CONNECT":
            self.wfile.write(b"HTTP/1.1 405 Method Not Allowed\r\n\r\n"); return
        host, _, port = target.rpartition(":")
        port = int(port or 443)
        try:
            up = connect_target(host, port)
        except OSError as e:
            print("connect-give-up", host, e, flush=True)
            self.wfile.write(b"HTTP/1.1 502 Bad Gateway\r\n\r\n"); return
        up.settimeout(None)
        self.wfile.write(b"HTTP/1.1 200 Connection Established\r\n\r\n"); self.wfile.flush()
        def pump(src, dst):
            try:
                while True:
                    data = src.recv(65536)
                    if not data: break
                    dst.sendall(data)
            except OSError:
                pass
            try: dst.shutdown(socket.SHUT_WR)
            except OSError: pass
        t = threading.Thread(target=pump, args=(up, self.connection), daemon=True); t.start()
        pump(self.connection, up)
        t.join(timeout=5)

class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

if __name__ == "__main__":
    with Server(LISTEN, Handler) as s:
        print("proxy listening on", LISTEN, flush=True)
        s.serve_forever()

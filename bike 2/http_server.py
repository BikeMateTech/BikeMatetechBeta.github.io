import http.server
import socketserver
import json
import os
import secrets

# 简单的服务器端配置和登录验证
PORT = 8080
LOGIN_EMAIL = os.getenv('BIKEMATE_LOGIN_EMAIL', 'user@example.com')
LOGIN_PASSWORD = os.getenv('BIKEMATE_LOGIN_PASSWORD', 'ChangeMe123!')
AMAP_API_KEY = os.getenv('AMAP_API_KEY', '')


class BikeRequestHandler(http.server.SimpleHTTPRequestHandler):
    def _send_json(self, payload, status=200):
        encoded = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(encoded)))
        origin = self.headers.get('Origin')
        if origin:
            self.send_header('Access-Control-Allow-Origin', origin)
        self.end_headers()
        self.wfile.write(encoded)

    def do_OPTIONS(self):
        if self.path.startswith('/api/'):
            self.send_response(204)
            origin = self.headers.get('Origin')
            if origin:
                self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
            self.end_headers()
        else:
            super().do_OPTIONS()

    def do_POST(self):
        if self.path == '/api/login':
            content_length = int(self.headers.get('Content-Length', 0))
            raw_body = self.rfile.read(content_length) if content_length else b''
            try:
                data = json.loads(raw_body.decode('utf-8'))
            except json.JSONDecodeError:
                self._send_json({'message': '无效的JSON请求'}, status=400)
                return

            email = data.get('email', '')
            password = data.get('password', '')
            if email == LOGIN_EMAIL and password == LOGIN_PASSWORD:
                token = secrets.token_urlsafe(32)
                self._send_json({'token': token})
            else:
                self._send_json({'message': '账号或密码错误'}, status=401)
        else:
            super().do_POST()

    def do_GET(self):
        if self.path == '/api/config':
            self._send_json({'amapKey': AMAP_API_KEY})
        else:
            super().do_GET()


with socketserver.TCPServer(("0.0.0.0", PORT), BikeRequestHandler) as httpd:
    print(f"HTTP服务器运行在 http://localhost:{PORT}/")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\n服务器已停止')
        httpd.server_close()

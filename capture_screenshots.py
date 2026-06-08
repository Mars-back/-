# -*- coding: utf-8 -*-
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
OUT = Path(r'D:\projects\term paper\course_screenshots')
OUT.mkdir(exist_ok=True)
PORT = 9222
USER_DATA = tempfile.mkdtemp(prefix='clinic-chrome-')

def wait_json(url, timeout=10):
    start = time.time()
    last = None
    while time.time() - start < timeout:
        try:
            with urllib.request.urlopen(url, timeout=1) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception as e:
            last = e
            time.sleep(0.2)
    raise RuntimeError(f'Cannot open {url}: {last}')

class WS:
    def __init__(self, url):
        assert url.startswith('ws://')
        rest = url[5:]
        hostport, path = rest.split('/', 1)
        if ':' in hostport:
            host, port = hostport.split(':', 1)
            port = int(port)
        else:
            host, port = hostport, 80
        self.sock = socket.create_connection((host, port), timeout=10)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            f'GET /{path} HTTP/1.1\r\n'
            f'Host: {hostport}\r\n'
            'Upgrade: websocket\r\n'
            'Connection: Upgrade\r\n'
            f'Sec-WebSocket-Key: {key}\r\n'
            'Sec-WebSocket-Version: 13\r\n\r\n'
        )
        self.sock.sendall(req.encode('ascii'))
        response = b''
        while b'\r\n\r\n' not in response:
            response += self.sock.recv(4096)
        if b' 101 ' not in response.split(b'\r\n', 1)[0]:
            raise RuntimeError(response.decode('latin1', 'ignore'))
        self.next_id = 1

    def _recv_exact(self, n):
        data = b''
        while len(data) < n:
            chunk = self.sock.recv(n - len(data))
            if not chunk:
                raise EOFError('websocket closed')
            data += chunk
        return data

    def recv(self):
        h = self._recv_exact(2)
        b1, b2 = h[0], h[1]
        opcode = b1 & 0x0F
        length = b2 & 0x7F
        if length == 126:
            length = struct.unpack('!H', self._recv_exact(2))[0]
        elif length == 127:
            length = struct.unpack('!Q', self._recv_exact(8))[0]
        masked = b2 & 0x80
        mask = self._recv_exact(4) if masked else b''
        payload = self._recv_exact(length)
        if masked:
            payload = bytes(payload[i] ^ mask[i % 4] for i in range(length))
        if opcode == 8:
            raise EOFError('closed')
        if opcode not in (1, 2):
            return self.recv()
        return json.loads(payload.decode('utf-8'))

    def send(self, obj):
        payload = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        mask = os.urandom(4)
        header = bytearray([0x81])
        length = len(payload)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header += struct.pack('!H', length)
        else:
            header.append(0x80 | 127)
            header += struct.pack('!Q', length)
        masked = bytes(payload[i] ^ mask[i % 4] for i in range(length))
        self.sock.sendall(bytes(header) + mask + masked)

    def call(self, method, params=None, timeout=10):
        msg_id = self.next_id
        self.next_id += 1
        self.send({'id': msg_id, 'method': method, 'params': params or {}})
        start = time.time()
        while time.time() - start < timeout:
            msg = self.recv()
            if msg.get('id') == msg_id:
                if 'error' in msg:
                    raise RuntimeError(msg['error'])
                return msg.get('result', {})
        raise TimeoutError(method)

def wait_page(ws, seconds=1.4):
    time.sleep(seconds)
    ws.call('Runtime.evaluate', {'expression': 'document.readyState', 'returnByValue': True})
    time.sleep(0.4)

def eval_js(ws, expression, await_promise=False):
    return ws.call('Runtime.evaluate', {
        'expression': expression,
        'awaitPromise': await_promise,
        'returnByValue': True,
    }, timeout=15)

def screenshot(ws, name):
    result = ws.call('Page.captureScreenshot', {'format': 'png', 'captureBeyondViewport': False}, timeout=15)
    (OUT / f'{name}.png').write_bytes(base64.b64decode(result['data']))
    print('saved', name)

proc = None
try:
    if OUT.exists():
        for f in OUT.glob('*.png'):
            f.unlink()
    proc = subprocess.Popen([
        CHROME,
        '--headless=new',
        f'--remote-debugging-port={PORT}',
        f'--user-data-dir={USER_DATA}',
        '--window-size=1440,1000',
        '--force-device-scale-factor=1',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        'http://localhost:4000'
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    pages = wait_json(f'http://localhost:{PORT}/json/list')
    page = next(p for p in pages if p.get('type') == 'page')
    ws = WS(page['webSocketDebuggerUrl'])
    ws.call('Page.enable')
    ws.call('Runtime.enable')
    wait_page(ws, 2)
    eval_js(ws, "localStorage.removeItem('clinicToken'); location.reload();")
    wait_page(ws, 2)
    screenshot(ws, '01-login')

    login_js = """
    (async () => {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({login: 'admin', password: 'password123'})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'login failed');
      localStorage.setItem('clinicToken', data.token);
      return data.account.username;
    })()
    """
    eval_js(ws, login_js, await_promise=True)
    ws.call('Page.reload')
    wait_page(ws, 3)

    tabs = [
        ('dashboard', '02-dashboard'),
        ('calendar', '03-calendar'),
        ('staff', '04-staff'),
        ('patients', '05-patients'),
        ('medical', '06-medical-card'),
        ('services', '07-services'),
        ('payments', '08-payments'),
        ('notifications', '09-notifications'),
        ('accounts', '10-accounts'),
    ]
    for page_id, name in tabs:
        eval_js(ws, f"document.querySelector('[data-page=\\\"{page_id}\\\"]')?.click(); true")
        wait_page(ws, 2.2)
        screenshot(ws, name)
finally:
    if proc:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
    shutil.rmtree(USER_DATA, ignore_errors=True)

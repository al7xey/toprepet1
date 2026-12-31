"""Run the actual operator command against isolated HTTP fixtures, never public URLs."""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import subprocess
import sys
import threading
import unittest

CLI = Path(__file__).resolve().parents[1] / 'check-release-edge.py'


class ReleaseEdge(unittest.TestCase):
    def setUp(self):
        self.routes = {
            '/': (200, 'text/html', b'<!doctype html>', {}),
            '/health': (200, 'application/json', b'{"ok":true}', {}),
            '/ready': (200, 'application/json', b'{"ok":true}', {}),
            '/auth/me': (401, 'application/json', b'{"code":"unauthorized"}', {}),
        }
        self.calls = []
        routes, calls = self.routes, self.calls

        class Endpoint(BaseHTTPRequestHandler):
            def do_GET(handler):
                calls.append((handler.path, handler.headers, handler.server.server_port))
                status, mime, body, headers = routes[handler.path]
                handler.send_response(status)
                handler.send_header('Content-Type', mime)
                for key, value in headers.items():
                    handler.send_header(key, value)
                handler.end_headers()
                handler.wfile.write(body)

            def log_message(handler, *args):
                pass

        def start():
            server = ThreadingHTTPServer(('127.0.0.1', 0), Endpoint)
            th = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': .02}, daemon=True)
            th.start()
            self.addCleanup(server.server_close)
            self.addCleanup(th.join)
            self.addCleanup(server.shutdown)
            return f'http://127.0.0.1:{server.server_port}'

        self.frontend, self.api = start(), start()
        self.routes['/auth/me'][3].update({'Access-Control-Allow-Origin': self.frontend,
                                           'Access-Control-Allow-Credentials': 'true'})

    def run_cli(self, *args):
        return subprocess.run([sys.executable, CLI, *args], capture_output=True, text=True,
                              env={**os.environ, 'no_proxy': '*', 'NO_PROXY': '*'}, timeout=8)

    def verify(self, code, api=None):
        call = self.run_cli('--local', '--frontend', self.frontend, '--api', api or self.api)
        self.assertEqual(call.returncode, code, call.stdout + call.stderr)
        return json.loads(call.stdout)['checks']

    def test_exact_origins_without_accounts(self):
        self.assertTrue(all(c['ok'] for c in self.verify(0).values()))
        self.assertEqual([p for p, _, _ in self.calls], ['/', '/health', '/ready', '/auth/me'])
        for path, headers, port in self.calls:
            self.assertEqual(f'http://127.0.0.1:{port}', self.frontend if path == '/' else self.api)
            self.assertEqual(headers.get('Origin'), None if path == '/' else self.frontend)
            self.assertFalse(headers.get('Cookie') or headers.get('Authorization'))

    def test_frontend_ok_is_not_a_healthy_api(self):
        self.routes['/health'] = (503, 'text/plain', b'proxy diagnostic with sensitive text', {})
        self.routes['/ready'] = self.routes['/']
        checks = self.verify(1)
        self.assertTrue(checks['/']['ok'])
        self.assertEqual(checks['/health'], {'status': 503, 'ok': False, 'reason': 'unexpected_status'})
        self.assertEqual(checks['/ready']['reason'], 'unexpected_content_type')

    def test_wrong_cors_and_nonboolean_ok_fail(self):
        self.routes['/auth/me'][3]['Access-Control-Allow-Origin'] = '*'
        self.routes['/ready'] = (200, 'application/json', b'{"ok":1}', {})
        checks = self.verify(1)
        self.assertEqual(checks['/auth/me']['reason'], 'browser_cors')
        self.assertEqual(checks['/ready']['reason'], 'unexpected_body')

    def test_redirect_is_not_followed(self):
        self.routes['/health'] = (302, 'text/html', b'', {'Location': self.frontend + '/'})
        self.assertEqual(self.verify(1)['/health']['status'], 302)
        self.assertEqual(len(self.calls), 4)

    def test_same_origin_does_not_require_cors(self):
        self.routes['/auth/me'][3].clear()
        self.verify(0, self.frontend)

    def test_invalid_args_make_no_requests(self):
        for args in [[], ['--local']]:
            for bad in ['https://name:secret@example.invalid', 'http://example.invalid',
                        'https://example.invalid/a', 'https://example.invalid?token=do-not-log']:
                proc = self.run_cli(*args, '--frontend', bad, '--api', self.api)
                self.assertEqual(proc.returncode, 2)
                self.assertNotIn('secret', proc.stderr)
                self.assertNotIn('do-not-log', proc.stderr)
        self.assertFalse(self.calls)


if __name__ == '__main__':
    unittest.main()

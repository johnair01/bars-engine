"""Service boundary tests; controlled functions, not spatial qualification."""
import http.client
import os
import socket
import threading
import time
import unittest
from unittest.mock import patch
import serve

class Capacity(unittest.TestCase):
    def test_timeout_retains_slots_until_completion(self):
        release = threading.Event()
        active = []
        def slow(_):
            active.append(1)
            release.wait(5)
            return {}
        with patch.object(serve, 'TIME_LIMIT', .03):
            try:
                self.assertEqual([serve.run_limited(slow, {})[0] for _ in range(8)], [504]*4+[429]*4)
                self.assertEqual(len(active), 4)
            finally:
                release.set()
            until = time.monotonic()+2
            while time.monotonic()<until:
                if serve.run_limited(lambda _: {}, {})[0] == 200:
                    break
                time.sleep(.01)
            else:
                self.fail('capacity did not recover')

    def test_unexpected_failure_releases_slot(self):
        def broken(_):
            raise RuntimeError('fixture')
        self.assertEqual([serve.run_limited(broken,{})[0] for _ in range(8)], [500]*8)

    def test_http_ingress(self):
        with patch.dict(os.environ, {'FOUNDRY_TOOLS_TOKEN':'fixture'}), patch.object(serve,'READ_LIMIT',.15), patch.object(serve,'MAX_BODY',64), patch.dict(serve.TOOLS, {'fixture':lambda b:b}):
            srv=serve.BoundedHTTPServer(('127.0.0.1',0),serve.Handler)
            thread=threading.Thread(target=srv.serve_forever,daemon=True)
            thread.start()
            def raw(headers, body=b'', finish=True):
                with socket.create_connection(srv.server_address,timeout=2) as s:
                    s.sendall(b'POST /tool/fixture HTTP/1.0\r\nAuthorization: Bearer fixture\r\n'+headers+b'\r\n'+body)
                    if finish:s.shutdown(socket.SHUT_WR)
                    return int(s.recv(4096).split()[1])
            try:
                self.assertEqual(raw(b'Content-Length: -1\r\n'),400)
                self.assertEqual(raw(b'Content-Length: 2\r\nContent-Length: 2\r\n',b'{}'),400)
                self.assertEqual(raw(b'Content-Length: 2\r\nTransfer-Encoding: chunked\r\n',b'{}'),400)
                self.assertEqual(raw(b'Content-Length: 65\r\n'),413)
                self.assertEqual(raw(b'Content-Length: 4\r\n',b'{}'),400)
                self.assertEqual(raw(b'Content-Length: 4\r\n',b'{}',False),408)
                self.assertEqual(raw(b'Content-Length: 2\r\n',b'{}'),200)
            finally:
                srv.shutdown();srv.server_close();thread.join(2)

if __name__=='__main__':unittest.main()

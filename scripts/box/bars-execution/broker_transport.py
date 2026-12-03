"""Broker-only transport. Never pass this client or its token to job code."""
import json
import threading
import urllib.request
import urllib.error

import os
URL=os.environ.get('BOX_TRANSPORT_URL','https://bars-engine.vercel.app/api/work/execution')

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError('redirect refused')

class Transport:
    def __init__(self,token):
        if not isinstance(token,str) or len(token)<32:
            raise ValueError('broker credential required')
        self._token=token
        self._opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    def call(self,action,**fields):
        data=json.dumps(dict(fields,action=action),allow_nan=False).encode()
        if len(data)>1048576: raise ValueError('request too large')
        req=urllib.request.Request(URL,data=data,headers={'Authorization':'Bearer '+self._token,'Content-Type':'application/json'},method='POST')
        with self._opener.open(req,timeout=10) as response:
            raw=response.read(1048577)
            if len(raw)>1048576: raise ValueError('response too large')
            return json.loads(raw)
    def claim(self):
        return self.call('claim')['job']
    def heartbeat(self,claim):
        body=self.call('heartbeat',**claim)
        if body.get('cancelled') is True and body.get('ok') is True:
            self.cancel_requested=True
        return body.get('ok') is True
    def complete(self,claim,receipt):
        return self.call('complete',**claim,receipt=receipt)['ok'] is True

class LeaseGuard:
    """Fail closed on heartbeat loss; caller must stop execution and confirm cleanup."""
    def __init__(self,transport,claim,interval=10):
        self.transport=transport
        self.claim=claim
        self.interval=interval
        self.lost=threading.Event()
        self.cancel_requested=False
        self.stop=threading.Event()
        self.thread=None
    def __enter__(self):
        if not self.transport.heartbeat(self.claim):
            raise RuntimeError('lease unavailable')
        self.thread=threading.Thread(target=self._run,daemon=True)
        self.thread.start()
        return self
    def _run(self):
        while not self.stop.wait(self.interval):
            try:
                if self.transport.heartbeat(self.claim): continue
            except Exception:
                pass
            self.lost.set()
            return
    def __exit__(self,*args):
        self.stop.set()
        self.thread.join(timeout=12)
        if self.thread.is_alive(): self.lost.set()

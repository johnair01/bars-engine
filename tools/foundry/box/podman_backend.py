"""Internal backend; only for broker-approved plans and dedicated rootless account."""
import os
import selectors
import subprocess
import time

class PodmanBackend:
    kind = 'podman'
    def __init__(self, argv, name):
        if os.geteuid() == 0 or argv[:2] != ['/usr/bin/podman','run'] or '--name' not in argv or argv[argv.index('--name')+1] != name:
            raise ValueError('rootless approved plan required')
        self.name = name
        self.env = {k:os.environ[k] for k in ('HOME','XDG_RUNTIME_DIR','PATH','USER','LOGNAME','DBUS_SESSION_BUS_ADDRESS') if k in os.environ}
        self.selector = selectors.DefaultSelector()
        self.process = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, env=self.env, start_new_session=True)
        for label in ('stdout','stderr'):
            pipe = getattr(self.process,label)
            os.set_blocking(pipe.fileno(),False)
            self.selector.register(pipe,selectors.EVENT_READ,label)
    def poll(self):
        chunks = []
        for key,_ in self.selector.select(0.05):
            try:
                data = os.read(key.fd,16384)
            except BlockingIOError:
                continue
            if data:
                chunks.append((key.data,data))
            else:
                self.selector.unregister(key.fileobj)
        return chunks,self.process.poll()
    def control(self,*args):
        return subprocess.run(['/usr/bin/podman',*args],env=self.env,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=None,timeout=15).returncode
    def stop_and_confirm(self):
        try:
            # Ask Podman to remove the container before killing its attached client.
            # Keep the claim if removal or client termination cannot be verified.
            removed = self.control('rm','--force','--ignore',self.name)
            if self.process.poll() is None:
                try:
                    self.process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait(timeout=5)
            if removed != 0:
                return False
            return self.control('container','exists',self.name)==1
        except (OSError,subprocess.TimeoutExpired):
            return False
    def drain(self):
        deadline=time.monotonic()+5
        try:
            while self.selector.get_map():
                if time.monotonic()>=deadline:
                    raise RuntimeError('stream drain deadline exceeded')
                chunks,_=self.poll()
                yield from chunks
        finally:
            self.selector.close()
            self.process.stdout.close()
            self.process.stderr.close()

"""SSH tunnel to a remote PostgreSQL (paramiko).

When SSH_TUNNEL_HOST is configured and DATABASE_URL is a PostgreSQL URL, the
backend forwards 127.0.0.1:SSH_TUNNEL_LOCAL_PORT -> (via SSH) ->
SSH_TUNNEL_REMOTE_DB_HOST:SSH_TUNNEL_REMOTE_DB_PORT on the server, so the
database never has to be exposed to the internet. The SSH host key is pinned
on first use in storage/ssh_known_hosts (trust-on-first-use).
"""

from __future__ import annotations

import logging
import select
import socket
import threading
import time

import paramiko

from config import settings

logger = logging.getLogger(__name__)


class SSHTunnel:
    def __init__(self) -> None:
        self._client: paramiko.SSHClient | None = None
        self._server: socket.socket | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self.known_hosts = settings.storage_dir / "ssh_known_hosts"

    # ------------------------------------------------------------------ ssh
    def _connect(self) -> paramiko.Transport:
        with self._lock:
            if self._client and self._client.get_transport() and self._client.get_transport().is_active():
                return self._client.get_transport()
            client = paramiko.SSHClient()
            if self.known_hosts.exists():
                client.load_host_keys(str(self.known_hosts))
            # pin the key on first use, reject changed keys afterwards
            policy = paramiko.RejectPolicy() if self._host_known(client) else paramiko.AutoAddPolicy()
            client.set_missing_host_key_policy(policy)
            password = settings.ssh_tunnel_password.get_secret_value() if settings.ssh_tunnel_password else None
            client.connect(
                settings.ssh_tunnel_host, port=settings.ssh_tunnel_port, username=settings.ssh_tunnel_user,
                password=password, timeout=15, banner_timeout=15, auth_timeout=15,
                look_for_keys=password is None, allow_agent=password is None,
            )
            client.save_host_keys(str(self.known_hosts))
            transport = client.get_transport()
            transport.set_keepalive(30)
            self._client = client
            logger.info("SSH tunnel connected to %s@%s", settings.ssh_tunnel_user, settings.ssh_tunnel_host)
            return transport

    def _host_known(self, client: paramiko.SSHClient) -> bool:
        keys = client.get_host_keys()
        host = settings.ssh_tunnel_host if settings.ssh_tunnel_port == 22 else \
            f"[{settings.ssh_tunnel_host}]:{settings.ssh_tunnel_port}"
        return host in keys

    # ------------------------------------------------------------------ forwarding
    def start(self) -> None:
        self._connect()  # fail fast with a clear error if credentials are wrong
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind(("127.0.0.1", settings.ssh_tunnel_local_port))
        srv.listen(32)
        self._server = srv
        threading.Thread(target=self._accept_loop, name="ssh-tunnel", daemon=True).start()
        logger.info("SSH tunnel listening on 127.0.0.1:%d -> %s:%d (via %s)", settings.ssh_tunnel_local_port,
                    settings.ssh_tunnel_remote_db_host, settings.ssh_tunnel_remote_db_port, settings.ssh_tunnel_host)

    def _accept_loop(self) -> None:
        while not self._stop.is_set():
            try:
                conn, addr = self._server.accept()
            except OSError:
                break
            threading.Thread(target=self._handle, args=(conn, addr), daemon=True).start()

    def _handle(self, conn: socket.socket, addr) -> None:
        chan = None
        for attempt in range(3):
            try:
                transport = self._connect()  # reconnects transparently if SSH dropped
                chan = transport.open_channel(
                    "direct-tcpip",
                    (settings.ssh_tunnel_remote_db_host, settings.ssh_tunnel_remote_db_port), addr, timeout=10)
                break
            except Exception as exc:
                logger.warning("SSH tunnel channel failed (attempt %d): %s", attempt + 1, exc)
                with self._lock:
                    if self._client:
                        self._client.close()
                    self._client = None
                time.sleep(1 + attempt)
        if chan is None:
            conn.close()
            return
        try:
            while True:
                r, _, _ = select.select([conn, chan], [], [], 60)
                if conn in r:
                    data = conn.recv(65536)
                    if not data:
                        break
                    chan.sendall(data)
                if chan in r:
                    data = chan.recv(65536)
                    if not data:
                        break
                    conn.sendall(data)
        except Exception:
            pass
        finally:
            chan.close()
            conn.close()

    def stop(self) -> None:
        self._stop.set()
        if self._server:
            self._server.close()
        if self._client:
            self._client.close()


_tunnel: SSHTunnel | None = None


def tunnel_required() -> bool:
    return bool(settings.ssh_tunnel_host) and settings.resolved_database_url.startswith("postgresql")


def start_tunnel_if_configured() -> None:
    global _tunnel
    if _tunnel is None and tunnel_required():
        _tunnel = SSHTunnel()
        _tunnel.start()


def stop_tunnel() -> None:
    global _tunnel
    if _tunnel:
        _tunnel.stop()
        _tunnel = None

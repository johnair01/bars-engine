# Broker lifecycle gate
Automatic receipt replay is permitted; automatic certification of interrupted execution is not yet permitted.
Use systemd KillMode=control-group and a dedicated runtime account. On restart, startup_cleanup removes only journal-associated containers and refuses unknown containers. Do not treat empty podman ps as proof of absence of old launchers.
Before enabling interrupted-job reconciliation, demonstrate service SIGKILL during actual broker launch, service cgroup termination, container and descendant absence, durable journal retention, and exact fenced receipt replay after restart. Include a crash before container creation and a crash after receipt persistence. Keep production queue disabled during proof.
Staging gate: run the pinned stage-broker.sh as root; it executes unit tests as bars-exec and stages root-owned versioned source only. No credential or service activation. Do not proceed if tests fail.

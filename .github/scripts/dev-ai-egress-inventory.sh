#!/usr/bin/env bash
set -euo pipefail

container="$(docker ps -q --filter label=com.docker.compose.project=workphelo-dev \
  --filter label=com.docker.compose.service=ai-service)"
[[ "$container" =~ ^[a-f0-9]{12,64}$ ]]
docker exec "$container" node -e '
  if (process.env.DEPLOY_ENV !== "dev" || process.env.AI_DEV_LIVE_PILOT_ENABLED !== "false") process.exit(1)
'
docker inspect --format 'ai_network_mode={{.HostConfig.NetworkMode}} ai_published_ports={{if .HostConfig.PortBindings}}yes{{else}}no{{end}}' "$container"
docker network inspect --format 'dev_network_driver={{.Driver}} dev_network_internal={{.Internal}} dev_network_ipv6={{.EnableIPv6}}' workphelo-dev-network

pid="$(docker inspect --format '{{.State.Pid}}' "$container")"
[[ "$pid" =~ ^[1-9][0-9]*$ ]]
for family in -4 -6; do
  if routes="$(nsenter -t "$pid" -n ip "$family" route show default 2>/dev/null)"; then
    [[ -z "$routes" ]] && result=absent || result=present
  else
    result=unavailable
  fi
  printf 'ai_default_route_ipv%s=%s\n' "${family#-}" "$result"
done

for tool in iptables ip6tables; do
  if rules="$("$tool" -w 2 -S DOCKER-USER 2>/dev/null)"; then
    printf '%s_docker_user_rules=%s\n' "$tool" "$(grep -c '^-A ' <<< "$rules" || true)"
  else
    printf '%s_docker_user_rules=unavailable\n' "$tool"
  fi
done

if command -v nft >/dev/null && rules="$(nft list ruleset 2>/dev/null)"; then
  printf 'nft_forward_hooks=%s\n' "$(grep -c 'hook forward' <<< "$rules" || true)"
  printf 'nft_output_hooks=%s\n' "$(grep -c 'hook output' <<< "$rules" || true)"
else
  echo 'nft_inventory=unavailable'
fi

docker exec -i "$container" node <<'NODE'
const { connect } = require('node:tls');

function probe(host, family) {
  return new Promise((resolve) => {
    const socket = connect({ host, port: 443, servername: host, family, rejectUnauthorized: true });
    const timer = setTimeout(() => finish('timeout'), 4000);
    function finish(outcome) {
      clearTimeout(timer);
      socket.destroy();
      resolve(outcome);
    }
    socket.once('secureConnect', () => finish('tls-reachable'));
    socket.once('error', (error) => finish(
      error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN' ? 'dns-unavailable' : 'connection-rejected',
    ));
  });
}

const probes = [
  ['provider_ipv4', 'api.openai.com', 4],
  ['provider_ipv6', 'api.openai.com', 6],
  ['unrelated_ipv4', 'example.com', 4],
  ['unrelated_ipv6', 'example.com', 6],
];
Promise.all(probes.map(async ([label, host, family]) => [label, await probe(host, family)]))
  .then((results) => results.forEach(([label, outcome]) => console.log(label + '=' + outcome)))
  .catch(() => { process.exitCode = 1; });
NODE

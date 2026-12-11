#!/usr/bin/env bash
set -euo pipefail

render_rules() {
  local provider="$1" database="$2" transaction="${3:-}" database_elements=
  if [[ -n "$database" ]]; then
    database_elements="elements = { $database };"
  fi
  cat <<NFT
$transaction
table inet workphelo_ai_egress {
  set provider_v4 { type ipv4_addr; elements = { $provider }; }
  set database_v4 { type ipv4_addr; $database_elements }
  chain output {
    type filter hook output priority filter; policy drop;
    oifname "lo" accept
    ct direction reply accept
    ip daddr @database_v4 tcp dport 5432 accept
    ip daddr @provider_v4 tcp dport 443 accept
    meta l4proto tcp reject with tcp reset
  }
}
NFT
}

# Render only, without host privileges or state, for the deployment regression tests.
if [[ "${1:-}" == render-rules ]]; then
  [[ "$#" == 3 ]]
  render_rules "$2" "$3"
  exit
fi

policy_revision_allowed() {
  local revision="$1" digest="$2" previous_revision="${3:-}" previous_digest="${4:-}"
  [[ "$revision" =~ ^[1-9][0-9]{0,9}$ && "$digest" =~ ^[a-f0-9]{64}$ ]] || return 1
  if [[ -z "$previous_revision" && -z "$previous_digest" ]]; then
    # Revision 1 belonged to the retired time-bound hosted pilot.
    (( revision >= 2 ))
    return
  fi
  [[ "$previous_revision" =~ ^[1-9][0-9]{0,9}$ && "$previous_digest" =~ ^[a-f0-9]{64}$ ]] ||
    return 1
  (( revision > previous_revision )) ||
    [[ "$revision" == "$previous_revision" && "$digest" == "$previous_digest" ]]
}

if [[ "${1:-}" == check-policy-revision ]]; then
  [[ "$#" == 3 || "$#" == 5 ]]
  policy_revision_allowed "${@:2}"
  exit
fi

state_dir=/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo/.dev-ai-egress
mode="${1:-}"
revision="${2:-}"
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
[[ "$(id -u)" == 0 ]]
install -d -m 0755 "$state_dir"
exec 9>"$state_dir/lock"
flock -w 10 9

find_ai() {
  docker ps -aq --filter label=com.docker.compose.project=workphelo-dev \
    --filter label=com.docker.compose.service=ai-service
}

ipv4_set() {
  local result
  result="$(getent ahostsv4 "$1" | awk '$2 == "STREAM" {print $1}' | sort -u | paste -sd, -)"
  [[ "$result" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}(,([0-9]{1,3}\.){3}[0-9]{1,3}){0,31}$ ]]
  printf '%s\n' "$result"
}

install_policy() {
  local container="$1" pid="$2" provider="$3" database="$4" transaction= namespace owner="$BASHPID"
  [[ "$pid" =~ ^[1-9][0-9]*$ ]]
  namespace="$(docker exec "$container" readlink /proc/self/ns/net)"
  [[ "$namespace" =~ ^net:\[[0-9]+\]$ && "$namespace" != "$(readlink /proc/self/ns/net)" ]]
  exec 8<"/proc/$pid/ns/net"
  [[ "$(readlink "/proc/$owner/fd/8")" == "$namespace" ]]
  if nsenter --net="/proc/$owner/fd/8" nft list table inet workphelo_ai_egress >/dev/null 2>&1; then
    transaction='delete table inet workphelo_ai_egress'
  fi
  # This transaction changes only the target container's network namespace.
  render_rules "$provider" "$database" "$transaction" | nsenter --net="/proc/$owner/fd/8" nft -f -
  exec 8<&-
}

stop_container() {
  docker stop --time 0 "$1" >/dev/null
  [[ "$(docker inspect --format '{{.State.Running}}' "$1")" == false ]]
}

rehearse() (
  local ai image fixture pid result log database
  ai="$(find_ai)"
  [[ "$ai" =~ ^[a-f0-9]{12,64}$ ]]
  image="$(docker inspect --format '{{.Image}}' "$ai")"
  [[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]
  fixture="$(docker run -d --network workphelo-dev-network --cap-drop ALL \
    --security-opt no-new-privileges --entrypoint node "$image" -e 'setInterval(() => {}, 1000)')"
  [[ "$fixture" =~ ^[a-f0-9]{12,64}$ ]]
  log="$(mktemp)"
  trap 'docker rm -f "$fixture" >/dev/null 2>&1 || true; rm -f -- "$log"' EXIT
  pid="$(docker inspect --format '{{.State.Pid}}' "$fixture")"
  local provider
  provider="$(ipv4_set api.openai.com)"
  for database in '' '192.0.2.10,192.0.2.11'; do
    render_rules "$provider" "$database" | nsenter -t "$pid" -n nft --check -f -
  done
  echo 'nftables accepted empty and populated PostgreSQL sets in the disposable AI namespace.'
  install_policy "$fixture" "$pid" "$provider" ""
  docker exec "$fixture" node -e '
    const { connect } = require("node:net");
    const socket = connect({host:"example.com", port:443, family:4});
    socket.once("connect", () => { socket.destroy(); process.exitCode = 1; });
    socket.once("error", ({code}) => {
      if (!["ECONNREFUSED", "ECONNRESET"].includes(code)) process.exitCode = 1;
    });
    socket.setTimeout(5000, () => {socket.destroy(); process.exitCode = 1;});
  '
  echo 'Unrelated HTTPS destination rejected in disposable AI namespace.'
  docker exec "$fixture" node -e '
    const { connect } = require("node:tls");
    const host = "api.openai.com";
    const socket = connect({host, port:443, servername:host, family:4, rejectUnauthorized:true});
    socket.once("secureConnect", () => console.log("Verified provider TLS socket established."));
    socket.once("error", () => {process.exitCode = 1;});
    socket.setTimeout(15000, () => {socket.destroy(); process.exitCode = 1;});
  ' >"$log" 2>/dev/null &
  local probe=$!
  result=
  for _ in {1..30}; do
    if grep -Fxq 'Verified provider TLS socket established.' "$log"; then
      result=ready
      break
    fi
    sleep 0.2
  done
  [[ "$result" == ready ]]
  nsenter -t "$pid" -n ss -Htn state established '( dport = :443 )' | grep -q .
  stop_container "$fixture"
  wait "$probe" || true
  echo 'Independent Docker stop terminated the disposable AI namespace with an active provider TLS socket.'
)

write_status() {
  local staging
  staging="$(mktemp "$state_dir/.status.XXXXXX")"
  printf '%s\n' "$1" > "$staging"
  chmod 0644 "$staging"
  mv -f "$staging" "$state_dir/$2"
}

require_armed() {
  local armed_revision activation now
  read -r armed_revision activation < "$state_dir/armed"
  now="$(date +%s)"
  [[ "$armed_revision" == "$revision" && "$activation" =~ ^[0-9]{10}$ ]] &&
    ((activation <= now && now - activation < 2700))
}

case "$mode" in
  require-armed)
    require_armed
    ;;
  arm)
    container="$(find_ai)"
    [[ "$container" =~ ^[a-f0-9]{12,64}$ ]]
    docker exec "$container" node -e '
      if (process.env.DEPLOY_ENV !== "dev") process.exit(1);
      if (process.env.AI_DEV_LIVE_PILOT_ENABLED === "false") process.exit(0);
      if (process.env.AI_DEV_LIVE_PILOT_ENABLED !== "true" || !process.env.AI_DEV_EGRESS_GATE_PATH)
        process.exit(1);
      // Arming a replacement does not change the current namespace or policy pin.
      const {checkDevEgress} = require("./dist/config/dev-egress-gate");
      checkDevEgress().then((ready) => { if (!ready) process.exitCode = 1; })
        .catch(() => { process.exitCode = 1; });
    ' 2>/dev/null
    [[ "$(cat "$state_dir/rehearsed" 2>/dev/null)" == "$revision" ]]
    write_status "$revision $(date +%s)" armed
    echo 'DEV AI egress explicitly armed for the next guarded launch.'
    ;;
  apply)
    require_armed
    container="$(find_ai)"
    [[ "$container" =~ ^[a-f0-9]{12,64}$ ]]
    config="$(docker exec "$container" node -e '
      const { createHash } = require("node:crypto");
      const { parseRuntimeEnv } = require("./dist/config/runtime-env.js");
      const runtime = parseRuntimeEnv(process.env);
      const policy = runtime.AI_DEV_LIVE_PILOT_POLICY;
      if (runtime.DEPLOY_ENV !== "dev" || !runtime.AI_DEV_LIVE_PILOT_ENABLED ||
          policy?.mode !== "persistent") process.exit(1);
      const url = new URL(process.env.DATABASE_URL);
      if (!url.hostname.endsWith(".pooler.supabase.com") || (url.port || "5432") !== "5432") process.exit(1);
      const hash = createHash("sha256").update(process.env.AI_DEV_LIVE_PILOT_POLICY).digest("hex");
      console.log(url.hostname, policy.revision, hash);
    ' 2>/dev/null)"
    read -r db_host policy_revision policy_hash <<< "$config"
    [[ "$db_host" =~ ^[a-z0-9.-]+\.pooler\.supabase\.com$ ]]
    previous_revision=
    previous_hash=
    if [[ -e "$state_dir/policy" ]]; then
      read -r previous_revision previous_hash < "$state_dir/policy"
      [[ -n "$previous_revision" && -n "$previous_hash" ]]
    fi
    policy_revision_allowed "$policy_revision" "$policy_hash" "$previous_revision" "$previous_hash"
    pid="$(docker inspect --format '{{.State.Pid}}' "$container")"
    install_policy "$container" "$pid" "$(ipv4_set api.openai.com)" "$(ipv4_set "$db_host")"
    [[ "$(docker inspect --format '{{.State.Pid}}' "$container")" == "$pid" ]]
    write_status "$policy_revision $policy_hash" policy
    write_status "$(docker exec "$container" readlink /proc/self/ns/net)" ready
    echo 'DEV AI namespace policy installed before releasing startup.'
    ;;
  rehearse)
    rehearse
    write_status "$revision" rehearsed
    ;;
  stop)
    write_status stopped armed
    write_status stopped ready
    container="$(find_ai)"
    if [[ -n "$container" ]]; then
      [[ "$container" =~ ^[a-f0-9]{12,64}$ ]]
      # A positively identified eligibility-only container can remain running.
      if ! docker exec "$container" node -e '
        process.exit(process.env.DEPLOY_ENV === "dev" && process.env.AI_DEV_LIVE_PILOT_ENABLED === "false" ? 0 : 1);
      ' >/dev/null 2>&1; then
        stop_container "$container"
      fi
    fi
    echo 'DEV AI egress stop latched.'
    ;;
  *)
    exit 1
    ;;
esac

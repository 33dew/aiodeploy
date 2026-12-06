#!/usr/bin/env bash
set -euo pipefail

REPO="${AIO_REPO:-33dew/aiodeploy}"
REQUESTED_VERSION="${AIO_VERSION:-latest}"
TARBALL="${AIO_TARBALL:-}"
DOMAIN="${AIO_DOMAIN:-}"
EMAIL="${AIO_EMAIL:-}"
INSTALL_DOCKER="${AIO_DOCKER:-ask}"
ASSUME_YES=0
FORCE=0

INSTALL_DIR=/opt/aiodeploy
DATA_DIR=/var/lib/aiodeploy
ENV_DIR=/etc/aiodeploy
ENV_FILE="$ENV_DIR/aiodeploy.env"
UNIT_FILE=/etc/systemd/system/aiodeploy.service

if [ -t 1 ]; then
  BOLD=$'\033[1m' DIM=$'\033[2m' GREEN=$'\033[32m' YELLOW=$'\033[33m' RED=$'\033[31m' RESET=$'\033[0m'
else
  BOLD="" DIM="" GREEN="" YELLOW="" RED="" RESET=""
fi

step() { printf '%s==>%s %s\n' "$BOLD" "$RESET" "$*"; }
info() { printf '    %s%s%s\n' "$DIM" "$*" "$RESET"; }
warn() { printf '%s!%s %s\n' "$YELLOW" "$RESET" "$*"; }
fail() {
  printf '%sx %s%s\n' "$RED" "$*" "$RESET" >&2
  exit 1
}

usage() {
  cat <<USAGE
aiodeploy installer

Usage: curl -fsSL https://github.com/$REPO/releases/latest/download/install.sh | sudo bash -s -- [options]

Options:
  --domain <host>     Panel domain, e.g. panel.example.com
  --email <address>   Email for Let's Encrypt expiry notices
  --version <tag>     Install a specific release (default: latest)
  --tarball <file>    Install from a local release archive
  --docker            Install Docker without asking
  --no-docker         Skip Docker
  --repo <owner/name> GitHub repository with releases
  --yes               Do not ask questions (owner account is created in the browser)
  --force             Reinstall over an existing installation
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --email) EMAIL="${2:-}"; shift 2 ;;
    --version) REQUESTED_VERSION="${2:-}"; shift 2 ;;
    --tarball) TARBALL="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --docker) INSTALL_DOCKER=yes; shift ;;
    --no-docker) INSTALL_DOCKER=no; shift ;;
    -y | --yes) ASSUME_YES=1; shift ;;
    --force) FORCE=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) fail "Unknown option: $1 (see --help)" ;;
  esac
done

TTY=""
if [ "$ASSUME_YES" -eq 0 ] && { : </dev/tty; } 2>/dev/null; then
  TTY=/dev/tty
fi

ask_yes_no() {
  local question="$1" default="$2" answer
  if [ -z "$TTY" ]; then
    [ "$default" = "y" ]
    return
  fi
  local hint="y/N"
  [ "$default" = "y" ] && hint="Y/n"
  read -r -p "$question ($hint) " answer <"$TTY" || answer=""
  answer="${answer:-$default}"
  [[ "$answer" =~ ^[Yy] ]]
}

check_system() {
  step "Checking the system"
  [ "$(id -u)" -eq 0 ] || fail "Run the installer as root (curl ... | sudo bash)"
  [ -r /etc/os-release ] || fail "Cannot detect the operating system"
  OS_ID="$(. /etc/os-release && printf '%s' "${ID:-}")"
  OS_VERSION="$(. /etc/os-release && printf '%s' "${VERSION_ID:-}")"
  OS_CODENAME="$(. /etc/os-release && printf '%s' "${VERSION_CODENAME:-}")"
  OS_NAME="$(. /etc/os-release && printf '%s' "${PRETTY_NAME:-unknown}")"
  case "$OS_ID:$OS_VERSION" in
    ubuntu:22.04 | ubuntu:24.04 | ubuntu:26.04 | debian:12 | debian:13) ;;
    *)
      warn "Tested on Ubuntu 22.04/24.04 and Debian 12; found $OS_NAME"
      ask_yes_no "Continue anyway?" n || exit 1
      ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) ARCH=amd64 ;;
    aarch64 | arm64) ARCH=arm64 ;;
    *) fail "Unsupported CPU architecture: $(uname -m)" ;;
  esac
  command -v systemctl >/dev/null || fail "systemd is required"
  info "$OS_NAME, $ARCH"

  if [ -e "$INSTALL_DIR/current" ] && [ "$FORCE" -eq 0 ]; then
    fail "aiodeploy is already installed. Use 'aio update' or rerun with --force."
  fi

  local busy
  busy="$(ss -ltnpH 2>/dev/null | awk '$4 ~ /:(80|443)$/' | grep -v '"caddy"' || true)"
  if [ -n "$busy" ]; then
    printf '%s\n' "$busy" >&2
    fail "Ports 80/443 are already in use by another program. Stop it (e.g. nginx, apache2) and retry."
  fi
}

install_packages() {
  step "Installing base packages"
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=a
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates gnupg git ufw tar xz-utils iproute2 >/dev/null
}

install_caddy() {
  step "Installing Caddy"
  if ! command -v caddy >/dev/null; then
    curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key |
      gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
      -o /etc/apt/sources.list.d/caddy-stable.list
    chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy >/dev/null
  fi
  if systemctl is-enabled --quiet caddy 2>/dev/null || systemctl is-active --quiet caddy 2>/dev/null; then
    warn "Switching Caddy to API mode; the existing Caddyfile is no longer used"
    systemctl disable --now caddy >/dev/null 2>&1 || true
  fi
  systemctl enable --now caddy-api >/dev/null
  for _ in $(seq 1 20); do
    curl -fsS http://127.0.0.1:2019/config/ >/dev/null 2>&1 && break
    sleep 0.5
  done
  curl -fsS http://127.0.0.1:2019/config/ >/dev/null 2>&1 || fail "Caddy admin API did not start (journalctl -u caddy-api)"
  info "$(caddy version | cut -d' ' -f1)"
}

install_docker() {
  if command -v docker >/dev/null; then
    step "Docker is already installed"
    info "$(docker --version)"
    return
  fi
  if [ "$INSTALL_DOCKER" = "ask" ]; then
    if ask_yes_no "Install Docker? Apps run in containers (recommended)" y; then
      INSTALL_DOCKER=yes
    else
      INSTALL_DOCKER=no
    fi
  fi
  if [ "$INSTALL_DOCKER" != "yes" ]; then
    warn "Skipping Docker. Apps cannot be deployed until Docker is installed."
    return
  fi
  step "Installing Docker"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$OS_ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
    "$(dpkg --print-architecture)" "$OS_ID" "$OS_CODENAME" >/etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io >/dev/null
  systemctl enable --now docker >/dev/null
  info "$(docker --version)"
}

download_release() {
  step "Downloading aiodeploy"
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  if [ -n "$TARBALL" ]; then
    [ -f "$TARBALL" ] || fail "No such file: $TARBALL"
    cp "$TARBALL" "$WORK/release.tar.gz"
    TAG="$(tar -xzOf "$WORK/release.tar.gz" --wildcards '*/VERSION' | head -n1)"
    TAG="v${TAG#v}"
    info "Using local archive $TARBALL ($TAG)"
  else
    if [ "$REQUESTED_VERSION" = "latest" ]; then
      local url
      url="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest")"
      TAG="${url##*/}"
      [[ "$TAG" == v* ]] || fail "Could not find the latest release of $REPO"
    else
      TAG="v${REQUESTED_VERSION#v}"
    fi
    local name="aiodeploy-$TAG-linux-$ARCH.tar.gz"
    local base="https://github.com/$REPO/releases/download/$TAG"
    info "$base/$name"
    curl -fsSL "$base/$name" -o "$WORK/release.tar.gz"
    curl -fsSL "$base/SHA256SUMS" -o "$WORK/SHA256SUMS"
    local expected actual
    expected="$(awk -v file="$name" '$2 == file || $2 == "*"file { print $1 }' "$WORK/SHA256SUMS")"
    actual="$(sha256sum "$WORK/release.tar.gz" | awk '{ print $1 }')"
    [ -n "$expected" ] && [ "$expected" = "$actual" ] || fail "Checksum mismatch for $name"
  fi

  RELEASE_DIR="$INSTALL_DIR/releases/$TAG"
  rm -rf "$RELEASE_DIR"
  mkdir -p "$RELEASE_DIR"
  tar -xzf "$WORK/release.tar.gz" -C "$RELEASE_DIR" --strip-components=1
  [ -x "$RELEASE_DIR/node/bin/node" ] || fail "The release archive is incomplete"
  ln -sfn "$RELEASE_DIR" "$INSTALL_DIR/current.new"
  mv -T "$INSTALL_DIR/current.new" "$INSTALL_DIR/current"
  install -m 0755 "$RELEASE_DIR/bin/aio" /usr/local/bin/aio
  install -m 0644 "$RELEASE_DIR/systemd/aiodeploy.service" "$UNIT_FILE"
  info "Installed $TAG to $RELEASE_DIR"
}

free_port() {
  local port=3000
  while ss -ltnH "( sport = :$port )" 2>/dev/null | grep -q .; do
    port=$((port + 1))
  done
  printf '%s' "$port"
}

write_config() {
  step "Writing configuration"
  install -d -m 0700 "$DATA_DIR"
  install -d -m 0755 "$ENV_DIR"
  if [ ! -f "$ENV_FILE" ]; then
    umask 077
    cat >"$ENV_FILE" <<ENV
NODE_ENV=production
AIO_HOST=127.0.0.1
AIO_PORT=$(free_port)
AIO_DATA_DIR=$DATA_DIR
AIO_TRUST_PROXY=true
AIO_CADDY_URL=http://127.0.0.1:2019
AIO_REPO=$REPO
ENV
    umask 022
    info "Created $ENV_FILE"
  else
    info "Keeping existing $ENV_FILE"
  fi
}

configure_firewall() {
  step "Configuring the firewall"
  if ! command -v ufw >/dev/null; then
    warn "ufw not found, skipping"
    return
  fi
  local ports
  ports="$( (sshd -T 2>/dev/null || true) | awk '$1 == "port" { print $2 }' | sort -u)"
  [ -n "$ports" ] || ports=22
  local rules_ok=1
  for port in $ports; do
    ufw allow "$port/tcp" comment "ssh" >/dev/null 2>&1 || rules_ok=0
  done
  ufw allow 80/tcp comment "aiodeploy http" >/dev/null 2>&1 || rules_ok=0
  ufw allow 443/tcp comment "aiodeploy https" >/dev/null 2>&1 || rules_ok=0
  ufw allow 443/udp comment "aiodeploy http3" >/dev/null 2>&1 || rules_ok=0
  if [ "$rules_ok" -eq 0 ]; then
    warn "Could not add firewall rules; leaving ufw unchanged. Open ports 80 and 443 yourself."
  elif ufw status 2>/dev/null | grep -q "Status: active"; then
    info "ufw already active, added rules for 80 and 443"
  elif ufw --force enable >/dev/null 2>&1; then
    info "ufw enabled: ssh ($(echo "$ports" | tr '\n' ' ' | sed 's/ $//')), 80, 443"
  else
    warn "Could not enable ufw. Open ports 80 and 443 yourself."
  fi
}

run_setup() {
  step "Setting up the panel"
  local args=(setup)
  [ -n "$DOMAIN" ] && args+=(--domain "$DOMAIN")
  [ -n "$EMAIL" ] && args+=(--email "$EMAIL")
  if [ -n "$TTY" ]; then
    /usr/local/bin/aio "${args[@]}" <"$TTY"
  else
    args+=(--yes --no-owner)
    /usr/local/bin/aio "${args[@]}"
  fi
}

start_panel() {
  step "Starting aiodeploy"
  systemctl daemon-reload
  systemctl enable aiodeploy >/dev/null 2>&1
  systemctl restart aiodeploy
  local port
  port="$(awk -F= '$1 == "AIO_PORT" { print $2 }' "$ENV_FILE")"
  for _ in $(seq 1 60); do
    curl -fsS "http://127.0.0.1:${port:-3000}/api/health" >/dev/null 2>&1 && return
    sleep 0.5
  done
  fail "The panel did not start. See: journalctl -u aiodeploy -n 100"
}

finish() {
  local url setup_link invocation
  url="$(awk -F= '$1 == "AIO_PUBLIC_URL" { print $2 }' "$ENV_FILE" | tr -d '"')"
  invocation="$(systemctl show -p InvocationID --value aiodeploy 2>/dev/null || true)"
  setup_link=""
  if [ -n "$invocation" ]; then
    setup_link="$(journalctl "_SYSTEMD_INVOCATION_ID=$invocation" --no-pager 2>/dev/null | grep -o 'https\?://[^ ]*/setup?token=[^ ]*' | tail -n1 || true)"
  fi
  printf '\n%saiodeploy is running.%s\n\n' "$GREEN$BOLD" "$RESET"
  if [ -n "$setup_link" ]; then
    printf '  Create the owner account: %s%s%s\n' "$BOLD" "$setup_link" "$RESET"
  else
    printf '  Panel: %s%s%s\n' "$BOLD" "${url:-http://<server-ip>}" "$RESET"
  fi
  printf '  Manage it with: %saio status%s, %saio logs%s, %saio update%s\n\n' "$BOLD" "$RESET" "$BOLD" "$RESET" "$BOLD" "$RESET"
  if [[ "$url" == http://* ]]; then
    warn "No domain yet: the panel is served over plain HTTP. Point a domain here and run: aio domain panel.example.com"
  fi
}

check_system
install_packages
install_caddy
install_docker
download_release
write_config
configure_firewall
run_setup
start_panel
finish

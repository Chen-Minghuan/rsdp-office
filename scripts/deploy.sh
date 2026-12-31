#!/usr/bin/env bash
set -euo pipefail
umask 027

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
export DEPLOY_ROOT=${DEPLOY_ROOT:-/opt/rsdp-office}
export ENV_FILE=${ENV_FILE:-$DEPLOY_ROOT/.env}
export IMAGE_TAG=${IMAGE_TAG:-$(git -C "$repo_root" rev-parse --short=12 HEAD)}
export RSDP_COMPOSE_PROJECT=${RSDP_COMPOSE_PROJECT:-rsdp-office}

magpie=${RSDP_TEST_MAGPIE:-0}
if [[ "$magpie" == 1 ]]; then
    if [[ "$RSDP_COMPOSE_PROJECT" != rsdp-office-test || "$DEPLOY_ROOT" != /opt/rsdp-office-test || "$ENV_FILE" != "$DEPLOY_ROOT/.env" ]]; then
        echo "Magpie 仅允许在 Office 测试环境启用。" >&2
        exit 1
    fi
elif [[ "$magpie" != 0 ]]; then
    echo "RSDP_TEST_MAGPIE 必须为 0 或 1。" >&2
    exit 1
fi

compose() {
    local files=(-f "$1")
    if [[ "$magpie" == 1 ]]; then
        files+=(-f "$(dirname "$1")/deploy/compose.magpie.test.yaml")
    fi
    docker compose --project-name "$RSDP_COMPOSE_PROJECT" --env-file "$ENV_FILE" "${files[@]}" "${@:2}"
}

check() {
    for tool in docker curl git flock python3 gzip; do
        command -v "$tool" >/dev/null || { echo "缺少命令：$tool" >&2; exit 1; }
    done
    docker info >/dev/null
    docker compose version
    test -r "$ENV_FILE" || { echo "无法读取服务器配置：$ENV_FILE" >&2; exit 1; }
    python3 - "$ENV_FILE" "$repo_root/compose.deploy.yaml" <<'PY'
import os, stat, subprocess, sys
from pathlib import Path
p = Path(sys.argv[1])
if stat.S_IMODE(p.stat().st_mode) & 0o007:
    sys.exit('.env 不应允许其他用户访问；请设置为 0640 或 0600。')
values = {}
for line in p.read_text().splitlines():
    if line.strip() and not line.lstrip().startswith('#') and '=' in line:
        key, value = line.split('=', 1)
        values[key.strip()] = value.strip().strip('\"\'')
for key in ('POSTGRES_PASSWORD', 'DASHSCOPE_API_KEY', 'RSDP_AUTH_SECRET'):
    if not values.get(key):
        sys.exit('服务器 .env 缺少 ' + key)
if len(values['RSDP_AUTH_SECRET']) < 32:
    sys.exit('RSDP_AUTH_SECRET 至少需要 32 个字符。')
project = os.environ['RSDP_COMPOSE_PROJECT']
if project == 'rsdp-office-test':
    expected = {
        'POSTGRES_DB': 'office_test',
        'RSDP_DATA_DIR': '/opt/rsdp-office-test/data',
        'RSDP_HTTP_PORT': '3003',
        'RSDP_OFFICE_SUBPATH_PORT': '3004',
        'RSDP_MAIN_BASE_URL': 'https://rsdp-test.rooom.vip',
    }
    for key, value in expected.items():
        if values.get(key) != value:
            sys.exit('测试环境隔离配置不符：' + key)
    for key in ('RSDP_MAIN_USERNAME', 'RSDP_MAIN_PASSWORD'):
        if not values.get(key):
            sys.exit('测试商品服务账号配置缺失：' + key)
if not values.get('RSDP_BOOTSTRAP_PASSWORD'):
    # PostgreSQL owns its data directory; Jenkins need not read it on the host.
    result = subprocess.run([
        'docker', 'compose', '--project-name', project, '--env-file', str(p),
        '-f', sys.argv[2], 'exec', '-T', 'postgres', 'sh', '-c',
        '''psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM office_user WHERE status='active'"'''
    ], capture_output=True, text=True)
    if result.returncode or not result.stdout.strip().isdigit() or int(result.stdout.strip()) == 0:
        sys.exit('未能核验已有有效用户；首次部署必须配置 RSDP_BOOTSTRAP_PASSWORD。')
print('服务器 .env 必填项及权限检查通过（不输出配置值）。')
PY
    compose "$repo_root/compose.deploy.yaml" config --quiet
    if [[ "$magpie" == 1 ]]; then
        docker network inspect magpie-office_gateway >/dev/null
        test "$(docker network inspect magpie-office_clients --format '{{.Internal}}')" = true || {
            echo 'Magpie 客户端内网不可用。' >&2
            exit 1
        }
    fi
    for dir in release backups; do
        test -w "$DEPLOY_ROOT/$dir" || { echo "无写入权限：$DEPLOY_ROOT/$dir" >&2; exit 1; }
    done
}

case "${1:-check}" in
    check)
        check
        ;;
    build)
        check
        compose "$repo_root/compose.deploy.yaml" pull --policy missing postgres
        compose "$repo_root/compose.deploy.yaml" build
        ;;
    deploy)
        check
        for image in "rsdp-office-backend:$IMAGE_TAG" "rsdp-office-cad-parser:$IMAGE_TAG" "rsdp-office-frontend:$IMAGE_TAG" "rsdp-office-frontend-office:$IMAGE_TAG" postgres:16-alpine; do
            docker image inspect "$image" >/dev/null
        done
        exec 9>"$DEPLOY_ROOT/release/deploy.lock"
        flock -n 9 || { echo '已有部署进行中。' >&2; exit 1; }
        release="$DEPLOY_ROOT/release/$IMAGE_TAG"
        mkdir -p "$release/backend/cad-parser" "$release/frontend" "$release/db/migrations"
        # Store only non-secret deployment files, outside Jenkins' workspace.
        cp "$repo_root/compose.deploy.yaml" "$release/compose.deploy.yaml"
        if [[ "$magpie" == 1 ]]; then
            docker image inspect "rsdp-office-test-dashscope:$IMAGE_TAG" >/dev/null
            mkdir -p "$release/deploy/magpie-dashscope"
            cp "$repo_root/deploy/compose.magpie.test.yaml" "$release/deploy/"
            cp "$repo_root/deploy/magpie-dashscope/"{Dockerfile,server.mjs,server.test.mjs} "$release/deploy/magpie-dashscope/"
            # Verify the exact release image, TLS and restricted key before stopping any service.
            compose "$release/compose.deploy.yaml" run --no-deps --rm -T --pull never --entrypoint java office-backend \
                -Dloader.main=com.rsdp.officeproduct.importer.office.service.LocationGatewayCheck \
                -cp app.jar org.springframework.boot.loader.PropertiesLauncher
        fi
        running=$(compose "$release/compose.deploy.yaml" ps --status running --services)
        if [[ "$magpie" == 1 && "$running" == *office-backend* && "$running" == *postgres* ]]; then
            # Never replace the gateway address while a submitted image still needs polling.
            compose "$release/compose.deploy.yaml" exec -T postgres sh -ec '
                test "$POSTGRES_DB" = office_test
                exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d office_test
            ' <<'SQL'
DO $$
BEGIN
    IF EXISTS (SELECT FROM office_render_preview WHERE status IN ('SUBMITTING','PENDING','POLLING','RUNNING','DOWNLOAD_PENDING','DOWNLOADING')
        OR (snapshot_json->'renderProductReferences' ?| array['qualityRun','locationRun']
            AND updated_at > (now() AT TIME ZONE 'UTC') - interval '11 minutes'))
        OR EXISTS (SELECT FROM office_product_bundle_render WHERE status IN ('SUBMITTING','PENDING','POLLING','RUNNING','DOWNLOAD_PENDING','DOWNLOADING')) THEN
        RAISE EXCEPTION '测试站仍有进行中的生图或审核任务，保留原服务';
    END IF;
END $$;
SQL
        fi
        cp "$repo_root/backend/src/main/resources/db/schema.sql" "$release/db/schema.sql"
        cp "$repo_root/backend/src/main/resources/db/migrations/"V*.sql "$release/db/migrations/"
        stamp=$(date -u +%Y%m%dT%H%M%SZ)
        if [[ "$running" == *office-backend* ]]; then
            compose "$release/compose.deploy.yaml" stop frontend office-backend
        fi
        # No down/-v, pruning, or automatic rollback across schema migrations.
        compose "$release/compose.deploy.yaml" up -d --no-build --pull never --wait --wait-timeout 180 postgres cad-parser
        # Also back up an existing database whose container was stopped before
        # deployment. A first installation simply backs up its empty database.
        backup="$DEPLOY_ROOT/backups/$stamp-$IMAGE_TAG.sql.gz"
        compose "$release/compose.deploy.yaml" exec -T postgres sh -c \
            'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip > "$backup"
        gzip -t "$backup"
        test -s "$backup"
        echo "数据库备份：$backup"
        # The application's startup handles its other migrations. These two
        # spatial migrations require explicit application, including on a new DB.
        cat "$release/db/schema.sql" "$release/db/migrations/"V*.sql | \
            compose "$release/compose.deploy.yaml" exec -T postgres sh -c \
                'psql -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$release/migrations.log"
        compose "$release/compose.deploy.yaml" up -d --no-build --pull never --wait --wait-timeout 300
        port=$(compose "$release/compose.deploy.yaml" port frontend 80)
        curl --fail --silent "http://$port/healthz" >/dev/null
        code=$(curl --silent --output /dev/null --write-out '%{http_code}' "http://$port/api/auth/me")
        test "$code" = 401 || { echo "匿名认证检查失败：HTTP $code" >&2; exit 1; }
        printf '%s\n' "$IMAGE_TAG" > "$DEPLOY_ROOT/release/current-image-tag"
        compose "$release/compose.deploy.yaml" ps
        echo "已部署 $IMAGE_TAG；本机入口 http://$port，公网需通过 HTTPS 反向代理。"
        ;;
    *)
        echo 'Usage: bash scripts/deploy.sh {check|build|deploy}' >&2
        exit 2
        ;;
esac

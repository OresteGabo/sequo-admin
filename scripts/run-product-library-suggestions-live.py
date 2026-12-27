#!/usr/bin/env python3
"""Start a disposable loopback PostgreSQL, actual API and Vite for suggestion acceptance."""
import argparse
import http.client
import json
import os
from pathlib import Path
import runpy
import shlex
import shutil
import signal
import subprocess
import tempfile
import time
from uuid import uuid4
from zipfile import ZipFile

WORKSPACE = runpy.run_path(str(Path(__file__).with_name("local-workspace.py")))
RESOURCE = "BOOT-INF/classes/product-library-suggestions/snapshot.json"
PACKS = "/api/admin/web/catalog/packaged-items"
BRANDS = "/api/admin/web/catalog/packaged-brands"


def fixture_jar(source, target, snapshot):
    raw = snapshot.read_bytes()
    dataset = json.loads(raw)
    if not dataset["revision"].startswith("acceptance-synthetic-") or len(dataset["items"]) < 10_000:
        raise ValueError("Supply the generated 10,000+ synthetic snapshot.")
    if any(not item["id"].startswith("tgo-pack-acceptance-") for item in dataset["items"]):
        raise ValueError("The snapshot must contain synthetic acceptance IDs only.")
    with ZipFile(source) as source_jar, ZipFile(target, "w") as fixture:
        if RESOURCE not in source_jar.namelist():
            raise ValueError("Use the API Spring Boot JAR with its bundled suggestion resource.")
        for entry in source_jar.infolist():
            fixture.writestr(entry, raw if entry.filename == RESOURCE else source_jar.read(entry))
    return dataset


def api_request(api_port, origin, path, body=None, token=None):
    connection = http.client.HTTPConnection("127.0.0.1", api_port, timeout=30)
    headers = {"Accept": "application/json", "Origin": origin}
    if token:
        headers["Authorization"] = "Bearer " + token
    if body is not None:
        headers["Content-Type"] = "application/json"
    try:
        connection.request("GET" if body is None else "POST", path,
                           None if body is None else json.dumps(body), headers)
        response = connection.getresponse()
        payload = json.loads(response.read())
        if response.status not in (200, 201):
            raise RuntimeError(f"Local API {path} returned {response.status} ({payload.get('code', 'unknown')}).")
        return payload
    finally:
        connection.close()


def seed_catalog(request, dataset):
    existing = next(row for row in dataset["items"] if row["id"] == "tgo-pack-acceptance-existing-item")
    brand = request(BRANDS, {
        "name": existing["brand"]["name"], "aliases": existing["brand"]["aliases"],
        "idempotencyKey": str(uuid4()),
    })
    variant = existing["variant"]
    material = existing["packagingMaterial"]
    if material.casefold() not in variant.casefold():
        variant = " · ".join(filter(None, (variant, material)))
    item = request(PACKS, {
        "name": existing.get("nameEn") or existing["name"], "nameFr": existing["nameFr"],
        "brandId": brand["id"], "category": existing["category"], "subcategory": existing["subcategory"],
        "familyId": existing["familyId"], "variant": variant, "packType": existing["packType"],
        "netQuantity": existing["netQuantity"], "netUnit": existing["netUnit"], "packCount": existing["packCount"],
        "barcode": existing["barcode"]["value"], "idempotencyKey": str(uuid4()),
    })
    return {"knownBrandId": brand["id"], "knownItemId": item["id"]}


def accept(args, scratch):
    workspace = WORKSPACE["load_settings"](scratch)
    env = WORKSPACE["clean_environment"]()
    env.setdefault("LC_ALL", "C")
    java = WORKSPACE["java_home"](env) / "bin/java"
    database = "sequo_admin_dev_suggestions"
    db_port, api_port, web_port = (int(value) for value in args.ports.split(","))
    if len({db_port, api_port, web_port}) != 3:
        raise ValueError("PostgreSQL, API and web ports must be different.")
    for selected_port in (db_port, api_port, web_port):
        WORKSPACE["require_free_port"](selected_port)
    origin = f"http://127.0.0.1:{web_port}"
    api = f"http://127.0.0.1:{api_port}"
    if not args.pg_bin:
        pg_config = shutil.which("pg_config", path=env.get("PATH"))
        if not pg_config:
            raise RuntimeError("Set --pg-bin to the PostgreSQL server bin directory.")
        args.pg_bin = Path(subprocess.check_output([pg_config, "--bindir"], env=env, text=True).strip())
    processes = WORKSPACE["Processes"]()
    cluster = scratch / "pg"
    log = scratch / "postgres.log"
    psql = [
        str(args.pg_bin / "psql"), "-X", "-v", "ON_ERROR_STOP=1",
        "-h", str(scratch), "-p", str(db_port), "-U", database,
    ]

    def counts():
        value = subprocess.check_output(psql + [database, "-At", "-c",
            "select (select count(*) from product_library_items), (select count(*) from product_library_brands), "
            "(select count(*) from product_library_changes)"], env=env, text=True).strip()
        return dict(zip(("items", "brands", "changes"), map(int, value.split("|"))))

    try:
        snapshot = fixture_jar(args.api_jar, scratch / "api.jar", args.snapshot)
        WORKSPACE["private_write"](scratch / "pg-password", workspace["databasePassword"] + "\n")
        processes.run([str(args.pg_bin / "initdb"), "-D", str(cluster), "-U", database,
                       "--auth-local=trust", "--auth-host=scram-sha-256",
                       f"--pwfile={scratch / 'pg-password'}", "--no-locale", "-E", "UTF8"],
                      scratch, env, scratch / "initdb.log")
        processes.run([str(args.pg_bin / "pg_ctl"), "-D", str(cluster), "-l", str(log), "-w", "start",
                       "-o", f"-h 127.0.0.1 -p {db_port} -k {shlex.quote(str(scratch))} -c shared_buffers=32MB -c max_connections=30"],
                      scratch, env, scratch / "postgres-start.log")
        processes.run(psql + ["postgres", "-c", f"CREATE DATABASE {database}"],
                      scratch, env, scratch / "db-create.log")
        api_properties = WORKSPACE["api_properties"]
        api_properties.__globals__.update(API_PORT=api_port, DB_PORT=db_port, DATABASE=database, WEB_URL=origin)
        WORKSPACE["private_write"](scratch / "api.properties", api_properties(workspace))
        server = processes.start([str(java), "-Xmx768m", "-jar", str(scratch / "api.jar"),
                                  f"--spring.config.location={(scratch / 'api.properties').as_uri()}"],
                                 scratch, env, scratch / "api.log")
        WORKSPACE["wait_http"](api + "/actuator/health", server)
        activated = counts()
        processes.run(psql + [database], scratch, env, scratch / "admin-seed.log", WORKSPACE["seed_sql"](workspace))
        session = api_request(api_port, origin, "/api/admin-auth/development-session", {
            "deviceId": str(uuid4()), "deviceLabel": "Suggestion acceptance automation",
        })
        if session["user"]["id"] != workspace["fixtureUserId"]:
            raise RuntimeError("Wrong fixture administrator.")
        token = session["accessToken"]

        def request(path, body=None):
            return api_request(api_port, origin, path, body, token)

        results = request(PACKS + "/suggestions?limit=1")
        if results["datasetRevision"] != snapshot["revision"] or not results["hasMore"] or any(activated.values()) or counts() != activated:
            raise RuntimeError("Snapshot activation or search did not preserve the empty library.")
        initial = seed_catalog(request, snapshot)
        manifest = {
            "webOrigin": origin, "apiOrigin": api, "revision": snapshot["revision"],
            "syntheticRows": len(snapshot["items"]), "afterActivationAndSearch": activated,
            "browserStart": counts(), **initial,
        }
        token_path = scratch / "access-token"
        WORKSPACE["private_write"](token_path, token + "\n")
        admin = Path(__file__).resolve().parents[1]
        (scratch / "node_modules").symlink_to(admin / "node_modules", target_is_directory=True)
        vite_config = WORKSPACE["generated_vite_config"]
        vite_config.__globals__.update(API_URL=api, WEB_PORT=web_port)
        WORKSPACE["private_write"](scratch / "vite.config.mjs", vite_config(admin))
        web = processes.start(["node", str(admin / "node_modules/vite/bin/vite.js"), "--config",
                               str(scratch / "vite.config.mjs"), "--mode", "local-workspace"],
                              scratch, dict(env, VITE_SEQUO_API_BASE_URL=api), scratch / "web.log")
        WORKSPACE["wait_http"](origin, web, timeout=45)
        if args.evidence:
            args.evidence.write_text(json.dumps(manifest, indent=2) + "\n")
        WORKSPACE["private_write"](args.ready_file, json.dumps({**manifest, "tokenFile": str(token_path), "launcherPid": os.getpid()}) + "\n")
        print(f"Disposable PostgreSQL, API and Admin ready. Connection manifest: {args.ready_file}", flush=True)
        while server.poll() is None and web.poll() is None:
            time.sleep(0.5)
        raise RuntimeError("A local service stopped.")
    except (RuntimeError, ValueError, WORKSPACE["WorkspaceError"], subprocess.CalledProcessError) as error:
        print(str(error), flush=True)
        for name in ("postgres-start.log", "api.log", "admin-seed.log", "web.log"):
            source = scratch / name
            if source.exists() and args.error_dir:
                args.error_dir.mkdir(parents=True, exist_ok=True)
                WORKSPACE["private_write"](args.error_dir / name, source.read_text(errors="replace")[-20000:])
        raise SystemExit(1)
    finally:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        try:
            processes.stop()
        finally:
            subprocess.run([str(args.pg_bin / "pg_ctl"), "-D", str(cluster), "-m", "fast", "-w", "stop"],
                           env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            args.ready_file.unlink(missing_ok=True)


def stop_on_signal(signum, frame):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-jar", required=True, type=Path)
    parser.add_argument("--snapshot", required=True, type=Path)
    parser.add_argument("--ready-file", required=True, type=Path)
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--error-dir", type=Path)
    parser.add_argument("--pg-bin", type=Path)
    parser.add_argument("--ports", default="56081,56082,56083", help="Unused loopback ports for PostgreSQL, API, and Vite.")
    args = parser.parse_args()
    if args.ready_file.exists():
        parser.error("Choose an unused ready file for this instance.")
    signal.signal(signal.SIGTERM, stop_on_signal)
    with tempfile.TemporaryDirectory(prefix="sequo-suggestion-live-", dir="/tmp") as directory:
        try:
            accept(args, Path(directory))
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

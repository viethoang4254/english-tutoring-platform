"""Bounded TASK-009 CI support. Never targets a developer or shared database."""
from contextlib import contextmanager
import base64
from email import policy
from email.parser import Parser
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import smtplib
import socket
import ssl
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "tools/google-test"))
from migration_inventory import inventory

DB = "task009_profile_browser_ci"
URL = f"jdbc:postgresql://127.0.0.1:15434/{DB}"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def root():
    require(os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted",
            "GitHub-hosted CI required")
    return Path(os.environ["RUNNER_TEMP"]) / "task009"


class ResourceFailure(RuntimeError):
    pass


class ReadinessTimeout(RuntimeError):
    pass


class CommandFailure(RuntimeError):
    def __init__(self, exit_code):
        super().__init__("CI command failed; private output withheld")
        self.exit_code = exit_code


def compiler_diagnostics(output):
    # Emit only repository-known Java paths, numeric locations and fixed categories.
    known = {str(p.relative_to(REPO)).replace("\\", "/") for p in (REPO / "backend/src").rglob("*.java")}
    found = []
    recognized = 0
    unrecognized = 0
    root_path = REPO.as_posix().rstrip("/") + "/"
    output = re.sub(r"\x1b\[[0-9;]*m", "", output).replace("\\", "/")
    pattern = r"^\[ERROR\][ \t]+(.+?\.java):(?:\[(\d+),(\d+)\]|(\d+):(?:(\d+):)?)[ \t]*(?:error: )?(.*)$"
    for record in output.splitlines():
        if not record.startswith("[ERROR]"):
            continue
        match = re.fullmatch(pattern, record)
        if not match:
            unrecognized += 1
            continue
        path, bracket_line, bracket_column, plain_line, plain_column, message = match.groups()
        if path.startswith(root_path):
            path = path[len(root_path):]
        elif path.startswith("src/"):
            path = "backend/" + path
        line, column = bracket_line or plain_line, bracket_column or plain_column
        category = next((value for prefix, value in (
            ("cannot find symbol", "unresolved-symbol"),
            ("incompatible types", "incompatible-types"),
            ("reference to ", "ambiguous-reference"),
            ("no suitable method", "method-signature"),
            ("method ", "method-signature"),
            ("package ", "package-resolution"),
            ("illegal ", "syntax"),
        ) if message.startswith(prefix)), "compiler-error")
        if path in known and len(line) <= 7 and (not column or len(column) <= 7):
            recognized += 1
            item = {"file": path, "line": int(line), "column": int(column) if column else None, "category": category}
            if item not in found:
                found.append(item)
        else:
            unrecognized += 1
    return found[:20], {"recognized_diagnostics": recognized,
                       "unrecognized_error_records": unrecognized,
                       "unique_locations": len(found), "emitted_locations": min(20, len(found))}


def compiler_locations(output):
    return compiler_diagnostics(output)[0]



def maven_diagnostics(output):
    """Classify fixed Maven markers only; never return arbitrary output text."""
    clean = re.sub(r"\x1b\[[0-9;]*m", "", output)
    phase = "unknown"
    goals = re.findall(r"Failed to execute goal [^\r\n]*?:(compile|testCompile|test)\b", clean)
    if goals:
        phase = {"compile": "java-compilation", "testCompile": "test-compilation", "test": "surefire"}[goals[-1]]
    category = next((category for marker, category in (
        ("Could not resolve dependencies", "dependency-resolution"),
        ("Non-resolvable parent POM", "dependency-resolution"),
        ("could not be resolved", "dependency-or-plugin-resolution"),
        ("Could not create the Java Virtual Machine", "jvm-startup"),
        ("The forked VM terminated without properly saying goodbye", "forked-jvm-termination"),
        ("No tests matching pattern", "test-discovery"),
        ("No tests were executed", "test-discovery"),
        ("There was an error in the forked process", "surefire-fork-error"),
        ("There are test failures", "test-failures"),
        ("COMPILATION ERROR", "compilation-error"),
    ) if marker in clean), "unclassified-maven-failure")
    if category in {"dependency-resolution", "dependency-or-plugin-resolution", "jvm-startup"}:
        phase = category
    locations, counts = compiler_diagnostics(clean)
    return {"phase": phase, "category": category, "locations": locations, **counts}


def run(args, *, data=None, cwd=None, timeout=120, compilation=False, maven_diagnostic=False):
    result = subprocess.run(args, input=data, text=True, capture_output=True, cwd=cwd, timeout=timeout)
    if result.returncode != 0:
        failure = CommandFailure(result.returncode)
        if compilation:
            failure.locations, failure.diagnostic_counts = compiler_diagnostics(result.stdout + "\n" + result.stderr)
        if maven_diagnostic:
            try:
                details = maven_diagnostics(result.stdout + "\n" + result.stderr)
            except Exception:
                details = {"phase": "unknown", "category": "diagnostics-unavailable"}
            print(json.dumps({"event": "maven-failure", "exit_code": result.returncode,
                              **details}), flush=True)
        raise failure
    return result.stdout.strip()


def resources(minimum=1536):
    memory = dict(re.findall(r"^(\w+):\s+(\d+)", Path("/proc/meminfo").read_text(), re.M))
    if int(memory["MemTotal"]) < 6_500_000 or int(memory["MemAvailable"]) // 1024 < minimum:
        raise ResourceFailure("Insufficient runner memory")


def port_range():
    values = Path('/proc/sys/net/ipv4/ip_local_port_range').read_text().split()
    require(len(values) == 2 and all(v.isdecimal() for v in values), 'Invalid ephemeral range')
    low, high = map(int, values)
    require(0 < low <= high <= 65535, 'Invalid ephemeral range')
    return low, high


def require_non_ephemeral(port):
    low, high = port_range()
    require(not low <= port <= high, 'CI database port overlaps ephemeral range')


def port_diagnostics(group, port):
    # Best effort: never emit raw subprocess output, exceptions, arguments or environments.
    try:
        result = {'group': group if group in {'category-persistence', 'category-http', 'course-persistence',
                  'google-persistence', 'enrollment-persistence', 'receiving-persistence', 'payment-persistence', 'profile-browser'} else 'unknown',
                  'stage': 'port-availability', 'event': 'socket-diagnostics', 'port': port,
                  'ephemeral_range': None, 'reserved_ports': None, 'sockets': [], 'containers': []}
        try:
            result['ephemeral_range'] = port_range()
            reserved = Path('/proc/sys/net/ipv4/ip_local_reserved_ports').read_text().strip()
            if re.fullmatch(r'[0-9,\-]*', reserved):
                result['reserved_ports'] = reserved
        except Exception:
            pass
        try:
            raw = run(['ss', '-Htanp', 'sport = :' + str(port)], timeout=3)
            states = {'LISTEN', 'ESTAB', 'TIME-WAIT', 'CLOSE-WAIT', 'FIN-WAIT-1', 'FIN-WAIT-2',
                      'LAST-ACK', 'CLOSING', 'SYN-SENT', 'SYN-RECV', 'CLOSED', 'UNCONN'}
            for line in raw.splitlines()[:64]:
                state = line.split()[0] if line.split() else ''
                if state not in states:
                    continue
                owners = []
                for pid in re.findall(r'pid=(\d+)', line):
                    executable = None
                    try:
                        name = Path(os.readlink('/proc/' + pid + '/exe')).name
                        if re.fullmatch(r'[A-Za-z0-9_.+-]{1,80}', name):
                            executable = name
                    except OSError:
                        pass
                    owners.append({'pid': int(pid), 'executable': executable})
                result['sockets'].append({'state': state, 'owners': owners})
        except Exception:
            pass
        try:
            raw = run(['docker', 'ps', '--format', '{{json .}}'], timeout=3)
            for line in raw.splitlines()[:64]:
                item = json.loads(line)
                name = item.get('Names', '')
                # Report only generated CI names; redact arbitrary container metadata.
                name = name if re.fullmatch(r'task009-(?:feature-)?[a-f0-9]{12}', name) else 'other'
                ports = [int(p) for p in re.findall(r':(\d+)->', item.get('Ports', ''))]
                result['containers'].append({'name': name, 'host_ports': ports})
        except Exception:
            pass
        print(json.dumps(result), flush=True)
    except Exception:
        pass


def export(values):
    with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as stream:
        for key, value in values.items():
            require("\n" not in str(value), "Invalid environment value")
            stream.write(f"{key}={value}\n")
    os.environ.update({key: str(value) for key, value in values.items()})


def prepare():
    resources(3072)
    directory = root()
    directory.mkdir(mode=0o700)
    (directory / "mail").mkdir(mode=0o700)
    credentials = {key: secrets.token_hex(24) for key in
                   ("DATABASE_PASSWORD", "SMTP_PASSWORD", "TEST_SMTP_TRUST_PASSWORD")}
    credentials["APP_SECURITY_PASSWORDRESET_HMACSECRET"] = base64.b64encode(secrets.token_bytes(32)).decode()
    for value in credentials.values():
        print("::add-mask::" + value)
    export({**credentials, "TASK009_DIR": str(directory), "TASK009_CONTAINER": "task009-" + secrets.token_hex(6),
            "DATABASE_URL": URL, "DATABASE_USERNAME": "task007_test",
            "SMTP_HOST": "127.0.0.1", "SMTP_PORT": "1025", "SMTP_USERNAME": "task009_sink",
            "SMTP_FROM": "noreply@example.invalid", "TEST_SMTP_USER": "task009_sink",
            "TEST_SMTP_PASSWORD": credentials["SMTP_PASSWORD"],
            "TEST_SMTP_TRUST_STORE": str(directory / "trust.p12"), "TEST_SMTP_CAPTURE_DIR": str(directory / "mail"),
            "APP_SECURITY_JWT_PRIVATEKEY": (directory / "jwt-private.pem").as_uri(),
            "APP_SECURITY_JWT_PUBLICKEY": (directory / "jwt-public.pem").as_uri(),
            "APP_SECURITY_BROWSER_LOCALHTTP": "true", "APP_SECURITY_BROWSER_ALLOWEDORIGINS": "http://127.0.0.1:3000",
            "SERVER_ADDRESS": "127.0.0.1", "SERVER_PORT": "8081",
            "SPRING_FLYWAY_ENABLED": "true", "SPRING_FLYWAY_CLEANDISABLED": "true", "SPRING_FLYWAY_TARGET": "17",
            "SPRING_JPA_HIBERNATE_DDLAUTO": "validate", "SPRING_SQL_INIT_MODE": "never",
            "NEXT_PUBLIC_API_ORIGIN": "http://127.0.0.1:8081",
            "MAVEN_OPTS": "-Xms64m -Xmx256m -XX:MaxMetaspaceSize=192m"})
    (directory / "pg-password").write_text(credentials["DATABASE_PASSWORD"], encoding="utf-8")
    run(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048", "-out", str(directory / "jwt-private.pem")])
    run(["openssl", "pkey", "-in", str(directory / "jwt-private.pem"), "-pubout", "-out", str(directory / "jwt-public.pem")])
    run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
         "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost", "-keyout", str(directory / "smtp-private.pem"),
         "-out", str(directory / "smtp-cert.pem")])
    # Public CA certificate only: Java can load it without a password in process arguments.
    run(["keytool", "-J-Dkeystore.pkcs12.certProtectionAlgorithm=NONE", "-J-Dkeystore.pkcs12.macAlgorithm=NONE",
         "-importcert", "-noprompt", "-alias", "sink", "-file", str(directory / "smtp-cert.pem"),
         "-keystore", str(directory / "trust.p12"), "-storetype", "PKCS12", "-storepass:env", "TEST_SMTP_TRUST_PASSWORD"])
    run([sys.executable, "-m", "venv", str(directory / "venv")])
    run([str(directory / "venv/bin/pip"), "install", "aiosmtpd==1.4.6"], timeout=180)


def spawn(name, args, cwd=REPO):
    resources()
    with (root() / (name + ".log")).open("w") as log:
        process = subprocess.Popen(args, cwd=cwd, stdout=log, stderr=log, start_new_session=True)
    (root() / (name + ".pid")).write_text(str(process.pid))


def wait_for(check):
    last_failure = None
    for _ in range(60):
        try:
            check()
            return
        except (OSError, RuntimeError, smtplib.SMTPException) as failure:
            last_failure = failure
            time.sleep(1)
    raise ReadinessTimeout("Required isolated service did not become ready") from last_failure


def smtp_check():
    context = ssl.create_default_context(cafile=str(root() / "smtp-cert.pem"))
    with smtplib.SMTP("127.0.0.1", 1025, timeout=5) as client:
        client.ehlo()
        require(not client.has_extn("auth"), "AUTH exposed before TLS")
        require(client.mail("noreply@example.invalid")[0] == 530, "STARTTLS must be mandatory")
        client.starttls(context=context)
        client.ehlo()
        require(client.mail("noreply@example.invalid")[0] == 530, "SMTP authentication must be mandatory")
        client.login(os.environ["SMTP_USERNAME"], os.environ["SMTP_PASSWORD"])
        require(client.mail("noreply@example.invalid")[0] == 250, "Authenticated SMTP unavailable")
        require(client.rcpt("forbidden@example.com")[0] == 550, "External recipients must be rejected")


def maven(arguments):
    resources()
    run(["bash", "mvnw", "-B", *arguments], cwd=REPO / "backend", timeout=600,
        compilation="test-compile" in arguments, maven_diagnostic=True)


SMTP_STAGES = {"test-compilation", "dependency-classpath", "mockito-agent-resolution",
               "smtp-test-execution", "surefire-report-validation"}


@contextmanager
def smtp_stage(name):
    require(name in SMTP_STAGES, "Invalid diagnostic stage")
    print(json.dumps({"stage": name, "event": "start"}), flush=True)
    try:
        yield
    except Exception as error:
        category = ("command-failed" if isinstance(error, CommandFailure) else
                    "timeout" if isinstance(error, subprocess.TimeoutExpired) else
                    "resource-limit" if isinstance(error, ResourceFailure) else
                    "missing-file" if isinstance(error, FileNotFoundError) else "validation-failed")
        item = {"stage": name, "event": "failure", "category": category}
        if isinstance(error, CommandFailure):
            item["exit_code"] = error.exit_code
        print(json.dumps(item), flush=True)
        if name == "test-compilation" and isinstance(error, CommandFailure):
            locations = getattr(error, "locations", [])
            print(json.dumps({"stage": name, "event": "compiler-summary",
                              **getattr(error, "diagnostic_counts", {"recognized_diagnostics": 0, "unrecognized_error_records": 0, "unique_locations": 0, "emitted_locations": 0}),
                              "category": "source-diagnostics" if locations else "no-recognized-source-diagnostics"}), flush=True)
            for location in locations:
                print(json.dumps({"stage": name, "event": "compiler-location", **location}), flush=True)
        raise
    else:
        print(json.dumps({"stage": name, "event": "completion"}), flush=True)


def smtp_test():
    with smtp_stage("test-compilation"):
        maven(["test-compile"])
    with smtp_stage("dependency-classpath"):
        maven(["dependency:build-classpath", "-Dmdep.includeScope=test",
               "-Dmdep.outputFile=" + str(root() / "classpath")])
    with smtp_stage("mockito-agent-resolution"):
        agent = [p for p in (root() / "classpath").read_text().split(os.pathsep) if Path(p).name.startswith("mockito-core-")]
        require(len(agent) == 1, "Expected one resolved Mockito agent")
        jvm = "-Xms128m -Xmx512m -XX:MaxMetaspaceSize=256m -XX:ReservedCodeCacheSize=128m -javaagent:" + agent[0]
    try:
        with smtp_stage("smtp-test-execution"):
            maven(["-DlocalResetSmtp=true", "-Dtest=LocalResetSmtpTests", "-DforkCount=1", "-DreuseForks=true",
                   "-Djunit.jupiter.execution.parallel.enabled=false", "-DargLine=" + jvm, "test"])
    finally:
        with smtp_stage("surefire-report-validation"):
            report = REPO / "backend/target/surefire-reports/TEST-com.englishlearning.features.auth.service.LocalResetSmtpTests.xml"
            require(report.exists(), "SMTP test report missing")
            suite = ET.parse(report).getroot()
            counts = {k: int(suite.attrib[k]) for k in ("tests", "failures", "errors", "skipped")}
            counts["passed"] = counts["tests"] - counts["failures"] - counts["errors"] - counts["skipped"]
            print("SMTP: " + json.dumps(counts))
            require(counts["passed"] == 1 and counts["tests"] == 1, "SMTP acceptance did not pass")


def container():
    name = os.environ["TASK009_CONTAINER"]
    require(re.fullmatch(r"task009-[a-f0-9]{12}", name) is not None, "Invalid container identity")
    require(os.environ.get("DATABASE_URL") == URL and os.environ.get("DATABASE_USERNAME") == "task007_test",
            "Exact isolated database target required")
    return name


def sql(statement):
    name = container()
    info = json.loads(run(["docker", "inspect", name]))[0]
    require(info["Config"]["Labels"].get("task009") == name, "Unowned container")
    require(info["HostConfig"]["PortBindings"]["5432/tcp"] == [{"HostIp": "127.0.0.1", "HostPort": "15434"}], "Unsafe binding")
    return run(["docker", "exec", "-i", name, "psql", "-X", "-U", "task007_test", "-d", DB,
                "-At", "-v", "ON_ERROR_STOP=1"], data=statement)


def start_db():
    resources()
    try:
        require_non_ephemeral(15434)
        with socket.socket() as check:
            check.bind(("127.0.0.1", 15434))
    except Exception:
        port_diagnostics('profile-browser', 15434)
        raise
    name = container()
    run(["docker", "run", "--detach", "--name", name, "--label", "task009=" + name,
         "--memory", "512m", "--publish", "127.0.0.1:15434:5432", "--env", "POSTGRES_USER=task007_test",
         "--env", "POSTGRES_DB=" + DB, "--env", "POSTGRES_PASSWORD_FILE=/run/secrets/password",
         "--mount", "type=bind,src=" + str(root() / "pg-password") + ",dst=/run/secrets/password,readonly",
         "postgres:18", "-c", "shared_buffers=128MB", "-c", "max_connections=30"], timeout=180)
    wait_for(lambda: require(sql("SELECT current_database()||'|'||current_user") == DB + "|task007_test", "Database identity mismatch"))
    require(sql("SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')") == "0",
            "Fresh empty database required; never clean or reuse")
    (root() / "empty-db-verified").touch()


def start_backend():
    require((root() / "empty-db-verified").exists(), "Missing empty-database preflight")
    container()
    with socket.socket() as check:
        check.bind(("127.0.0.1", 8081))
    maven(["-DskipTests", "package"])
    jars = list((REPO / "backend/target").glob("english-learning-backend-*.jar"))
    require(len(jars) == 1, "Expected one executable backend JAR")
    # Only this disposable, identity-checked CI database may run the controlled V17 SQL.
    controlled_dir = root() / "approved-migrations"
    migrations = inventory(jars[0], stage_v17=controlled_dir)
    os.environ["SPRING_FLYWAY_LOCATIONS"] = f"classpath:db/migration,filesystem:{controlled_dir}"
    # Extend only the browser JVM classpath; the production JAR contains no test adapter.
    adapter = Path("com/englishlearning/features/course/BrowserCourseCoverStorage.class")
    extra = root() / "browser-test-classes"
    (extra / adapter.parent).mkdir(parents=True, exist_ok=True)
    shutil.copyfile(REPO / "backend/target/test-classes" / adapter, extra / adapter)
    spawn("backend", ["java", "-Xms128m", "-Xmx512m", "-XX:MaxMetaspaceSize=256m",
                      "-Djavax.net.ssl.trustStore=" + str(root() / "trust.p12"),
                      "-Djavax.net.ssl.trustStoreType=PKCS12", f"-Dloader.path={extra}", "-Dspring.profiles.active=task009-cover",
                      "-cp", str(jars[0]), "org.springframework.boot.loader.launch.PropertiesLauncher"])
    def ready():
        with urllib.request.urlopen("http://127.0.0.1:8081/api/v1/auth/csrf", timeout=3) as response:
            require(response.status == 200 and bool(json.load(response).get("token")), "Backend not ready")
    wait_for(ready)
    history = sql("SELECT version,script,checksum,success FROM flyway_schema_history ORDER BY installed_rank")
    expected = [f"{i}|{name}|{crc}|t" for i, (name, crc) in enumerate(migrations.items(), 1)]
    require(history.splitlines() == expected, "Unexpected migration history or checksum")
    require(sql("SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename<>'flyway_schema_history'") == "34", "Unexpected table count")
    print("Isolated backend ready; V1-V17 checksums and 34 application tables verified")


def fixture():
    data = json.load(sys.stdin)
    identifier = str(data["id"])
    require(re.fullmatch(r"[1-9][0-9]*", identifier) is not None, "Invalid fixture ID")
    require(sql(f"SELECT count(*) FROM users WHERE id={identifier} AND email LIKE 'ci-%@example.invalid'") == "1", "Fixture account required")
    if data["action"] == "admin":
        require(sql(f"SELECT role FROM users WHERE id={identifier}") == "STUDENT", "Fresh Student fixture required")
        sql(f"UPDATE users SET role='ADMIN',student_login_without_verification=false,email_verified=true WHERE id={identifier}")
    elif data["action"] == "publication-account":
        require(sql(f"SELECT count(*) FROM teacher_applications WHERE teacher_id={identifier} AND status='APPROVED'") == "1", "Approved CI Teacher required")
        print(sql(f"""WITH submission AS (SELECT gen_random_uuid() AS key), inserted AS (
            INSERT INTO teacher_payment_accounts(teacher_id,bank_code,bank_bin,bank_name,account_number,account_holder_name,
              provider,status,review_status,qr_object,qr_sha256,qr_size,submission_key,request_sha256,created_at,updated_at)
            SELECT {identifier},'VCB','970436','CI bank','00001234','CI Teacher','VIETQR','INACTIVE','PENDING',
              key::text||'.png',repeat('a',64),128,key,repeat('b',64),now(),now() FROM submission RETURNING id) SELECT id FROM inserted"""))
    elif data["action"] == "lock":
        sql(f"UPDATE users SET locked=true WHERE id={identifier}")
    elif data["action"] == "snapshot":
        print(sql(f"""SELECT json_build_object(
          'security',md5((to_jsonb(u)-ARRAY['full_name','phone','updated_at'])::text),
          'applications',(SELECT md5(coalesce(jsonb_agg(to_jsonb(a) ORDER BY id)::text,'[]')) FROM teacher_applications a WHERE teacher_id=u.id),
          'teaching',(SELECT md5(coalesce(jsonb_agg(to_jsonb(p))::text,'[]')) FROM teacher_profiles p WHERE teacher_id=u.id),
          'verificationCount',(SELECT count(*) FROM email_verification_credentials WHERE user_id=u.id)) FROM users u WHERE id={identifier}"""))
    else:
        raise RuntimeError("Unknown fixture operation")


def calendar_fixture():
    """Seed only fresh, API-approved Teachers inside the guarded CI container."""
    data = json.load(sys.stdin)
    owners = [str(data[key]) for key in ("owner", "other")]
    require(len(set(owners)) == 2 and all(re.fullmatch(r"[1-9][0-9]*", x) for x in owners), "Distinct numeric owners required")
    for owner in owners:
        require(sql(f"""SELECT count(*) FROM users u WHERE u.id={owner}
          AND u.email LIKE 'ci-%@example.invalid' AND u.role='TEACHER'
          AND u.email_verified AND NOT u.locked
          AND EXISTS(SELECT 1 FROM teacher_applications a WHERE a.teacher_id=u.id AND a.status='APPROVED')""") == "1", "Approved CI Teacher required")
        require(sql(f"SELECT count(*) FROM courses WHERE teacher_id={owner}") == "0", "Fresh owners required")
    # A single statement makes fixture creation atomic.
    print(sql(f"""WITH category AS (
      INSERT INTO course_categories(name,active,created_at,updated_at)
      VALUES ('CI Calendar {owners[0]}',true,now(),now()) RETURNING id
    ), courses AS (
      INSERT INTO courses(teacher_id,category_id,name,description,tuition,currency,min_students,max_students,
        planned_start_date,timezone,session_count,status,created_at,updated_at)
      SELECT owner,category.id,title,'CI disposable calendar',100000,'VND',1,10,
        (now() AT TIME ZONE 'UTC')::date,zone,total,'DRAFT',now(),now()
      FROM category CROSS JOIN (VALUES
        ({owners[0]}::bigint,'CI Calendar A','Asia/Ho_Chi_Minh',6),
        ({owners[1]}::bigint,'CI Calendar B','America/New_York',2)) AS v(owner,title,zone,total)
      RETURNING id,teacher_id
    ), sessions AS (
      INSERT INTO sessions(course_id,session_number,title,content,scheduled_start_at,scheduled_end_at,status,created_at,updated_at)
      SELECT c.id,n,'CI Topic '||n,'CI plain text',
        (date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + offset_start,
        (date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + offset_end,
        status,now(),now()
      FROM courses c CROSS JOIN (VALUES
        (1,interval '12 hours',interval '13 hours','SCHEDULED'),
        (2,interval '14 hours',interval '15 hours','CANCELLED'),
        (3,interval '16 hours',interval '17 hours','SCHEDULED'),
        (4,interval '18 hours',interval '19 hours','SCHEDULED'),
        (5,interval '23 hours 30 minutes',interval '24 hours 30 minutes','SCHEDULED'),
        (6,interval '12 hours',interval '13 hours','CANCELLED')) AS v(n,offset_start,offset_end,status)
      WHERE c.teacher_id={owners[0]} OR n<=2 RETURNING id
    ) SELECT json_build_object('ownerCourse',(SELECT id::text FROM courses WHERE teacher_id={owners[0]}),
       'otherCourse',(SELECT id::text FROM courses WHERE teacher_id={owners[1]}),
       'sessionCount',(SELECT count(*) FROM sessions),
       'day',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD'))"""))


def verification_code():
    email = json.load(sys.stdin)["email"]
    require(re.fullmatch(r"ci-[a-f0-9-]+@example\.invalid", email) is not None, "Fixture recipient required")
    matches = []
    for path in (root() / "mail").glob("*.json"):
        capture = json.loads(path.read_text())
        if capture["to"] == [email]:
            message = Parser(policy=policy.default).parsestr(capture["message"])
            if message["Subject"] == "Verify your English Tutoring Platform email":
                matches.extend(re.findall(r"(?m)^[A-Za-z0-9_-]{43}\r?$", message.get_content()))
    require(len(matches) == 1, "Expected exactly one captured verification message")
    # Private pipe to the browser fixture, never a workflow log.
    print(matches[0].strip())


def cleanup():
    for name in ("backend", "smtp"):
        pidfile = root() / (name + ".pid")
        if pidfile.exists():
            pid = int(pidfile.read_text())
            command = Path(f"/proc/{pid}/cmdline")
            if command.exists() and (str(root()).encode() in command.read_bytes() or b"smtp_sink.py" in command.read_bytes()):
                os.killpg(pid, signal.SIGTERM)
    name = os.environ.get("TASK009_CONTAINER", "")
    if re.fullmatch(r"task009-[a-f0-9]{12}", name):
        result = subprocess.run(["docker", "inspect", name], capture_output=True, text=True)
        if result.returncode == 0 and json.loads(result.stdout)[0]["Config"]["Labels"].get("task009") == name:
            run(["docker", "rm", "-f", "-v", name])


if __name__ == "__main__":
    try:
        os.umask(0o077)
        root()
        action = sys.argv[1]
        if action == "prepare": prepare()
        elif action == "smtp":
            with socket.socket() as check:
                check.bind(("127.0.0.1", 1025))
            spawn("smtp", [str(root() / "venv/bin/python"), str(Path(__file__).with_name("smtp_sink.py"))])
            wait_for(smtp_check)
        elif action == "smtp-test": smtp_test()
        elif action == "database": start_db()
        elif action == "backend": start_backend()
        elif action == "fixture": fixture()
        elif action == "calendar-fixture": calendar_fixture()
        elif action == "verification-code": verification_code()
        elif action == "resources": resources()
        elif action == "cleanup": cleanup()
        else: raise RuntimeError("Unknown CI action")
    except Exception as error:
        # Subprocess errors and SMTP diagnostics can contain credential material.
        print("TASK-009 CI step failed; sensitive diagnostics withheld", file=sys.stderr)
        sys.exit(error.exit_code if isinstance(error, CommandFailure) and 0 < error.exit_code < 256 else 1)

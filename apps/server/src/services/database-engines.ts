import { randomInt } from "node:crypto";
import type { DatabaseEngine } from "@aiodeploy/shared";

export type DatabaseCredentialSet = {
  username: string;
  password: string;
  databaseName: string | null;
  rootPassword: string | null;
};

export type PasswordChange = { kind: "exec"; cmd: string[]; env: string[] } | { kind: "recreate" };

export type ExecCommand = { cmd: string[]; env: string[] };

export type BackupDefinition = {
  extension: string;
  gzip: boolean;
  dump(version: string, credentials: DatabaseCredentialSet): ExecCommand;
  restore(version: string, credentials: DatabaseCredentialSet, file: string): RestorePlan;
};

export type RestorePlan =
  | ({ kind: "exec" } & ExecCommand)
  | { kind: "volume"; fileName: string; script: string };

export type EngineDefinition = {
  backup: BackupDefinition;
  port: number;
  dataPath: string;
  hasDatabaseName: boolean;
  needsRootPassword: boolean;
  image(version: string): string;
  containerEnv(credentials: DatabaseCredentialSet): Record<string, string>;
  command(version: string): string[] | null;
  healthcheck(version: string, credentials: DatabaseCredentialSet): string[];
  url(credentials: DatabaseCredentialSet, host: string, port: number): string;
  appEnv(credentials: DatabaseCredentialSet, host: string, port: number): Record<string, string>;
  changePassword(
    version: string,
    credentials: DatabaseCredentialSet,
    nextPassword: string,
  ): PasswordChange;
};

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function generatePassword(length = 28): string {
  let result = "";
  for (let index = 0; index < length; index++) {
    result += ALPHABET[randomInt(ALPHABET.length)];
  }
  return result;
}

export function identifierFor(name: string): string {
  return name.replace(/-/g, "_");
}

const POSTGRES_RESTORE = [
  "set -e",
  'user="$1" db="$2" tmp="$2__aio_restore"',
  'sql() { psql -q -v ON_ERROR_STOP=1 -U "$user" -d template1 "$@"; }',
  'sql -c "DROP DATABASE IF EXISTS \\"$tmp\\" WITH (FORCE)" -c "CREATE DATABASE \\"$tmp\\" OWNER \\"$user\\" TEMPLATE template0"',
  'if ! pg_restore -U "$user" -d "$tmp" --no-owner --no-privileges --exit-on-error "$3"; then',
  '  sql -c "DROP DATABASE IF EXISTS \\"$tmp\\" WITH (FORCE)" >/dev/null 2>&1 || true',
  "  exit 1",
  "fi",
  'sql -c "DROP DATABASE \\"$db\\" WITH (FORCE)" -c "ALTER DATABASE \\"$tmp\\" RENAME TO \\"$db\\""',
].join("\n");

const postgres: EngineDefinition = {
  backup: {
    extension: "dump",
    gzip: false,
    dump: (_version, c) => ({
      cmd: ["pg_dump", "-U", c.username, "-d", c.databaseName ?? c.username, "-Fc", "--no-owner"],
      env: [],
    }),
    restore: (_version, c, file) => ({
      kind: "exec",
      cmd: ["sh", "-c", POSTGRES_RESTORE, "sh", c.username, c.databaseName ?? c.username, file],
      env: [],
    }),
  },
  port: 5432,
  dataPath: "/var/lib/postgresql/data",
  hasDatabaseName: true,
  needsRootPassword: false,
  image: (version) => `postgres:${version}-alpine`,
  containerEnv: (c) => ({
    POSTGRES_USER: c.username,
    POSTGRES_PASSWORD: c.password,
    POSTGRES_DB: c.databaseName ?? c.username,
  }),
  command: () => null,
  healthcheck: (_version, c) => [
    "CMD-SHELL",
    `pg_isready -h 127.0.0.1 -U ${c.username} -d ${c.databaseName ?? c.username}`,
  ],
  url: (c, host, port) =>
    `postgresql://${c.username}:${c.password}@${host}:${port}/${c.databaseName ?? c.username}`,
  appEnv: (c, host, port) => ({
    DATABASE_URL: postgres.url(c, host, port),
    PGHOST: host,
    PGPORT: String(port),
    PGUSER: c.username,
    PGPASSWORD: c.password,
    PGDATABASE: c.databaseName ?? c.username,
  }),
  changePassword: (_version, c, next) => ({
    kind: "exec",
    cmd: [
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      c.username,
      "-d",
      c.databaseName ?? c.username,
      "-c",
      `ALTER USER "${c.username}" WITH PASSWORD '${next}'`,
    ],
    env: [],
  }),
};

const isMariaDb = (version: string) => version.startsWith("mariadb");

const mysql: EngineDefinition = {
  backup: {
    extension: "sql.gz",
    gzip: true,
    dump: (version, c) => ({
      cmd: [
        isMariaDb(version) ? "mariadb-dump" : "mysqldump",
        "-uroot",
        "--single-transaction",
        "--routines",
        "--triggers",
        "--events",
        "--no-tablespaces",
        c.databaseName ?? c.username,
      ],
      env: [`MYSQL_PWD=${c.rootPassword ?? ""}`],
    }),
    restore: (version, c, file) => {
      const client = isMariaDb(version) ? "mariadb" : "mysql";
      return {
        kind: "exec",
        cmd: [
          "sh",
          "-c",
          `${client} -uroot -e "DROP DATABASE IF EXISTS \\\`$0\\\`; CREATE DATABASE \\\`$0\\\`" && ${client} -uroot "$0" < "$1"`,
          c.databaseName ?? c.username,
          file,
        ],
        env: [`MYSQL_PWD=${c.rootPassword ?? ""}`],
      };
    },
  },
  port: 3306,
  dataPath: "/var/lib/mysql",
  hasDatabaseName: true,
  needsRootPassword: true,
  image: (version) =>
    isMariaDb(version) ? `mariadb:${version.split("-")[1]}` : `mysql:${version}`,
  containerEnv: (c) => ({
    MYSQL_ROOT_PASSWORD: c.rootPassword ?? "",
    MYSQL_DATABASE: c.databaseName ?? c.username,
    MYSQL_USER: c.username,
    MYSQL_PASSWORD: c.password,
  }),
  command: () => null,
  healthcheck: (version) =>
    isMariaDb(version)
      ? ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      : ["CMD-SHELL", 'mysqladmin ping -h 127.0.0.1 -uroot -p"$MYSQL_ROOT_PASSWORD" --silent'],
  url: (c, host, port) =>
    `mysql://${c.username}:${c.password}@${host}:${port}/${c.databaseName ?? c.username}`,
  appEnv: (c, host, port) => ({
    DATABASE_URL: mysql.url(c, host, port),
    MYSQL_HOST: host,
    MYSQL_PORT: String(port),
    MYSQL_USER: c.username,
    MYSQL_PASSWORD: c.password,
    MYSQL_DATABASE: c.databaseName ?? c.username,
  }),
  changePassword: (version, c, next) => ({
    kind: "exec",
    cmd: [
      isMariaDb(version) ? "mariadb" : "mysql",
      "-uroot",
      "-e",
      `ALTER USER '${c.username}'@'%' IDENTIFIED BY '${next}'; FLUSH PRIVILEGES;`,
    ],
    env: [`MYSQL_PWD=${c.rootPassword ?? ""}`],
  }),
};

const isValkey = (version: string) => version.startsWith("valkey");

const redisCli = (version: string) => (isValkey(version) ? "valkey-cli" : "redis-cli");

const redis: EngineDefinition = {
  backup: {
    extension: "rdb",
    gzip: false,
    dump: (version, c) => ({
      cmd: [
        "sh",
        "-c",
        `${redisCli(version)} -a "$AIO_PASSWORD" --no-auth-warning --rdb /tmp/aio-backup.rdb >&2 && cat /tmp/aio-backup.rdb; code=$?; rm -f /tmp/aio-backup.rdb; exit $code`,
      ],
      env: [`AIO_PASSWORD=${c.password}`],
    }),
    restore: () => ({
      kind: "volume",
      fileName: "aio-restore.rdb",
      script: [
        "rm -rf /data/appendonlydir /data/dump.rdb",
        "mkdir /data/appendonlydir",
        "mv /data/aio-restore.rdb /data/appendonlydir/appendonly.aof.1.base.rdb",
        "printf 'file appendonly.aof.1.base.rdb seq 1 type b\\n' > /data/appendonlydir/appendonly.aof.manifest",
        'chown -R "$(stat -c %u:%g /data)" /data/appendonlydir',
      ].join(" && "),
    }),
  },
  port: 6379,
  dataPath: "/data",
  hasDatabaseName: false,
  needsRootPassword: false,
  image: (version) =>
    isValkey(version) ? `valkey/valkey:${version.split("-")[1]}-alpine` : `redis:${version}-alpine`,
  containerEnv: (c) => ({ REDIS_PASSWORD: c.password }),
  command: (version) => [
    "sh",
    "-c",
    `exec ${isValkey(version) ? "valkey-server" : "redis-server"} --requirepass "$REDIS_PASSWORD" --appendonly yes`,
  ],
  healthcheck: (version) => [
    "CMD-SHELL",
    `${redisCli(version)} --no-auth-warning -a "$REDIS_PASSWORD" ping | grep -q PONG`,
  ],
  url: (c, host, port) => `redis://default:${c.password}@${host}:${port}`,
  appEnv: (c, host, port) => ({
    REDIS_URL: redis.url(c, host, port),
    REDIS_HOST: host,
    REDIS_PORT: String(port),
    REDIS_PASSWORD: c.password,
  }),
  changePassword: () => ({ kind: "recreate" }),
};

const mongoAuth = (c: DatabaseCredentialSet) => [
  "-u",
  c.username,
  "-p",
  c.password,
  "--authenticationDatabase",
  "admin",
];

const MONGO_AUTH = '-u "$AIO_USER" -p "$AIO_PASSWORD" --authenticationDatabase admin';

const MONGO_RESTORE = [
  `mongosh --quiet ${MONGO_AUTH} --eval 'db.getSiblingDB(process.env.AIO_DB).dropDatabase()' >/dev/null`,
  `mongorestore --archive="$0" --gzip --drop ${MONGO_AUTH} --nsInclude="$AIO_DB.*"`,
].join(" && ");

const mongodb: EngineDefinition = {
  backup: {
    extension: "archive.gz",
    gzip: false,
    dump: (_version, c) => ({
      cmd: [
        "mongodump",
        "--archive",
        "--gzip",
        ...mongoAuth(c),
        "--db",
        c.databaseName ?? c.username,
      ],
      env: [],
    }),
    restore: (_version, c, file) => ({
      kind: "exec",
      cmd: ["sh", "-c", MONGO_RESTORE, file],
      env: [
        `AIO_USER=${c.username}`,
        `AIO_PASSWORD=${c.password}`,
        `AIO_DB=${c.databaseName ?? c.username}`,
      ],
    }),
  },
  port: 27017,
  dataPath: "/data/db",
  hasDatabaseName: true,
  needsRootPassword: false,
  image: (version) => `mongo:${version}`,
  containerEnv: (c) => ({
    MONGO_INITDB_ROOT_USERNAME: c.username,
    MONGO_INITDB_ROOT_PASSWORD: c.password,
    MONGO_INITDB_DATABASE: c.databaseName ?? c.username,
  }),
  command: () => null,
  healthcheck: () => ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"],
  url: (c, host, port) =>
    `mongodb://${c.username}:${c.password}@${host}:${port}/${c.databaseName ?? c.username}?authSource=admin`,
  appEnv: (c, host, port) => ({
    MONGODB_URI: mongodb.url(c, host, port),
    MONGO_URL: mongodb.url(c, host, port),
  }),
  changePassword: (_version, c, next) => ({
    kind: "exec",
    cmd: [
      "mongosh",
      "--quiet",
      "-u",
      c.username,
      "-p",
      c.password,
      "--authenticationDatabase",
      "admin",
      "--eval",
      `db.getSiblingDB('admin').changeUserPassword('${c.username}', '${next}')`,
    ],
    env: [],
  }),
};

export const ENGINES: Record<DatabaseEngine, EngineDefinition> = {
  postgres,
  mysql,
  redis,
  mongodb,
};

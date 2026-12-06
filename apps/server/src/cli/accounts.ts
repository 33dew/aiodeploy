import { randomBytes } from "node:crypto";
import { hostnameSchema, passwordSchema, usernameSchema } from "@aiodeploy/shared";
import { eq } from "drizzle-orm";
import { hashPassword } from "../auth/password.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { sessions, users } from "../db/schema.ts";
import { recordAudit } from "../lib/audit.ts";
import { hasUsers } from "../routes/setup.ts";
import { createDomainProbe } from "../services/domain-checks.ts";
import { createAddressResolver } from "../services/network.ts";
import { getPanelDomain, setPanelDomain } from "../services/panel.ts";
import { cliConfig, fileEnv, withDatabase } from "./context.ts";
import { updateEnvFile } from "./env-file.ts";
import { ask, askHidden } from "./prompt.ts";
import { capture, color, ENV_FILE, SERVICE, serviceState } from "./system.ts";

async function readNewPassword(): Promise<string> {
  for (;;) {
    const password = await askHidden("Password (at least 10 characters)");
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      console.log(color.yellow(parsed.error.issues[0]?.message ?? "Invalid password"));
      continue;
    }
    if ((await askHidden("Repeat password")) !== password) {
      console.log(color.yellow("Passwords do not match, try again."));
      continue;
    }
    return password;
  }
}

async function readUsername(initial: string | undefined): Promise<string> {
  let candidate = initial;
  for (;;) {
    const parsed = usernameSchema.safeParse(candidate ?? (await ask("Admin username", "admin")));
    if (parsed.success) {
      return parsed.data;
    }
    console.log(color.yellow(parsed.error.issues[0]?.message ?? "Invalid username"));
    candidate = undefined;
  }
}

async function primaryAddress(config: Config): Promise<string | null> {
  const addresses = await createAddressResolver(config.publicIps)();
  return addresses.ipv4[0] ?? addresses.ipv6[0] ?? null;
}

async function reportDns(config: Config, hostname: string): Promise<void> {
  const addresses = await createAddressResolver(config.publicIps)();
  const result = await createDomainProbe().dns(hostname, addresses);
  const target = addresses.ipv4[0] ?? addresses.ipv6[0] ?? "this server";
  if (result.status === "ok") {
    console.log(color.green(`✓ ${hostname} points to this server`));
    return;
  }
  const found =
    result.addresses.length > 0
      ? `resolves to ${result.addresses.join(", ")}`
      : "has no A/AAAA record yet";
  console.log(color.yellow(`! ${hostname} ${found}.`));
  console.log(
    `  Add an A record for ${hostname} pointing to ${target}. HTTPS starts working once DNS is updated.`,
  );
}

async function restartIfRunning(): Promise<void> {
  if ((await serviceState(SERVICE)) === "active") {
    await capture("systemctl", ["restart", SERVICE]);
    console.log(color.dim("Panel restarted."));
  }
}

async function applyPanelDomain(
  config: Config,
  db: Db,
  hostname: string | null,
  email: string | undefined,
): Promise<string> {
  setPanelDomain(db, hostname);
  const address = await primaryAddress(config);
  const url = hostname
    ? `https://${hostname}`
    : address
      ? `http://${address.includes(":") ? `[${address}]` : address}`
      : null;
  updateEnvFile(ENV_FILE, {
    AIO_PUBLIC_URL: url,
    ...(email !== undefined ? { AIO_ACME_EMAIL: email || null } : {}),
  });
  return url ?? "http://<server-ip>";
}

export async function setupCommand(flags: {
  domain?: string;
  email?: string;
  username?: string;
  yes?: boolean;
  skipOwner?: boolean;
}): Promise<void> {
  const config = cliConfig();
  const url = await withDatabase(config, async ({ db }) => {
    if (hasUsers(db)) {
      console.log(color.dim("Owner account already exists (use aio reset-password to change it)."));
    } else if (flags.skipOwner) {
      console.log(color.dim("Skipping the owner account; create it in the browser."));
    } else {
      console.log(color.bold("Create the owner account"));
      const username = await readUsername(flags.username);
      const password = await readNewPassword();
      const user = db
        .insert(users)
        .values({ username, passwordHash: await hashPassword(password), role: "owner" })
        .returning()
        .get();
      recordAudit(db, { userId: user.id, action: "setup.completed", meta: { via: "cli" } });
      console.log(color.green(`✓ Owner ${username} created`));
    }

    console.log("");
    console.log(color.bold("Panel address"));
    const current = getPanelDomain(db);
    let hostname: string | null = null;
    for (;;) {
      const answer =
        flags.domain ??
        (flags.yes
          ? (current ?? "")
          : await ask(
              "Panel domain, e.g. panel.example.com (leave empty to use the server IP)",
              current ?? undefined,
            ));
      if (!answer) {
        break;
      }
      const parsed = hostnameSchema.safeParse(answer);
      if (parsed.success) {
        hostname = parsed.data;
        break;
      }
      console.log(color.yellow(parsed.error.issues[0]?.message ?? "Invalid domain"));
      if (flags.domain || flags.yes) {
        throw new Error("Invalid panel domain");
      }
    }

    let email: string | undefined;
    if (hostname) {
      await reportDns(config, hostname);
      email =
        flags.email ??
        (flags.yes
          ? (fileEnv().AIO_ACME_EMAIL ?? "")
          : await ask(
              "Email for Let’s Encrypt expiry notices (optional)",
              fileEnv().AIO_ACME_EMAIL,
            ));
    }
    return applyPanelDomain(config, db, hostname, email);
  });

  await restartIfRunning();
  console.log("");
  console.log(`Panel: ${color.bold(url)}`);
  if (url.startsWith("http://")) {
    console.log(
      color.yellow(
        "No domain yet, so the panel runs over plain HTTP. Add one later with: aio domain panel.example.com",
      ),
    );
  }
}

export async function domainCommand(
  value: string | undefined,
  flags: { remove?: boolean; email?: string },
): Promise<void> {
  const config = cliConfig();
  if (!value && !flags.remove) {
    const current = withDatabase(config, ({ db }) => getPanelDomain(db));
    console.log(current ? `Panel domain: ${current}` : "No panel domain set.");
    return;
  }
  let hostname: string | null = null;
  if (value) {
    const parsed = hostnameSchema.safeParse(value);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Invalid domain");
    }
    hostname = parsed.data;
    await reportDns(config, hostname);
  }
  const url = await withDatabase(config, ({ db }) =>
    applyPanelDomain(config, db, hostname, flags.email),
  );
  await restartIfRunning();
  console.log(`Panel: ${color.bold(url)}`);
}

export async function resetPasswordCommand(
  username: string | undefined,
  flags: { generate?: boolean },
): Promise<void> {
  if (!username) {
    throw new Error("Usage: aio reset-password <username> [--generate]");
  }
  const config = cliConfig();
  await withDatabase(config, async ({ db }) => {
    const user = db.select().from(users).where(eq(users.username, username.toLowerCase())).get();
    if (!user) {
      const names = db
        .select({ username: users.username })
        .from(users)
        .all()
        .map((row) => row.username);
      throw new Error(`No user named ${username}. Users: ${names.join(", ") || "none"}`);
    }
    const password = flags.generate
      ? randomBytes(15).toString("base64url")
      : await readNewPassword();
    db.update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, user.id))
      .run();
    db.delete(sessions).where(eq(sessions.userId, user.id)).run();
    recordAudit(db, { userId: user.id, action: "auth.password_reset", meta: { via: "cli" } });
    console.log(color.green(`✓ Password for ${user.username} changed, all sessions signed out.`));
    if (flags.generate) {
      console.log(`New password: ${color.bold(password)}`);
    }
  });
}

export async function resetTwoFactorCommand(username: string | undefined): Promise<void> {
  if (!username) {
    throw new Error("Usage: aio reset-2fa <username>");
  }
  const config = cliConfig();
  await withDatabase(config, async ({ db }) => {
    const user = db.select().from(users).where(eq(users.username, username.toLowerCase())).get();
    if (!user) {
      throw new Error(`No user named ${username}.`);
    }
    if (user.totpEnabledAt === null) {
      console.log(`${user.username} does not use two-factor authentication.`);
      return;
    }
    db.update(users)
      .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] })
      .where(eq(users.id, user.id))
      .run();
    db.delete(sessions).where(eq(sessions.userId, user.id)).run();
    recordAudit(db, { userId: user.id, action: "auth.2fa_disabled", meta: { via: "cli" } });
    console.log(
      color.green(
        `✓ Two-factor authentication turned off for ${user.username}, all sessions signed out.`,
      ),
    );
  });
}

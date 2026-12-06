import { parseArgs } from "node:util";
import { VERSION } from "../version.ts";
import {
  domainCommand,
  resetPasswordCommand,
  resetTwoFactorCommand,
  setupCommand,
} from "./accounts.ts";
import { backupCommand, logsCommand, statusCommand } from "./maintenance.ts";
import { closePrompts } from "./prompt.ts";
import { uninstallCommand, updateCommand } from "./release.ts";
import { color } from "./system.ts";

const HELP = `aio — manage the aiodeploy panel

Usage: aio <command> [options]

Commands:
  status                         Panel, proxy and Docker status
  logs [-n 200] [--no-follow]    Panel logs (--caddy for the proxy)
  setup [--domain d] [--email e] Create the owner account and set the panel address
  domain [host] [--remove]       Show, set or remove the panel domain
  reset-password <user>          Set a new password (--generate for a random one)
  reset-2fa <user>               Turn off two-factor authentication for a locked-out user
  backup [--apps] [-o dir]       Back up the database, secret key and config
  update [--check] [--version v] Update to the latest release
  uninstall [--purge]            Remove aiodeploy (--purge also removes apps and data)
  version                        Print the installed version
`;

const OPTIONS = {
  help: { type: "boolean", short: "h" },
  yes: { type: "boolean", short: "y" },
  domain: { type: "string" },
  email: { type: "string" },
  username: { type: "string" },
  "no-owner": { type: "boolean" },
  remove: { type: "boolean" },
  generate: { type: "boolean" },
  lines: { type: "string", short: "n" },
  "no-follow": { type: "boolean" },
  caddy: { type: "boolean" },
  apps: { type: "boolean" },
  output: { type: "string", short: "o" },
  check: { type: "boolean" },
  version: { type: "string" },
  force: { type: "boolean" },
  purge: { type: "boolean" },
} as const;

async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
  });
  const [command, ...rest] = positionals;

  if (values.help || !command || command === "help") {
    console.log(HELP);
    return;
  }

  switch (command) {
    case "version":
      console.log(VERSION);
      return;
    case "status":
      return statusCommand();
    case "logs":
      return logsCommand({
        lines: values.lines,
        follow: !values["no-follow"],
        caddy: values.caddy,
      });
    case "setup":
      return setupCommand({
        domain: values.domain,
        email: values.email,
        username: values.username,
        yes: values.yes,
        skipOwner: values["no-owner"],
      });
    case "domain":
      return domainCommand(rest[0], { remove: values.remove, email: values.email });
    case "reset-password":
      return resetPasswordCommand(rest[0], { generate: values.generate });
    case "reset-2fa":
      return resetTwoFactorCommand(rest[0]);
    case "backup":
      return backupCommand({ output: values.output, apps: values.apps });
    case "update":
      return updateCommand({ version: values.version, check: values.check, force: values.force });
    case "uninstall":
      return uninstallCommand({ purge: values.purge, yes: values.yes });
    default:
      throw new Error(`Unknown command "${command}". Run aio help.`);
  }
}

main(process.argv.slice(2))
  .catch((error: unknown) => {
    console.error(color.red(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  })
  .finally(closePrompts);

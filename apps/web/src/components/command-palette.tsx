import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Box, LogOut, type LucideIcon, Monitor, Moon, Plus, Search, Sun } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { sourceLabel } from "@/lib/apps";
import { appsQuery } from "@/lib/queries";
import { setThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { isManagerRole, useCurrentUser } from "./current-user";
import { accountItem, navItemsFor } from "./nav-items";

type Command = {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  keywords?: string;
  run: () => void;
};

export function CommandPalette({
  onClose,
  onLogout,
}: {
  onClose: () => void;
  onLogout: () => void;
}) {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const apps = useQuery(appsQuery);
  const appList = apps.data?.apps;
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const commands = useMemo<Command[]>(
    () => [
      ...[...navItemsFor(user.role), accountItem].map((item) => ({
        id: `go:${item.to}`,
        label: `Go to ${item.label}`,
        group: "Page",
        icon: item.icon,
        run: () => void navigate({ to: item.to }),
      })),
      ...(isManagerRole(user.role)
        ? [
            {
              id: "app:new",
              label: "Deploy a new app",
              group: "Apps",
              icon: Plus,
              keywords: "create new app docker bot",
              run: () => void navigate({ to: "/apps/new" }),
            },
          ]
        : []),
      ...(appList ?? []).map((app) => ({
        id: `app:${app.id}`,
        label: `Open ${app.name}`,
        group: "Apps",
        icon: Box,
        keywords: sourceLabel(app.source),
        run: () => void navigate({ to: "/apps/$appId", params: { appId: app.id } }),
      })),
      {
        id: "theme:dark",
        label: "Switch to dark theme",
        group: "Theme",
        icon: Moon,
        keywords: "appearance",
        run: () => setThemePreference("dark"),
      },
      {
        id: "theme:light",
        label: "Switch to light theme",
        group: "Theme",
        icon: Sun,
        keywords: "appearance",
        run: () => setThemePreference("light"),
      },
      {
        id: "theme:system",
        label: "Use system theme",
        group: "Theme",
        icon: Monitor,
        keywords: "appearance auto",
        run: () => setThemePreference("system"),
      },
      {
        id: "logout",
        label: "Sign out",
        group: "Account",
        icon: LogOut,
        keywords: "log out logout",
        run: onLogout,
      },
    ],
    [navigate, onLogout, appList, user.role],
  );

  const results = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((command) => {
      const haystack = `${command.label} ${command.group} ${command.keywords ?? ""}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [commands, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function execute(command: Command | undefined) {
    if (!command) {
      return;
    }
    onClose();
    command.run();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIndex((value) => Math.min(value + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setIndex((value) => Math.max(value - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      execute(results[index]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  const active = results[index];

  return (
    <div className="overlay">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close command palette"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div className="modal relative" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="flex items-center gap-2.5 border-b px-3.5 py-3">
          <Search size={16} strokeWidth={1.7} className="faint" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Type a command or page…"
            className="flex-1 bg-transparent text-tx outline-none placeholder:text-tx3 focus-visible:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={active ? `${listId}-${active.id}` : undefined}
          />
          <span className="kbd">esc</span>
        </div>
        <div
          id={listId}
          role="listbox"
          className="flex max-h-[50vh] flex-col overflow-y-auto p-1.5"
        >
          {results.length === 0 ? (
            <div className="faint px-2.5 py-6 text-center">No matching commands</div>
          ) : (
            results.map((command, position) => (
              <div
                key={command.id}
                id={`${listId}-${command.id}`}
                role="option"
                tabIndex={-1}
                aria-selected={position === index}
                onMouseMove={() => setIndex(position)}
                onClick={() => execute(command)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    execute(command);
                  }
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 py-2",
                  position === index && "bg-acbg",
                )}
              >
                <command.icon
                  size={14}
                  strokeWidth={1.7}
                  className={position === index ? "text-ac2" : "faint"}
                  aria-hidden="true"
                />
                <span className="flex-1">{command.label}</span>
                {position === index ? (
                  <span className="kbd">↵</span>
                ) : (
                  <span className="faint" style={{ fontSize: 12 }}>
                    {command.group}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

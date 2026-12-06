import {
  APP_PERMISSIONS,
  type AppPermission,
  type AppPermissions,
  type InviteResponse,
  type InviteRole,
  type PendingInvite,
  type PublicUser,
  type UserListItem,
  type UserPermissionsResponse,
  type UsersResponse,
} from "@aiodeploy/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Link2, ShieldOff, Trash2, UserPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dialog } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/form-errors";
import { avatarColor, formatRelative, initials } from "@/lib/format";
import { appsQuery } from "@/lib/queries";
import { useCopy } from "@/lib/use-copy";

const usersQuery = queryOptions({
  queryKey: ["users"],
  queryFn: () => api<UsersResponse>("/users"),
  refetchInterval: 30_000,
});

function permissionsQuery(userId: string) {
  return queryOptions({
    queryKey: ["users", userId, "permissions"],
    queryFn: () => api<UserPermissionsResponse>(`/users/${userId}/permissions`),
  });
}

const PERMISSION_LABELS: Record<AppPermission, string> = {
  view: "View",
  console: "Console",
  files: "Files",
  deploy: "Deploy",
  settings: "Settings",
};

const ROLE_LABELS = { owner: "Owner", admin: "Admin", member: "Member" } as const;

const LIFETIMES = [
  { hours: 48, label: "48 hours" },
  { hours: 168, label: "7 days" },
  { hours: 1, label: "1 hour" },
];

function inviteUrl(token: string): string {
  return `${window.location.origin}/invite/${token}`;
}

function expiresIn(timestamp: number): string {
  const hours = Math.round((timestamp - Date.now()) / 3_600_000);
  if (hours < 1) {
    return "expires within an hour";
  }
  return hours < 48 ? `expires in ${hours} h` : `expires in ${Math.round(hours / 24)} days`;
}

function canManage(actor: PublicUser, target: UserListItem): boolean {
  if (target.current || target.role === "owner") {
    return false;
  }
  return target.role !== "admin" || actor.role === "owner";
}

export function UsersPage({ user }: { user: PublicUser }) {
  const query = useQuery(usersQuery);
  const [inviting, setInviting] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const data = query.data;
  const members = data?.users.filter((item) => item.role === "member") ?? [];
  const selectedMember = members.find((item) => item.id === selected) ?? members[0] ?? null;

  return (
    <>
      <PageHeader
        title="Users"
        subtitle={
          data ? (
            <span>
              {data.users.length} {data.users.length === 1 ? "member" : "members"}
              {data.invites.length > 0
                ? ` · ${data.invites.length} pending ${data.invites.length === 1 ? "invite" : "invites"}`
                : ""}
            </span>
          ) : null
        }
        actions={
          <Button variant="pri" onClick={() => setInviting(true)}>
            <UserPlus strokeWidth={1.7} />
            Invite user
          </Button>
        }
      />
      {query.isError ? (
        <Callout tone="err">{errorMessage(query.error) ?? "Could not load users."}</Callout>
      ) : null}
      <section className="card scroll-x">
        <table className="tbl" style={{ minWidth: 720 }}>
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Two-factor</th>
              <th>Last sign-in</th>
              <th>Apps</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data === undefined ? (
              <tr>
                <td colSpan={6}>
                  <span className="skel block" style={{ height: 16 }} />
                </td>
              </tr>
            ) : (
              <>
                {data.users.map((item) => (
                  <UserRow
                    key={item.id}
                    actor={user}
                    user={item}
                    selected={selectedMember?.id === item.id}
                    onSelect={() => setSelected(item.id)}
                  />
                ))}
                {data.invites.map((invite) => (
                  <InviteRow key={invite.id} actor={user} invite={invite} />
                ))}
              </>
            )}
          </tbody>
        </table>
      </section>
      {selectedMember ? (
        <PermissionsCard key={selectedMember.id} member={selectedMember} others={members} />
      ) : data ? (
        <section className="card card-b muted">
          Owners and admins can do everything. Invite someone as a member to pick which apps and
          actions they get.
        </section>
      ) : null}
      {inviting ? <InviteDialog actor={user} onClose={() => setInviting(false)} /> : null}
    </>
  );
}

function UserRow({
  actor,
  user,
  selected,
  onSelect,
}: {
  actor: PublicUser;
  user: UserListItem;
  selected: boolean;
  onSelect: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState<"remove" | "reset-2fa" | null>(null);
  const manageable = canManage(actor, user);

  const changeRole = useMutation({
    mutationFn: (role: InviteRole) => api(`/users/${user.id}`, { method: "PATCH", body: { role } }),
    onSuccess: (_result, role) => {
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.show({
        tone: "ok",
        title: `${user.username} is now ${ROLE_LABELS[role].toLowerCase()}`,
      });
    },
    onError: (error) =>
      toast.show({
        tone: "err",
        title: "Could not change the role",
        description: errorMessage(error),
      }),
  });

  const action = useMutation({
    mutationFn: (kind: "remove" | "reset-2fa") =>
      kind === "remove"
        ? api<void>(`/users/${user.id}`, { method: "DELETE" })
        : api<void>(`/users/${user.id}/reset-2fa`, { method: "POST" }),
    onSuccess: (_result, kind) => {
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      setConfirm(null);
      toast.show({
        tone: "ok",
        title:
          kind === "remove"
            ? `${user.username} removed`
            : `Two-factor authentication reset for ${user.username}`,
      });
    },
  });

  return (
    <tr aria-selected={user.role === "member" ? selected : undefined}>
      <td>
        <span className="flex items-center gap-2.5">
          <span className="avatar" style={{ background: avatarColor(user.username) }}>
            {initials(user.username)}
          </span>
          <span className="mono">
            {user.username}
            {user.current ? <span className="faint"> (you)</span> : null}
          </span>
        </span>
      </td>
      <td>
        {manageable ? (
          <select
            className="input"
            style={{ width: "auto", height: 30, fontSize: 12.5 }}
            aria-label={`Role for ${user.username}`}
            value={user.role}
            disabled={changeRole.isPending}
            onChange={(event) => changeRole.mutate(event.target.value as InviteRole)}
          >
            <option value="admin" disabled={actor.role !== "owner"}>
              Admin
            </option>
            <option value="member">Member</option>
          </select>
        ) : (
          <Badge tone={user.role === "owner" ? "ac" : "info"} indicator="none">
            {ROLE_LABELS[user.role]}
          </Badge>
        )}
      </td>
      <td>
        {user.twoFactorEnabled ? (
          <span className="flex items-center gap-1.5" style={{ color: "var(--ok)" }}>
            <Check size={14} strokeWidth={2} aria-hidden="true" />
            Enabled
          </span>
        ) : (
          <span className="faint">Not set up</span>
        )}
      </td>
      <td className="muted">{user.lastLoginAt ? formatRelative(user.lastLoginAt) : "never"}</td>
      <td className="muted">
        {user.apps === "all" ? (
          "All"
        ) : (
          <button type="button" className="link-button" onClick={onSelect}>
            {user.apps.granted} of {user.apps.total}
          </button>
        )}
      </td>
      <td>
        {manageable ? (
          <span className="flex justify-end gap-1">
            {user.twoFactorEnabled ? (
              <Button
                size="sm"
                variant="ghost"
                icon
                aria-label={`Reset two-factor authentication for ${user.username}`}
                title="Reset 2FA"
                onClick={() => setConfirm("reset-2fa")}
              >
                <ShieldOff strokeWidth={1.7} />
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              icon
              aria-label={`Remove ${user.username}`}
              title="Remove"
              onClick={() => setConfirm("remove")}
            >
              <Trash2 strokeWidth={1.7} />
            </Button>
          </span>
        ) : null}
        {confirm ? (
          <Dialog
            title={
              confirm === "remove"
                ? `Remove ${user.username}?`
                : `Reset two-factor authentication for ${user.username}?`
            }
            description={
              confirm === "remove"
                ? "They are signed out and can no longer use this panel. Their apps keep running."
                : "Use this when they lost their phone. They can sign in with only their password and set it up again."
            }
            submitLabel={confirm === "remove" ? "Remove user" : "Reset 2FA"}
            danger={confirm === "remove"}
            busy={action.isPending}
            error={errorMessage(action.error)}
            onSubmit={() => action.mutate(confirm)}
            onClose={() => setConfirm(null)}
          />
        ) : null}
      </td>
    </tr>
  );
}

function InviteRow({ actor, invite }: { actor: PublicUser; invite: PendingInvite }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const copy = useCopy();
  const revoke = useMutation({
    mutationFn: () => api<void>(`/users/invites/${invite.id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.show({ tone: "ok", title: "Invite revoked" });
    },
    onError: (error) =>
      toast.show({ tone: "err", title: "Could not revoke", description: errorMessage(error) }),
  });

  return (
    <tr>
      <td>
        <span className="flex items-center gap-2.5">
          <span className="avatar" style={{ background: "var(--s3)" }}>
            ?
          </span>
          <span className="flex flex-col gap-px">
            <span className="muted">Invite link · {ROLE_LABELS[invite.role]}</span>
            <span className="faint" style={{ fontSize: 12 }}>
              {invite.createdBy ? `Created by ${invite.createdBy} · ` : ""}
              {expiresIn(invite.expiresAt)} · single use
            </span>
          </span>
        </span>
      </td>
      <td>
        <Badge tone="dep" indicator="none">
          Pending
        </Badge>
      </td>
      <td className="faint">—</td>
      <td className="faint">—</td>
      <td className="muted">
        {invite.role === "admin"
          ? "All"
          : `${invite.appCount} ${invite.appCount === 1 ? "app" : "apps"}`}
      </td>
      <td>
        <span className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void copy(inviteUrl(invite.token), "Invite link copied")}
          >
            <Copy strokeWidth={1.7} />
            Copy link
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={revoke.isPending || (invite.role === "admin" && actor.role !== "owner")}
            onClick={() => revoke.mutate()}
          >
            Revoke
          </Button>
        </span>
      </td>
    </tr>
  );
}

function toggle(list: AppPermission[], permission: AppPermission, on: boolean): AppPermission[] {
  if (permission === "view") {
    return on ? ["view"] : [];
  }
  const next = new Set(list);
  if (on) {
    next.add(permission);
    next.add("view");
  } else {
    next.delete(permission);
  }
  return APP_PERMISSIONS.filter((item) => next.has(item));
}

function PermissionsCard({ member, others }: { member: UserListItem; others: UserListItem[] }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useQuery(permissionsQuery(member.id));
  const [draft, setDraft] = useState<AppPermissions | null>(null);
  const [copyFrom, setCopyFrom] = useState("");

  const saved = query.data
    ? Object.fromEntries(query.data.apps.map((app) => [app.id, app.permissions]))
    : null;

  useEffect(() => {
    if (!copyFrom) {
      return;
    }
    let cancelled = false;
    void queryClient.fetchQuery(permissionsQuery(copyFrom)).then((result) => {
      if (!cancelled) {
        setDraft(Object.fromEntries(result.apps.map((app) => [app.id, app.permissions])));
        setCopyFrom("");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [copyFrom, queryClient]);

  const save = useMutation({
    mutationFn: (permissions: AppPermissions) =>
      api<void>(`/users/${member.id}/permissions`, { method: "PUT", body: { permissions } }),
    onSuccess: () => {
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.show({ tone: "ok", title: `Permissions for ${member.username} saved` });
    },
    onError: (error) =>
      toast.show({ tone: "err", title: "Could not save", description: errorMessage(error) }),
  });

  const current = draft ?? saved ?? {};
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const copyCandidates = others.filter((other) => other.id !== member.id);

  return (
    <section className="card">
      <div className="card-h flex-wrap gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="h2">
            Permissions · <span className="mono">{member.username}</span>
          </h2>
          <span className="faint" style={{ fontSize: 12.5 }}>
            Members only see apps you tick. Owners and admins have full access.
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {copyCandidates.length > 0 ? (
            <select
              className="input"
              style={{ width: "auto", height: 30, fontSize: 12.5 }}
              aria-label="Copy permissions from"
              value={copyFrom}
              onChange={(event) => setCopyFrom(event.target.value)}
            >
              <option value="">Copy from…</option>
              {copyCandidates.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.username}
                </option>
              ))}
            </select>
          ) : null}
          {dirty ? (
            <Button size="sm" onClick={() => setDraft(null)}>
              Discard
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="pri"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate(current)}
          >
            Save
          </Button>
        </div>
      </div>
      {query.isError ? (
        <div className="card-b">
          <Callout tone="err">{errorMessage(query.error) ?? "Could not load permissions."}</Callout>
        </div>
      ) : query.data === undefined ? (
        <div className="card-b">
          <span className="skel block" style={{ height: 16 }} />
        </div>
      ) : query.data.apps.length === 0 ? (
        <div className="card-b faint">There are no apps yet.</div>
      ) : (
        <div className="scroll-x">
          <table className="tbl perm" style={{ minWidth: 560 }}>
            <thead>
              <tr>
                <th>App</th>
                {APP_PERMISSIONS.map((permission) => (
                  <th key={permission}>{PERMISSION_LABELS[permission]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {query.data.apps.map((app) => {
                const granted = current[app.id] ?? [];
                return (
                  <tr key={app.id}>
                    <td>
                      <span className="mono">{app.name}</span>
                    </td>
                    {APP_PERMISSIONS.map((permission) => (
                      <td key={permission}>
                        <input
                          type="checkbox"
                          aria-label={`${PERMISSION_LABELS[permission]} ${app.name}`}
                          checked={granted.includes(permission)}
                          onChange={(event) =>
                            setDraft({
                              ...current,
                              [app.id]: toggle(granted, permission, event.target.checked),
                            })
                          }
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="faint border-t px-4 py-2.5" style={{ fontSize: 12 }}>
        Each permission includes View. Console lets them send stdin commands; Settings includes
        environment variables, source and domains.
      </div>
    </section>
  );
}

function InviteDialog({ actor, onClose }: { actor: PublicUser; onClose: () => void }) {
  const queryClient = useQueryClient();
  const copy = useCopy();
  const apps = useQuery(appsQuery);
  const [role, setRole] = useState<InviteRole>("member");
  const [hours, setHours] = useState(48);
  const [appIds, setAppIds] = useState<string[]>([]);

  const create = useMutation({
    mutationFn: () =>
      api<InviteResponse>("/users/invites", {
        method: "POST",
        body: {
          role,
          expiresInHours: hours,
          permissions: Object.fromEntries(appIds.map((id) => [id, ["view"]])),
        },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["users"] }),
  });

  const created = create.data?.invite;

  return (
    <div className="overlay">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        className="modal relative flex max-w-[480px] flex-col"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          }
        }}
      >
        <div className="card-h">
          <h2 id="invite-title" className="h2">
            Invite someone
          </h2>
          <Button size="sm" variant="ghost" icon aria-label="Close" onClick={onClose}>
            <X strokeWidth={1.7} />
          </Button>
        </div>
        <div className="card-b flex flex-col gap-4">
          {created ? (
            <div className="field">
              <span className="flabel">One-time invite link</span>
              <div className="copy mono" style={{ fontSize: 12 }}>
                <span className="v">{inviteUrl(created.token)}</span>
                <Button
                  size="sm"
                  variant="pri"
                  onClick={() => void copy(inviteUrl(created.token), "Invite link copied")}
                >
                  <Copy strokeWidth={1.7} />
                  Copy
                </Button>
              </div>
              <span className="hint flex items-center gap-1.5">
                <Link2 size={13} strokeWidth={1.7} aria-hidden="true" />
                Link created. It works once; they pick a username and password.
              </span>
            </div>
          ) : (
            <>
              <div className="field">
                <span className="flabel">Role</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="rolepick"
                    aria-pressed={role === "admin"}
                    disabled={actor.role !== "owner"}
                    onClick={() => setRole("admin")}
                  >
                    <span style={{ fontWeight: 600 }}>Admin</span>
                    <span className="faint" style={{ fontSize: 12 }}>
                      {actor.role === "owner"
                        ? "Everything except managing the owner"
                        : "Only the owner can invite admins"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="rolepick"
                    aria-pressed={role === "member"}
                    onClick={() => setRole("member")}
                  >
                    <span style={{ fontWeight: 600 }}>Member</span>
                    <span className="faint" style={{ fontSize: 12 }}>
                      Only the apps and actions you pick
                    </span>
                  </button>
                </div>
              </div>
              <label className="field">
                <span className="flabel">Expires after</span>
                <select
                  className="input"
                  value={hours}
                  onChange={(event) => setHours(Number(event.target.value))}
                >
                  {LIFETIMES.map((lifetime) => (
                    <option key={lifetime.hours} value={lifetime.hours}>
                      {lifetime.label}
                    </option>
                  ))}
                </select>
              </label>
              {role === "member" && (apps.data?.apps.length ?? 0) > 0 ? (
                <fieldset className="field m-0 border-0 p-0">
                  <legend className="flabel mb-1.5">Apps they can see</legend>
                  <div className="flex max-h-[180px] flex-col gap-1.5 overflow-y-auto">
                    {apps.data?.apps.map((app) => (
                      <label key={app.id} className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={appIds.includes(app.id)}
                          onChange={(event) =>
                            setAppIds(
                              event.target.checked
                                ? [...appIds, app.id]
                                : appIds.filter((id) => id !== app.id),
                            )
                          }
                        />
                        <span className="mono" style={{ fontSize: 12.5 }}>
                          {app.name}
                        </span>
                      </label>
                    ))}
                  </div>
                  <span className="hint">
                    They get View. Add console, files, deploy or settings after they join.
                  </span>
                </fieldset>
              ) : null}
              {create.isError ? <Callout tone="err">{errorMessage(create.error)}</Callout> : null}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          {created ? (
            <Button variant="pri" onClick={onClose}>
              Done
            </Button>
          ) : (
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="pri" disabled={create.isPending} onClick={() => create.mutate()}>
                <KeyRound strokeWidth={1.7} />
                Create invite link
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

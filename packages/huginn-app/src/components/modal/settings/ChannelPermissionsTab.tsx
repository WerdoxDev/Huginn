import { MemberLabel, RoleLabel } from "@components/popover/OverwritePickerPanel";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { HuginnButton } from "@huginn/frontend-shared";
import {
   type APIGuildChannel,
   type APIRole,
   ChannelType,
   CONSTANTS,
   hasPermission,
   type Overwrite,
   P,
   type PermissionName,
   PermissionOverwriteType,
   type Snowflake,
} from "@huginnjs/shared";
import { compareOverwrites, getChannelOverwrites, getOverwriteKey } from "@lib/guild-permissions";
import { getGuildMember, getUser } from "@lib/query-utils";
import { useClient } from "@stores/clientStore";
import { usePopover } from "@stores/popoverStore";
import { useMutation } from "@tanstack/react-query";
import clsx from "clsx";
import { useEffect, useEffectEvent, useId, useMemo, useState } from "react";

import type { AppGuild } from "@/types";

import PermissionList from "./PermissionList";
import UnsavedChangesBar from "./UnsavedChangesBar";

const channelPermissions = {
   VIEW_CHANNEL: ["View Channel", "See this channel in the guild’s channel list."],
   READ_MESSAGE_HISTORY: ["Read Message History", "Read earlier messages in this channel."],
   SEND_MESSAGES: ["Send Messages", "Post messages and replies in this channel."],
   ATTACH_FILES: ["Attach Files", "Upload files and images with messages."],
   MANAGE_MESSAGES: ["Manage Messages", "Manage messages posted by other members."],
   CREATE_INVITE: ["Create Invites", "Create links that let others join the guild."],
   MANAGE_CHANNELS: ["Manage Channel", "Edit or delete this channel."],
   MANAGE_ROLES: ["Manage Permissions", "Change permissions for roles and members in this channel."],
} satisfies Partial<Record<PermissionName, [string, string]>>;

function useOverwriteMembers(guildId: Snowflake, overwrites: Overwrite[]) {
   const client = useClient();

   useEffect(() => {
      if (!client) return;

      // The shared guild member cache consumes the gateway replies.
      const missing = overwrites
         .filter(({ targetType, targetId }) => targetType === "member" && (!getGuildMember(guildId, targetId) || !getUser(targetId)))
         .map(({ targetId }) => targetId);

      const limit = CONSTANTS.GATEWAY_GUILD_MEMBER_LOOKUP_LIMIT;
      for (let i = 0; i < missing.length; i += limit) {
         client.gateway.requestGuildMembers({ guildId, userIds: missing.slice(i, i + limit) });
      }
   }, [client, guildId, overwrites]);
}

function revealTarget(element: HTMLButtonElement | null) {
   element?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export default function ChannelPermissionsTab(props: { guild: AppGuild; roles: APIRole[]; channel: APIGuildChannel; permissions: bigint }) {
   const client = useClient();
   const { popover, open, close } = usePopover("overwrite_picker");
   const handleError = useErrorHandler();
   const [search, setSearch] = useState("");
   const [selected, setSelected] = useState<string>();
   const [draft, setDraft] = useState<{ original: Overwrite[]; entries: Overwrite[] }>();
   const [confirmed, setConfirmed] = useState<{ previous: APIGuildChannel["permissionOverwrites"]; entries: Overwrite[] }>();
   const { guild, channel } = props;

   const parentId = channel.type === ChannelType.GUILD_CATEGORY ? null : channel.parentId;
   const category = guild.channels?.find((item) => item.id === parentId);

   // Keep the confirmed values visible until the gateway replaces the cached overwrites.
   const saved = useMemo(
      () => (confirmed?.previous === channel.permissionOverwrites ? confirmed.entries : getChannelOverwrites(channel)),
      [channel, confirmed],
   );
   const entries = draft?.entries ?? saved;
   useOverwriteMembers(guild.id, entries);

   const updateChannel = useMutation({
      mutationKey: ["update-guild-channel", channel.id],
      mutationFn: async (overwrites: Overwrite[]) => {
         const previous = channel.permissionOverwrites;
         await client!.channels.editGuildChannel(channel.id, {
            permissionOverwrites: overwrites.map((entry) => ({
               id: entry.targetId,
               type: entry.targetType === "role" ? PermissionOverwriteType.ROLE : PermissionOverwriteType.MEMBER,
               allow: entry.allow.toString(),
               deny: entry.deny.toString(),
            })),
         });

         return { previous, entries: overwrites };
      },
      onSuccess: (result) => {
         setConfirmed(result);
         setDraft((current) => {
            if (!current || compareOverwrites(current.entries, result.entries).equal) return undefined;

            return { original: result.entries, entries: current.entries };
         });
      },
      onError: handleError,
   });

   const isSaving = updateChannel.isPending;
   // The gateway can echo our save before the request completes, even after another edit.
   const receivedSave = isSaving && compareOverwrites(updateChannel.variables, saved).equal;
   const changes = compareOverwrites(saved, entries);
   const conflict = draft && !changes.equal && !receivedSave && !compareOverwrites(draft.original, saved).equal;
   const canManage = hasPermission(props.permissions, P.MANAGE_ROLES);
   const readOnly = !canManage || !!conflict;

   // The picker holds a callback for the current draft. Dismiss it when that draft becomes stale.
   const dismissPicker = useEffectEvent(() => {
      if (popover?.isOpen) close();
   });
   useEffect(() => () => dismissPicker(), [entries, saved, props.roles, readOnly, isSaving]);

   const everyone: Overwrite = { targetType: "role", targetId: guild.id, allow: 0n, deny: 0n };
   const everyoneKey = getOverwriteKey(everyone);
   const roles = new Map(props.roles.map((role) => [role.id, role]));
   const targets = [
      entries.find((entry) => getOverwriteKey(entry) === everyoneKey) ?? everyone,
      ...entries
         .filter((entry) => entry.targetType === "role" && entry.targetId !== guild.id)
         .sort((a, b) => (roles.get(b.targetId)?.position ?? 0) - (roles.get(a.targetId)?.position ?? 0)),
      ...entries.filter((entry) => entry.targetType === "member"),
   ];
   const active = targets.find((entry) => getOverwriteKey(entry) === selected) ?? targets[0];
   const activeKey = getOverwriteKey(active);
   const isExplicit = entries.includes(active);

   function renderTarget(target: Overwrite) {
      return target.targetType === "role" ? (
         <RoleLabel role={roles.get(target.targetId)} id={target.targetId} />
      ) : (
         <MemberLabel guildId={guild.id} id={target.targetId} />
      );
   }

   // The edit endpoint replaces the full list. Keep the original to detect concurrent gateway changes.
   function edit(next: Overwrite[]) {
      setDraft(!isSaving && compareOverwrites(saved, next).equal ? undefined : { original: saved, entries: next });
   }

   function changePermission(bit: bigint, value: PermissionValue) {
      const next = {
         ...active,
         allow: value === "allow" ? active.allow | bit : active.allow & ~bit,
         deny: value === "deny" ? active.deny | bit : active.deny & ~bit,
      };

      if (activeKey === everyoneKey && !next.allow && !next.deny && !saved.some((entry) => getOverwriteKey(entry) === activeKey)) {
         edit(entries.filter((entry) => entry !== active));
      } else {
         edit(isExplicit ? entries.map((entry) => (entry === active ? next : entry)) : [...entries, next]);
      }
   }

   return (
      <div className="text-text flex h-full scrollbar-none flex-col overflow-y-auto lg:overflow-hidden">
         {category && (
            <CategorySyncCard category={category} saved={saved} entries={entries} permissions={props.permissions} disabled={readOnly} onSync={edit} />
         )}
         {channel.type === ChannelType.GUILD_CATEGORY && (
            <div className="bg-surface-alt mx-3 mb-4 flex items-center gap-3 rounded-xl p-3 text-sm lg:mx-5">
               <IconMingcuteLink2Fill className="size-5 shrink-0" />
               Changes also apply to channels synced with this category.
            </div>
         )}
         {(conflict || !canManage) && (
            <div className="mx-5 mb-3 text-sm text-white/70">
               {conflict
                  ? "Permissions changed while you were editing. Reset to load the latest changes."
                  : "You need Manage Permissions to edit these overwrites."}
            </div>
         )}
         <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
            <div className="mt-px flex shrink-0 flex-col gap-2 px-3 lg:w-56">
               {canManage && (
                  <HuginnButton
                     type="button"
                     color="primary"
                     className="flex h-8 shrink-0 items-center justify-center gap-1 text-sm font-medium"
                     disabled={readOnly}
                     aria-expanded={!!popover?.isOpen}
                     onClick={(event) => {
                        open(event, {
                           guildId: guild.id,
                           roles: props.roles,
                           targets,
                           onAdd: (target) => {
                              edit([...entries, target]);
                              setSelected(getOverwriteKey(target));
                           },
                        });
                     }}
                  >
                     <IconMingcuteAddFill className="size-5" />
                     Add Role or Member
                  </HuginnButton>
               )}
               <div className="scroll-thin scroll-surface-alt flex gap-1 overflow-x-auto lg:min-h-0 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:pb-24">
                  {targets.map((target) => {
                     const key = getOverwriteKey(target);
                     return (
                        <button
                           type="button"
                           key={key}
                           ref={selected === key ? revealTarget : undefined}
                           aria-pressed={key === activeKey}
                           className={clsx(
                              "flex max-w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-white",
                              key === activeKey ? "bg-white/10" : "hover:bg-white/5",
                           )}
                           onClick={() => setSelected(key)}
                        >
                           {renderTarget(target)}
                        </button>
                     );
                  })}
               </div>
            </div>
            <div className="bg-surface-alt my-3 h-0.5 w-full shrink-0 lg:my-0 lg:h-full lg:w-0.5" />
            <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1 lg:gap-5">
               <PermissionList
                  permissions={channelPermissions}
                  search={search}
                  onSearch={setSearch}
                  renderInput={(key, label) => (
                     <PermissionSwitch
                        label={label}
                        value={hasPermission(active.deny, P[key]) ? "deny" : hasPermission(active.allow, P[key]) ? "allow" : "unchanged"}
                        disabled={readOnly || !hasPermission(props.permissions, P[key])}
                        onChange={(value) => changePermission(P[key], value)}
                     />
                  )}
               />
            </div>
         </div>
         <UnsavedChangesBar
            hasChanges={!changes.equal || isSaving}
            isSaving={isSaving}
            disabled={readOnly || !hasPermission(props.permissions, changes.changed)}
            onReset={() => setDraft(undefined)}
            onSave={() => updateChannel.mutate(entries)}
         />
      </div>
   );
}

function CategorySyncCard(props: {
   category: APIGuildChannel;
   saved: Overwrite[];
   entries: Overwrite[];
   permissions: bigint;
   disabled: boolean;
   onSync: (overwrites: Overwrite[]) => void;
}) {
   const inherited = getChannelOverwrites(props.category);
   const { equal: wasSynced, changed } = compareOverwrites(props.saved, inherited);
   const synced = compareOverwrites(props.entries, inherited).equal;
   const canSync = hasPermission(props.permissions, changed);

   let status = synced ? "Synced with" : "Not synced with";
   if (wasSynced !== synced) status = synced ? "Will sync with" : "Will stop syncing with";

   return (
      <div className="bg-surface-alt mx-3 mb-4 flex h-14 shrink-0 items-center gap-3 rounded-xl p-3 lg:mx-5">
         {synced ? (
            <IconMingcuteLink2Fill className="text-positive-300 size-5 shrink-0" />
         ) : (
            <IconMingcuteInformationFill className="text-caution-300 size-5 shrink-0" />
         )}
         <div className="min-w-0 flex-1 wrap-anywhere">
            {status} <strong className="font-medium text-white">{props.category.name}</strong>
            {wasSynced !== synced && " on save"}
         </div>
         {!synced && hasPermission(props.permissions, P.MANAGE_ROLES) && (
            <HuginnButton
               type="button"
               color="surface"
               className="flex h-8 shrink-0 items-center gap-1.5 px-3 text-sm font-medium"
               title={canSync ? "Replace these overwrites with the category’s permissions" : "You can only sync permissions you have"}
               disabled={props.disabled || !canSync}
               onClick={() => props.onSync(inherited)}
            >
               <IconMingcuteRefresh3Fill className="size-4" />
               Sync
            </HuginnButton>
         )}
      </div>
   );
}

const choices = [
   { value: "deny", label: "Deny", icon: <IconMingcuteCloseFill />, className: "rounded-l-md text-negative-300 peer-checked:bg-negative-500" },
   {
      value: "unchanged",
      label: "Unchanged",
      icon: <span className="h-0.5 w-3 rounded-full bg-current" />,
      className: "text-text/70 peer-checked:bg-white/20",
   },
   { value: "allow", label: "Allow", icon: <IconMingcuteCheckFill />, className: "rounded-r-md text-positive-300 peer-checked:bg-positive-500" },
] as const;

type PermissionValue = (typeof choices)[number]["value"];

function PermissionSwitch(props: { label: string; value: PermissionValue; disabled: boolean; onChange: (value: PermissionValue) => void }) {
   const name = useId();

   return (
      <div className={clsx("flex items-center justify-between gap-3", props.disabled && "opacity-50")}>
         <div className="text-sm font-medium text-white uppercase select-none">{props.label}</div>
         <fieldset disabled={props.disabled} className="bg-surface-alt relative flex shrink-0 gap-0 rounded-lg p-0">
            {choices.map((choice) => (
               <label key={choice.value} title={choice.label} className={clsx("relative", !props.disabled && "cursor-pointer")}>
                  <input
                     type="radio"
                     name={name}
                     className="peer sr-only"
                     checked={props.value === choice.value}
                     onChange={() => props.onChange(choice.value)}
                  />
                  <span
                     className={clsx(
                        "flex h-7 w-9 items-center justify-center transition-colors peer-checked:text-white peer-focus-visible:outline-2",
                        !props.disabled && props.value !== choice.value && "hover:bg-white/10",
                        choice.className,
                     )}
                  >
                     {choice.icon}
                     <span className="sr-only">{choice.label}</span>
                  </span>
               </label>
            ))}
         </fieldset>
      </div>
   );
}

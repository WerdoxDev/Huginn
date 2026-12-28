import ColorPicker from "@components/ColorPicker";
import MockDefaultMessage from "@components/message/MockDefaultMessage";
import { Transition } from "@headlessui/react";
import { useErrorHandler } from "@hooks/useErrorHandler";
import { useGuildRoles } from "@hooks/useGuildRoles";
import {
   HuginnButton,
   HuginnInput,
   HuginnLabel,
   HuginnLoadingButton,
   HuginnLoadingIcon,
   HuginnTab,
   HuginnToggle,
   mappedColorThemes,
} from "@huginn/frontend-shared";
import {
   type APIPatchGuildRoleJSONBody,
   type APIRole,
   canEditRole,
   CONSTANTS,
   type GuildActor,
   hasPermission,
   oklchToHex,
   P,
   type PermissionName,
   type Snowflake,
} from "@huginnjs/shared";
import { useClient } from "@stores/clientStore";
import { useContextMenu } from "@stores/contextMenuStore";
import { useModals } from "@stores/modalsStore";
import { useMutation } from "@tanstack/react-query";
import clsx from "clsx";
import { Fragment, type PointerEvent, useRef, useState } from "react";

function revealRole(element: HTMLButtonElement | null) {
   element?.scrollIntoView({ block: "nearest" });
}

function SearchInput(props: { placeholder: string; value: string; onChange: (value: string) => void }) {
   return (
      <HuginnInput placeholder={props.placeholder} value={props.value} onChange={(event) => props.onChange(event.target.value)} hideMessage>
         <HuginnInput.Wrapper>
            <div className="flex items-center justify-center pl-2">
               <IconMingcuteSearch2Fill className="size-5 shrink-0" />
            </div>
            <HuginnInput.Input className="min-w-0" />
         </HuginnInput.Wrapper>
      </HuginnInput>
   );
}

export default function GuildRolesTab() {
   const client = useClient();
   const { open: openContextMenu } = useContextMenu("guild_role");
   const { guildSettings: modal } = useModals();
   const handleError = useErrorHandler();
   const [search, setSearch] = useState("");
   const [selectedId, setSelectedId] = useState<Snowflake>();
   const listRef = useRef<HTMLDivElement>(null);
   const [drag, setDrag] = useState<{ id: Snowflake; to?: number }>();

   const { roles, actor, isError, refetch } = useGuildRoles(modal.guildId);

   const createRole = useMutation({
      mutationKey: ["create-guild-role", modal.guildId],
      mutationFn: () => client!.guilds.createRole(modal.guildId),
      onSuccess(role) {
         setSearch("");
         setSelectedId(role.id);
      },
      onError: handleError,
   });

   const reorderRole = useMutation({
      mutationKey: ["reorder-guild-role", modal.guildId],
      mutationFn: (move: { id: Snowflake; position: number }) => client!.guilds.reorderRoles(modal.guildId, [move]),
      onError: handleError,
   });

   if (!roles) {
      if (isError)
         return (
            <button className="text-text hover:underline" onClick={() => void refetch()}>
               Could not load roles. Try again
            </button>
         );
      return <HuginnLoadingIcon className="size-6" />;
   }

   const canCreate = actor && hasPermission(actor.permissions, P.MANAGE_ROLES | CONSTANTS.DEFAULT_EVERYONE_PERMISSIONS);

   const query = search.trim().toLowerCase();
   const visibleRoles = roles.filter((role) => role.name.toLowerCase().includes(query)).sort((a, b) => b.position - a.position);
   const activeRole = visibleRoles.find((role) => role.id === selectedId) ?? visibleRoles[0];

   const movable = visibleRoles.map(
      (role) =>
         !query && role.id !== modal.guildId && actor && canEditRole(actor, { position: role.position, permissions: BigInt(role.permissions) }),
   );
   const from = visibleRoles.findIndex((role) => role.id === drag?.id);

   function moveRole(source: number, to: number) {
      if (!movable[source] || !movable[to] || source === to || reorderRole.isPending) return;

      // The API counts slots from the bottom, starting at one and excluding @everyone.
      const position = visibleRoles.filter((role) => role.id !== modal.guildId).length - to;
      setSelectedId(activeRole.id);
      reorderRole.mutate({ id: visibleRoles[source]!.id, position });
   }

   function previewMove(event: PointerEvent<HTMLButtonElement>) {
      const list = listRef.current;
      if (!drag || !list || !event.currentTarget.hasPointerCapture(event.pointerId)) return;

      const { clientX, clientY } = event;
      const bounds = list.getBoundingClientRect();
      if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) {
         if (drag.to !== undefined) setDrag({ id: drag.id });
         return;
      }

      if (clientY < bounds.top + 20) list.scrollTop -= 8;
      else if (clientY > bounds.bottom - 20) list.scrollTop += 8;

      let to = 0;
      for (const [index, row] of Array.from(list.children).entries()) {
         if (index === from) continue;
         const rect = row.getBoundingClientRect();
         if (clientY < rect.top + rect.height / 2) break;
         to++;
      }

      const target = movable[to] && to !== from ? to : undefined;
      if (target !== drag.to) setDrag({ id: drag.id, to: target });
   }

   return (
      <div className="flex h-full w-full flex-col lg:flex-row">
         <div className="text-text mt-px flex max-h-[35%] w-full shrink-0 flex-col gap-3 lg:h-full lg:max-h-none lg:w-64">
            <div className="flex flex-col gap-y-2 px-3">
               <SearchInput placeholder="Search roles" value={search} onChange={setSearch} />
               {canCreate && (
                  <HuginnLoadingButton
                     color="primary"
                     className="h-8 shrink-0 gap-1 text-sm font-medium"
                     isLoading={createRole.isPending}
                     onClick={() => createRole.mutate()}
                  >
                     <IconMingcuteAddFill className="size-5" />
                     Create Role
                  </HuginnLoadingButton>
               )}
            </div>
            <div ref={listRef} className="scroll-thin scroll-surface-alt flex min-h-0 flex-col gap-1 overflow-y-scroll pr-0.5 pb-3 pl-3">
               {!activeRole && <div className="py-3 text-center text-sm text-white/60">No roles found</div>}
               {visibleRoles.map((role, index) => (
                  <div
                     key={role.id}
                     className={clsx(
                        "group relative flex shrink-0 items-center rounded-md",
                        activeRole?.id === role.id ? "bg-white/10" : "hover:bg-white/5",
                        from === index && "opacity-50",
                     )}
                     onContextMenu={(event) => openContextMenu({ guildId: modal.guildId, roleId: role.id }, event)}
                  >
                     {drag?.to === index && (
                        <div
                           className={clsx(
                              "bg-primary-400 pointer-events-none absolute inset-x-0 h-0.5 rounded-full",
                              index < from ? "top-0" : "bottom-0",
                           )}
                        />
                     )}
                     <button
                        type="button"
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium outline-none"
                        ref={selectedId === role.id ? revealRole : undefined}
                        onClick={() => setSelectedId(role.id)}
                     >
                        <div className="size-3 shrink-0 rounded-full bg-white/50" style={{ backgroundColor: role.color ?? undefined }} />
                        <div className="truncate text-white">{role.name}</div>
                     </button>
                     {movable[index] && (
                        <button
                           type="button"
                           aria-label={`Reorder ${role.name}`}
                           title="Drag or use arrow keys to reorder"
                           className="cursor-grab touch-none p-2 text-white/50 hover:text-white active:cursor-grabbing"
                           disabled={reorderRole.isPending}
                           onPointerDown={(event) => {
                              if (event.button !== 0 || drag) return;
                              event.currentTarget.setPointerCapture(event.pointerId);
                              setDrag({ id: role.id });
                           }}
                           onPointerMove={previewMove}
                           onPointerUp={(event) => {
                              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                              if (drag?.to !== undefined) moveRole(from, drag.to);
                              setDrag(undefined);
                           }}
                           onLostPointerCapture={() => setDrag(undefined)}
                           onKeyDown={(event) => {
                              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                              event.preventDefault();
                              moveRole(index, index + (event.key === "ArrowUp" ? -1 : 1));
                           }}
                        >
                           <IconMingcuteMenuFill className="size-4" />
                        </button>
                     )}
                  </div>
               ))}
            </div>
         </div>
         <div className="bg-surface-alt my-3 h-0.5 w-full shrink-0 lg:my-0 lg:h-full lg:w-0.5" />
         <RoleEditor guildId={modal.guildId} role={activeRole} actor={actor || undefined} />
      </div>
   );
}

const roleColors = [
   "#ff9186",
   "#f7ca61",
   "#86efac",
   "#7dd3fc",
   "#d8b4fe",
   "#cbd5e1",
   oklchToHex(mappedColorThemes.rose["primary-500"]),
   oklchToHex(mappedColorThemes.coffee["primary-500"]),
   oklchToHex(mappedColorThemes["pine-green"]["primary-500"]),
   oklchToHex(mappedColorThemes.cerulean["primary-500"]),
   oklchToHex(mappedColorThemes.violet["primary-500"]),
   oklchToHex(mappedColorThemes.plum["primary-500"]),
] as const;

const swatchClassName =
   "flex items-center justify-center rounded-lg transition-transform enabled:cursor-pointer enabled:hover:scale-105 outline-none";
const selectedSwatchClassName = "ring-2 ring-white ring-offset-2 ring-offset-surface";

function RoleColorPicker(props: { color?: string | null; onChange: (color: string | null) => void; disabled: boolean }) {
   const selected = roleColors.find((color) => color === props.color?.toLowerCase());
   const customColor = selected ? undefined : props.color;

   return (
      <div className="shrink-0">
         <HuginnLabel>Role Color</HuginnLabel>
         <div className={clsx("grid auto-rows-10 grid-cols-5 gap-2 sm:grid-cols-10", props.disabled && "opacity-50")}>
            <button
               type="button"
               className={clsx(
                  swatchClassName,
                  "bg-text text-surface col-span-2 row-span-2 text-2xl font-semibold",
                  !props.color && selectedSwatchClassName,
               )}
               disabled={props.disabled}
               onClick={() => props.onChange(null)}
            />
            <ColorPicker
               color={props.color}
               onChange={props.onChange}
               disabled={props.disabled}
               isSelected={!!customColor}
               className={clsx(swatchClassName, "col-span-2 row-span-2", customColor && selectedSwatchClassName)}
            >
               <div
                  className={clsx("flex size-full items-center justify-center", !customColor && "bg-surface-deep")}
                  style={{ backgroundColor: customColor ?? undefined }}
               >
                  <IconMingcuteColorPickerFill className="bg-surface-deep size-10 rounded-full p-2 text-white" />
               </div>
            </ColorPicker>
            {roleColors.map((color) => (
               <button
                  key={color}
                  type="button"
                  className={clsx(swatchClassName, selected === color && selectedSwatchClassName)}
                  style={{ backgroundColor: color }}
                  disabled={props.disabled}
                  onClick={() => props.onChange(color)}
               >
                  {selected === color && <IconMingcuteCheckFill className="bg-surface-deep size-6 rounded-full p-1 text-white" />}
               </button>
            ))}
         </div>
         <div className="bg-surface-deep mt-3 rounded-xl py-3">
            <MockDefaultMessage separate end authorColor={props.color} text="Hey, welcome to the guild!" />
         </div>
      </div>
   );
}

const permissions = {
   VIEW_CHANNEL: ["View Channels", "See channels in this guild."],
   READ_MESSAGE_HISTORY: ["Read Message History", "Read earlier messages in visible channels."],
   SEND_MESSAGES: ["Send Messages", "Post messages and replies in text channels."],
   ATTACH_FILES: ["Attach Files", "Upload files and images with messages."],
   MANAGE_MESSAGES: ["Manage Messages", "Manage messages posted by other members."],
   CREATE_INVITE: ["Create Invites", "Create links that let others join the guild."],
   MANAGE_NICKNAMES: ["Manage Nicknames", "Change other members’ nicknames in this guild."],
   MODERATE_MEMBERS: ["Moderate Members", "Time out members to temporarily restrict their activity."],
   KICK_MEMBERS: ["Kick Members", "Remove members without preventing them from rejoining."],
   BAN_MEMBERS: ["Ban Members", "Remove members and prevent them from rejoining until unbanned."],
   MANAGE_CHANNELS: ["Manage Channels", "Create, edit, reorder and delete channels and categories."],
   MANAGE_ROLES: ["Manage Roles", "Create roles and manage roles below your highest role."],
   MANAGE_GUILD: ["Manage Guild", "Change guild settings such as the name and icon."],
   ADMINISTRATOR: ["Administrator", "Grant every permission and bypass channel restrictions."],
} satisfies Record<PermissionName, [string, string]>;

const permissionNames = Object.keys(permissions) as PermissionName[];

type RoleDraft = {
   name?: string;
   color?: string | null;
   hoist?: boolean;
   permissions?: Partial<Record<PermissionName, boolean>>;
};

function RoleEditor(props: { guildId: Snowflake; role?: APIRole; actor?: GuildActor }) {
   const client = useClient();
   const handleError = useErrorHandler();
   const [activeTab, setActiveTab] = useState("appearance");
   const [permissionSearch, setPermissionSearch] = useState("");
   const [drafts, setDrafts] = useState<Record<Snowflake, RoleDraft>>({});
   const { role, actor } = props;

   function reset(id: Snowflake) {
      setDrafts((current) => ({ ...current, [id]: {} }));
   }

   const updateRole = useMutation({
      mutationKey: ["update-guild-role", props.guildId],
      mutationFn: (change: { id: Snowflake; body: APIPatchGuildRoleJSONBody }) => client!.guilds.updateRole(props.guildId, change.id, change.body),
      onSuccess: (updated) => reset(updated.id),
      onError: handleError,
   });

   if (!role) return null;

   const id = role.id;
   const isEveryone = id === props.guildId;
   const draft = drafts[id] ?? {};
   const name = draft.name ?? role.name;
   const color = draft.color === undefined ? (role.color ?? null) : draft.color;
   const hoist = draft.hoist ?? role.hoist;
   const target = { position: role.position, permissions: BigInt(role.permissions) };
   let next = target.permissions;
   for (const key of permissionNames) {
      const checked = draft.permissions?.[key];
      if (checked !== undefined) next = checked ? next | P[key] : next & ~P[key];
   }

   const body: APIPatchGuildRoleJSONBody = {};
   if (name.trim() !== role.name) body.name = name.trim();
   if (color !== (role.color ?? null)) body.color = color;
   if (hoist !== role.hoist) body.hoist = hoist;
   if (next !== target.permissions) body.permissions = next.toString();

   const editable = actor && canEditRole(actor, target);
   const disabled = !editable || updateRole.isPending;
   const hasChanges = Object.keys(body).length > 0;

   const query = permissionSearch.trim().toLowerCase();
   const visiblePermissions = permissionNames.filter((key) => permissions[key].some((text) => text.toLowerCase().includes(query)));

   function edit(change: RoleDraft) {
      setDrafts((current) => ({ ...current, [id]: { ...current[id], ...change } }));
   }

   return (
      <HuginnTab
         value={isEveryone ? "permissions" : activeTab}
         onChange={setActiveTab}
         className="text-text relative flex min-h-0 min-w-0 flex-1 flex-col"
      >
         <HuginnTab.TabList className="mx-3" tabClassName="w-full py-1">
            <HuginnTab.Tab value="appearance" disabled={isEveryone}>
               <IconMingcuteEdit2Fill className="size-5" />
               Appearance
            </HuginnTab.Tab>
            <HuginnTab.Tab value="permissions">
               <IconMingcuteLockFill className="size-5" />
               Permissions
            </HuginnTab.Tab>
         </HuginnTab.TabList>
         <HuginnTab.TabPanels className="mt-2.5 flex min-h-0 flex-1 flex-col" panelClassName="flex min-h-0 flex-1 flex-col gap-5">
            <HuginnTab.TabPanel value="appearance" className="scroll-surface-alt scroll-thin scroll-pb-24 overflow-y-scroll pt-1 pr-2.5 pb-24 pl-5">
               <HuginnInput value={name} onChange={(event) => edit({ name: event.target.value })} disabled={disabled || isEveryone} hideMessage>
                  <HuginnInput.Label>Role Name</HuginnInput.Label>
                  <HuginnInput.Wrapper>
                     <HuginnInput.Input />
                  </HuginnInput.Wrapper>
               </HuginnInput>
               <RoleColorPicker color={color} onChange={(value) => edit({ color: value })} disabled={disabled || isEveryone} />
               <HuginnToggle checked={hoist} disabled={disabled || isEveryone} onChange={(value) => edit({ hoist: value })}>
                  <HuginnToggle.Input className="gap-3 text-left disabled:opacity-50" innerClassName="shrink-0">
                     Show separately in the member list
                  </HuginnToggle.Input>
               </HuginnToggle>
            </HuginnTab.TabPanel>
            <HuginnTab.TabPanel value="permissions">
               <div className="shrink-0 px-5">
                  <SearchInput placeholder="Search permissions" value={permissionSearch} onChange={setPermissionSearch} />
               </div>
               <div className="scroll-surface-alt scroll-thin flex min-h-0 flex-1 scroll-pb-24 flex-col gap-5 overflow-y-scroll pr-2.5 pb-24 pl-5">
                  {visiblePermissions.length === 0 && <div className="py-3 text-center text-sm text-white/60">No permissions found</div>}
                  {visiblePermissions.map((key, index) => {
                     const [label, description] = permissions[key];
                     const allowed = actor && canEditRole(actor, target, target.permissions ^ P[key]);

                     return (
                        <Fragment key={key}>
                           <div>
                              <HuginnToggle
                                 className="first:pt-0"
                                 checked={hasPermission(next, P[key])}
                                 disabled={disabled || !allowed}
                                 onChange={(checked) => edit({ permissions: { ...draft.permissions, [key]: checked } })}
                              >
                                 <HuginnToggle.Input className="gap-3 text-left disabled:opacity-50" innerClassName="shrink-0">
                                    {label}
                                 </HuginnToggle.Input>
                              </HuginnToggle>
                              <div className="text-text/70 max-w-sm text-sm">{description}</div>
                           </div>
                           {index < visiblePermissions.length - 1 && <div className="bg-surface-alt h-0.5 shrink-0" />}
                        </Fragment>
                     );
                  })}
               </div>
            </HuginnTab.TabPanel>
         </HuginnTab.TabPanels>
         <Transition show={hasChanges}>
            <div
               inert={!hasChanges}
               className="bg-surface-alt absolute right-4 bottom-4 left-4 flex items-center gap-4 rounded-xl border border-white/10 p-3 text-sm shadow-lg transition-[translate,opacity] duration-200 data-closed:translate-y-4 data-closed:opacity-0 motion-reduce:transition-none"
            >
               <div className="text-white">You have unsaved changes!</div>
               <div className="ml-auto flex shrink-0 gap-x-4">
                  <HuginnButton color="ghost" className="cursor-pointer" disabled={updateRole.isPending} onClick={() => reset(id)}>
                     Reset
                  </HuginnButton>
                  <HuginnLoadingButton
                     color="primary"
                     className="h-9 shrink-0 px-4 font-medium"
                     disabled={!name.trim() || !actor || !canEditRole(actor, target, next)}
                     isLoading={updateRole.isPending}
                     onClick={() => updateRole.mutate({ id, body })}
                  >
                     Save Changes
                  </HuginnLoadingButton>
               </div>
            </div>
         </Transition>
      </HuginnTab>
   );
}

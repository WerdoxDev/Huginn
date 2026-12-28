import { Checkbox } from "@base-ui/react";
import FriendList from "@components/friends/FriendList";
import UserAvatar from "@components/UserAvatar";
import { useUsers } from "@hooks/api-hooks/userHooks";
import { HuginnInput } from "@huginn/frontend-shared";
import { RelationshipType, type Snowflake } from "@huginnjs/shared";
import { useState } from "react";

import type { AppRelationship, AppUser } from "@/types";

import ComboboxInput from "./ComboboxInput";

export default function AddRecipientInput(props: {
   label?: string;
   relationships?: AppRelationship[];
   onSelectionChanged?: (values: AppUser[]) => void;
}) {
   const [query, setQuery] = useState("");

   const [selectedUsers, setSelectedUsers] = useState<Snowflake[]>([]);
   const toAddUsers = useUsers(selectedUsers);
   const relationshipUsers = useUsers(props.relationships?.filter((x) => x.type === RelationshipType.FRIEND).map((x) => x.userId));

   function selectionChanged(values: Snowflake[]) {
      setSelectedUsers(values);
      props.onSelectionChanged?.(relationshipUsers?.filter((x) => values.includes(x.id)) ?? []);
   }

   return (
      <ComboboxInput
         onSelectionChange={selectionChanged}
         selection={selectedUsers}
         message={{ status: "none", text: "" }}
         onChange={(e) => setQuery(e.target.value)}
      >
         <HuginnInput.Label>{props.label ?? "Members"}</HuginnInput.Label>
         <HuginnInput.Wrapper className="flex-col items-start!">
            <ComboboxInput.SelectionDisplay>
               {({ toggleSelection }) => (
                  <div className="mx-2 mt-2 flex flex-wrap gap-1 select-none">
                     {toAddUsers?.map((user) => (
                        <button
                           type="button"
                           onClick={() => toggleSelection(user.id)}
                           key={user.id}
                           className="bg-surface text-text flex min-w-0 cursor-pointer items-center gap-2 rounded-xs px-2 py-0.5 text-sm"
                        >
                           <UserAvatar userId={user.id} avatarHash={user.avatar} size={1} hideStatus />
                           <span className="truncate">{user.displayName || user.username}</span>
                        </button>
                     ))}
                  </div>
               )}
            </ComboboxInput.SelectionDisplay>
            <HuginnInput.Input className="w-full" />
         </HuginnInput.Wrapper>
         <FriendList
            users={relationshipUsers}
            query={query}
            emptyMessage="You don't have any eligible friends!"
            renderAction={(user) => (
               <Checkbox.Root
                  aria-label={user.username}
                  checked={selectedUsers.includes(user.id)}
                  className="data-checked:bg-primary-500 ml-auto flex size-5 shrink-0 items-center justify-center rounded-sm border border-current text-white/90 transition-colors data-checked:border-transparent"
               >
                  <Checkbox.Indicator>
                     <IconMingcuteCheckFill className="size-3 text-white" />
                  </Checkbox.Indicator>
               </Checkbox.Root>
            )}
         />
      </ComboboxInput>
   );
}

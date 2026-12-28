import type { ReactNode } from "react";

import ComboboxInput from "@components/input/ComboboxInput";
import UserAvatar from "@components/UserAvatar";

import type { AppUser } from "@/types";

export default function FriendList(props: { users: AppUser[]; query: string; emptyMessage: string; renderAction: (user: AppUser) => ReactNode }) {
   const query = props.query.trim().toLowerCase();
   const matches = props.users.filter(
      (user) => !query || user.username?.toLowerCase().includes(query) || user.displayName?.toLowerCase().includes(query),
   );

   return (
      <ComboboxInput.OptionWrapper>
         {matches.length === 0 ? (
            <div className="text-text flex h-full w-full items-center justify-center">
               {query ? "No friends matched your search." : props.emptyMessage}
            </div>
         ) : (
            <ul>
               {matches.map((user) => (
                  <li key={user.id}>
                     <ComboboxInput.Option value={user.id}>
                        <UserAvatar userId={user.id} avatarHash={user.avatar} />
                        <div className="min-w-0 flex-1">
                           <div className="text-text truncate font-medium">{user.displayName || user.username}</div>
                           {user.displayName && <div className="text-text/70 truncate text-sm">{user.username}</div>}
                        </div>
                        {props.renderAction(user)}
                     </ComboboxInput.Option>
                  </li>
               ))}
            </ul>
         )}
      </ComboboxInput.OptionWrapper>
   );
}

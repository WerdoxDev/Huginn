import type { ReactNode } from "react";

import ApplicationContributionsProvider from "./ApplicationContributionsProvider";
import ChannelsProvider from "./ChannelsProvider";
import ExpressionsProvider from "./ExpressionsProvider";
import FriendsProvider from "./FriendsProvider";
import GuildRolesProvider from "./GuildRolesProvider";
import GuildsProvider from "./GuildsProvider";
import MessageWebsocketProvider from "./MessageWebsocketProvider";

export default function WebsocketProviders(props: { children?: ReactNode }) {
   return (
      <ApplicationContributionsProvider>
         <ChannelsProvider>
            <MessageWebsocketProvider>
               <FriendsProvider>
                  <GuildsProvider>
                     <GuildRolesProvider>
                        <ExpressionsProvider>{props.children}</ExpressionsProvider>
                     </GuildRolesProvider>
                  </GuildsProvider>
               </FriendsProvider>
            </MessageWebsocketProvider>
         </ChannelsProvider>
      </ApplicationContributionsProvider>
   );
}

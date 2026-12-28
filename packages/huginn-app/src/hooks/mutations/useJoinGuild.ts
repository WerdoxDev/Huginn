import type { Snowflake } from "@huginnjs/shared";

import { useHuginnMutation } from "@hooks/useHuginnMutation";
import { getGuildsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useQuery } from "@tanstack/react-query";

export function useJoinGuild(code: string, guildId: Snowflake | undefined) {
   const client = useClient();
   const join = useHuginnMutation({ mutationFn: () => client!.guilds.acceptInvite(code) });

   const joinedGuildId = join.data?.guild?.id;
   const { data: guild } = useQuery({
      ...getGuildsOptions(),
      enabled: false,
      select: (guilds) => guilds.find((item) => item.id === (joinedGuildId ?? guildId)),
   });

   // Only gateway guilds contain the channels the current user can see.
   const destination = joinedGuildId && join.data && guild?.channels ? { guildId: joinedGuildId, channelId: join.data.channel.id } : undefined;

   return { join, isMember: !!guild, destination };
}

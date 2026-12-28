import type { Snowflake } from "@huginnjs/shared";

import { useHuginnMutation } from "@hooks/useHuginnMutation";
import { useClient } from "@stores/clientStore";

export function useCreateInvite() {
   const client = useClient();

   return useHuginnMutation({
      mutationFn: (data: { channelId: Snowflake; maxAge: number }) => client!.channels.createInvite(data.channelId, data.maxAge),
   });
}

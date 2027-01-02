import { CONSTANTS, type Snowflake, snowflake, WorkerID } from "@huginnjs/shared";
import { useClient } from "@stores/clientStore";
import { useEffect, useMemo, useState } from "react";

export function useGuildMemberSearch(guildId: Snowflake | undefined, query: string) {
   const client = useClient();
   const request = useMemo(() => ({ client, guildId, query }), [client, guildId, query]);
   const [result, setResult] = useState<{ request: typeof request; ids: Snowflake[] | null }>();

   useEffect(() => {
      const { client, guildId, query } = request;
      if (!client || !guildId || !query) return;

      const nonce = snowflake.generateString(WorkerID.APP);
      const ids: Snowflake[] = [];
      const timeout = window.setTimeout(() => setResult({ request, ids: null }), 8000);
      const unlisten = client.gateway.listen("guild_members_chunk", (chunk) => {
         if (chunk.guildId !== guildId || chunk.nonce !== nonce) return;

         ids.push(...chunk.members.map((member) => member.user.id));
         if (chunk.chunkIndex + 1 === chunk.chunkCount) {
            window.clearTimeout(timeout);
            setResult({ request, ids });
         }
      });
      const debounce = window.setTimeout(() => {
         client.gateway.requestGuildMembers({ guildId, query, limit: CONSTANTS.GATEWAY_GUILD_MEMBER_LOOKUP_LIMIT, nonce });
      }, 250);

      return () => {
         window.clearTimeout(debounce);
         window.clearTimeout(timeout);
         unlisten();
      };
   }, [request]);

   if (!client) return null;
   if (result?.request === request) return result.ids;
}

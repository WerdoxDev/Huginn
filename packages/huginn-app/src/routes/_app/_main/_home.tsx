import ChannelLayout from "@components/ChannelLayout";
import HomeSidebar from "@components/HomeSidebar";
import { getChannelsOptions, queryClient } from "@lib/queries";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_main/_home")({
   component: HomeLayoutComponent,
   loader: async () => {
      return await queryClient?.ensureQueryData(getChannelsOptions("@me"));
   },
});

function HomeLayoutComponent() {
   const { data } = useSuspenseQuery(getChannelsOptions("@me"));

   return (
      <ChannelLayout sidebar={<HomeSidebar channels={data} />}>
         <Outlet />
      </ChannelLayout>
   );
}

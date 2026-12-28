import MemberSince from "@components/MemberSince";
import { ProfileAboutMe, ProfileActivity } from "@components/profile/ProfileComponents";
import RoamingHuginnIcon from "@components/RoamingHuginnIcon";
import Tooltip from "@components/tooltip/Tooltip";
import UserAvatar from "@components/UserAvatar";
import UserBanner from "@components/UserBanner";
import { useGuildMemberRoles, useUser, useUserProfile } from "@hooks/api-hooks/userHooks";
import { useCreateDMChannel } from "@hooks/mutations/useCreateDMChannel";
import { useCreateRelationship } from "@hooks/mutations/useCreateRelationship";
import { useRemoveRelationship } from "@hooks/mutations/useRemoveRelationship";
import { DialogBody, HuginnButton, HuginnDialogPanel, HuginnLabel, HuginnLoadingIcon } from "@huginn/frontend-shared";
import { RelationshipType } from "@huginnjs/shared";
import { captureMediaViewerSource } from "@lib/media-viewer-source";
import { getRelationshipsOptions } from "@lib/queries";
import { useClient } from "@stores/clientStore";
import { useModals } from "@stores/modalsStore";
import { usePresence } from "@stores/presenceStore";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import clsx from "clsx";
import { Suspense, useMemo, useRef, type MouseEvent } from "react";

function ProfileBanner(props: {
   userId: string;
   banner?: string | null;
   bannerColor?: string | null;
   imageSrc?: string | null;
   onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
   const hasBannerImage = props.imageSrc !== undefined ? !!props.imageSrc : !!props.banner;
   if (!hasBannerImage && !props.bannerColor) return null;

   const content = (
      <>
         <UserBanner
            userId={props.userId}
            animatedMode="always"
            bannerColor={props.bannerColor}
            bannerHash={props.banner}
            imageSrc={props.imageSrc}
         />
         <div className="absolute inset-0 bg-linear-to-t from-black/20 to-transparent" />
      </>
   );

   return hasBannerImage && props.onClick ? (
      <button
         type="button"
         aria-label="View banner"
         className="relative block aspect-444/128 w-full cursor-pointer transition-opacity hover:opacity-50"
         onClick={props.onClick}
      >
         {content}
      </button>
   ) : (
      <div className={clsx("relative w-full", hasBannerImage ? "aspect-444/128" : "h-20")}>{content}</div>
   );
}

export function UserProfileCropPreview(props: { userId: string; avatarImageSrc?: string | null; bannerImageSrc?: string | null }) {
   const user = useUser(props.userId);
   const hasBannerImage = props.bannerImageSrc !== undefined ? !!props.bannerImageSrc : !!user.banner;
   const hasBanner = hasBannerImage || !!user.bannerColor;

   return (
      <div
         className="bg-surface-alt relative flex w-full flex-col overflow-hidden rounded-lg border-2"
         style={{ borderColor: user.accentColor || "transparent" }}
      >
         <ProfileBanner userId={user.id} banner={user.banner} bannerColor={user.bannerColor} imageSrc={props.bannerImageSrc} />
         <div className={clsx("flex items-start gap-x-4 px-5 pb-5", hasBanner ? "pt-0" : "pt-5")}>
            <div className="flex min-w-0 flex-col gap-y-2">
               <div className={clsx("relative z-10 w-max shrink-0", hasBanner ? "-mt-11" : "mt-0")}>
                  <div className="border-surface-alt rounded-full border-4">
                     <UserAvatar
                        userId={user.id}
                        avatarHash={user.avatar}
                        imageSrc={props.avatarImageSrc}
                        size={5.5}
                        cdnSize={128}
                        maskWidth={0.25}
                        animatedMode="always"
                     />
                  </div>
               </div>
               <div className="flex min-w-0 flex-col pl-1">
                  <div className="truncate text-lg font-semibold text-white">{user.displayName}</div>
                  <div className="truncate text-sm text-white">{user.username}</div>
               </div>
            </div>
         </div>
      </div>
   );
}

function ActivityCard(props: { userId: string; accentColor: string }) {
   const presence = usePresence(props.userId);
   const activity = presence?.activities?.[0];

   if (!activity) return null;

   return <ProfileActivity activity={activity} accentColor={props.accentColor} />;
}

function ProfileContent(props: { userId: string }) {
   const avatarRef = useRef<HTMLButtonElement>(null);
   const profile = useUserProfile(props.userId);
   const user = useUser(profile.userId);
   const client = useClient();
   const { updateModals } = useModals();
   const { data: relationships } = useQuery(getRelationshipsOptions(client!));

   const createDM = useCreateDMChannel("create-dm-channel_other");
   const createRelationship = useCreateRelationship();
   const removeRelationship = useRemoveRelationship();
   const presence = usePresence(props.userId);
   const { guildId } = useParams({ strict: false });
   const roles = useGuildMemberRoles(guildId, props.userId);

   const bannerColor = user.bannerColor;
   const hasBanner = !!user.banner || !!bannerColor;
   const accentColor = user.accentColor ?? "";
   const isSelf = client?.currentUser?.id === props.userId;

   const relationship = useMemo(() => relationships?.find((r) => r.userId === props.userId), [relationships, props.userId]);

   const friendTooltip = useMemo(() => {
      switch (relationship?.type) {
         case RelationshipType.FRIEND:
            return "Remove Friend";
         case RelationshipType.PENDING_OUTGOING:
            return "Cancel Friend Request";
         case RelationshipType.PENDING_INCOMING:
            return "Accept Friend Request";
         default:
            return "Add Friend";
      }
   }, [relationship]);

   function handleEditProfile() {
      updateModals({ userProfile: { isOpen: false } });
      updateModals({ settings: { isOpen: true } });
   }

   function handleMessage() {
      updateModals({ userProfile: { isOpen: false } });
      createDM.mutate({ recipients: [props.userId] });
   }

   function handleFriendAction() {
      if (relationship?.type === RelationshipType.FRIEND || relationship?.type === RelationshipType.PENDING_OUTGOING) {
         removeRelationship.mutate(props.userId);
      } else {
         createRelationship.mutate({ userId: props.userId });
      }
   }

   function handleAvatarClick(event: MouseEvent<HTMLButtonElement>) {
      event.stopPropagation();
      if (!client || !user.avatar) return;

      updateModals({
         magnifiedMedia: {
            source: captureMediaViewerSource(event.currentTarget),
            isOpen: true,
            url: client.cdn.avatar(user.id, user.avatar),
            filename: `${user.username} avatar`,
            width: 512,
            height: 512,
            type: "image",
         },
      });
   }

   function handleBannerClick(event: MouseEvent<HTMLButtonElement>) {
      event.stopPropagation();
      if (!client || !user.banner) return;

      const image = event.currentTarget.querySelector("img");
      updateModals({
         magnifiedMedia: {
            source: captureMediaViewerSource(event.currentTarget, avatarRef.current),
            isOpen: true,
            url: client.cdn.banner(user.id, user.banner),
            filename: `${user.username} banner`,
            width: image?.naturalWidth || 444,
            height: image?.naturalHeight || 128,
            type: "image",
         },
      });
   }

   const hasLowerContent = !!user.bio || !!presence?.activities?.[0] || roles.length > 0;

   return (
      <div
         className="bg-surface-alt relative mx-2 mb-2 flex shrink-0 flex-col overflow-hidden rounded-lg border-2 lg:mx-0 lg:mb-0"
         style={{ borderColor: accentColor || "transparent" }}
      >
         <ProfileBanner userId={user?.id} banner={user?.banner} bannerColor={bannerColor} onClick={handleBannerClick} />
         <RoamingHuginnIcon />

         <div className={clsx("flex items-start gap-x-4 px-5 pb-5", hasBanner ? "pt-0" : "pt-5")}>
            <div className="flex flex-col gap-y-2">
               <div className={clsx("relative z-10 w-max shrink-0", hasBanner ? "-mt-11" : "mt-0")}>
                  <button
                     ref={avatarRef}
                     data-media-preview-frame
                     type="button"
                     className="bg-surface-alt group cursor-pointer rounded-full p-1 disabled:cursor-default"
                     onClick={handleAvatarClick}
                     disabled={!user.avatar}
                  >
                     <UserAvatar
                        innerClassName={clsx(user.avatar && "transition-opacity group-hover:opacity-50")}
                        userId={user?.id}
                        avatarHash={user?.avatar}
                        size={5.5}
                        cdnSize={128}
                        maskWidth={0.25}
                        animatedMode="always"
                     />
                  </button>
               </div>
               <div className="flex max-w-60 flex-col pl-1">
                  <div className="text-lg font-semibold wrap-break-word whitespace-break-spaces text-white">{user?.displayName}</div>
                  <div className="text-sm wrap-break-word whitespace-break-spaces text-white">{user?.username}</div>
                  {/* {user && <ProfileBadges badges={profile.badges} />} */}
               </div>
            </div>
            <div className="ml-auto flex h-full shrink-0 flex-col gap-y-1 pt-3">
               <MemberSince userId={user?.id} />
            </div>
         </div>

         <div className="flex items-center gap-x-2 px-5 pb-5">
            {isSelf ? (
               <HuginnButton
                  color="primary"
                  className="flex h-8 w-36 items-center justify-center gap-x-2 text-sm font-medium"
                  onClick={handleEditProfile}
               >
                  <IconMingcuteEdit2Fill className="size-4" />
                  Edit Profile
               </HuginnButton>
            ) : (
               <>
                  <HuginnButton
                     color="primary"
                     className="flex h-8 w-36 items-center justify-center gap-x-2 text-sm font-medium"
                     onClick={handleMessage}
                     disabled={createDM.isPending}
                  >
                     <IconMingcuteMessage1Fill className="size-4" />
                     Send Message
                  </HuginnButton>
                  <Tooltip>
                     <Tooltip.Trigger
                        className="bg-surface hover:bg-surface/80 flex size-8 shrink-0 items-center justify-center rounded-md text-white transition-colors disabled:cursor-not-allowed"
                        onClick={handleFriendAction}
                        disabled={createRelationship.isPending || removeRelationship.isPending}
                     >
                        {relationship?.type === RelationshipType.FRIEND ? (
                           <IconMingcuteUserXFill className="size-4" />
                        ) : relationship?.type === RelationshipType.PENDING_INCOMING ? (
                           <IconMingcuteUserFollow2Fill className="size-4" />
                        ) : relationship?.type === RelationshipType.PENDING_OUTGOING ? (
                           <IconMingcuteUserXFill className="size-4" />
                        ) : (
                           <IconMingcuteUserAdd2Fill className="size-4" />
                        )}
                     </Tooltip.Trigger>
                     <Tooltip.Content>{friendTooltip}</Tooltip.Content>
                  </Tooltip>
               </>
            )}
         </div>

         {hasLowerContent && (
            <>
               <div className="mx-5 h-0.5" style={{ backgroundColor: `color-mix(in srgb, ${accentColor || "white"} 20%, transparent)` }} />
               <div className="flex flex-col gap-y-5 p-5">
                  {user.bio && (
                     <ProfileAboutMe accentColor={accentColor}>
                        <div className="text-sm leading-relaxed text-white/80">
                           {user.bio.split("\n").map((line, i) => (
                              <div key={i}>{line}</div>
                           ))}
                        </div>
                     </ProfileAboutMe>
                  )}
                  <ActivityCard userId={props.userId} accentColor={accentColor} />
                  {roles.length > 0 && (
                     <div className="bg-surface rounded-md px-3 py-2.5">
                        <HuginnLabel className="text-tiny mb-1">Roles</HuginnLabel>
                        <ul className="flex flex-wrap gap-1.5">
                           {roles.map((role) => (
                              <li
                                 key={role.id}
                                 className="bg-surface-alt flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs text-white"
                              >
                                 <div className="size-3 shrink-0 rounded-full bg-white/50" style={{ backgroundColor: role.color ?? undefined }} />
                                 <div className="wrap-anywhere">{role.name}</div>
                              </li>
                           ))}
                        </ul>
                     </div>
                  )}
               </div>
            </>
         )}
      </div>
   );
}

export default function UserProfileModal() {
   const { userProfile: modal } = useModals();

   return (
      <HuginnDialogPanel className="w-full max-w-md overflow-hidden" headless>
         <Suspense
            fallback={
               <div className="bg-surface-alt flex h-48 items-center justify-center rounded-lg">
                  <HuginnLoadingIcon className="size-10" />
               </div>
            }
         >
            <DialogBody className="scroll-surface scroll-super-thin max-h-[90dvh] overflow-y-auto p-0!">
               <ProfileContent userId={modal.userId} />
            </DialogBody>
         </Suspense>
      </HuginnDialogPanel>
   );
}

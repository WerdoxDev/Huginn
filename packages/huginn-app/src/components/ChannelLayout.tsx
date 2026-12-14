import GuildsBar from "@components/GuildsBar";
import UserInfo from "@components/UserInfo";
import { useInset } from "@contexts/InsetContext";
import { BackHandlerId, useBackHandler } from "@hooks/useBackHandler";
import { useIsMobile } from "@hooks/useIsMobile";
import { useSidebarStore } from "@stores/sidebarStore";
import { useStorage } from "@stores/storageStore";
import { useThisUser } from "@stores/userStore";
import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";

export default function ChannelLayout({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
   const { user } = useThisUser();
   const {
      isLeftOpen,
      isRightOpen,
      leftOffset,
      openLeft,
      setLeftOffset,
      leftSidebarWidth,
      resetToCenter,
      isDragging,
      setIsDragging,
      cancelDrag,
      openRight,
      closeRight,
   } = useSidebarStore();
   const { lastNavBarHeight } = useInset();

   const settings = useStorage("settings");

   const isMobile = useIsMobile();
   const [startX, setStartX] = useState(0);
   const [startY, setStartY] = useState(0);

   const containerRef = useRef<HTMLDivElement | null>(null);
   const threshold = 50;

   function handleTouchStart(e: TouchEvent) {
      if (!isMobile) return;
      setIsDragging(true);
      setStartX(e.touches[0].clientX);
      setStartY(e.touches[0].clientY);
   }

   function handleTouchMove(e: TouchEvent) {
      if (!isDragging || !isMobile) return;

      const target = e.target as HTMLElement;
      if (target.closest("[data-ignore-swipe]")) return;

      const currentX = e.touches[0].clientX;
      const currentY = e.touches[0].clientY;
      const diffX = currentX - startX;
      const diffY = currentY - startY;

      if (Math.abs(diffY) > Math.abs(diffX) && (isLeftOpen || leftOffset === 0)) {
         setIsDragging(false);
         return;
      }

      if (!isLeftOpen && !isRightOpen) {
         if (diffX > 0) {
            setLeftOffset(Math.min(diffX, leftSidebarWidth));
         } else if (diffX < 0) {
            setLeftOffset(0);
         }
      } else if (isLeftOpen) {
         const newOffset = leftSidebarWidth + diffX;
         setLeftOffset(Math.max(0, Math.min(newOffset, leftSidebarWidth)));
      }
   }

   function handleTouchEnd() {
      if (!isMobile) return;
      setIsDragging(false);

      if (!isLeftOpen && !isRightOpen) {
         if (leftOffset > threshold) {
            setLeftOffset(leftSidebarWidth);
            openLeft();
         } else {
            setLeftOffset(0);
         }
      } else if (isLeftOpen) {
         if (leftOffset < leftSidebarWidth - threshold) {
            setLeftOffset(0);
            resetToCenter();
         } else {
            setLeftOffset(leftSidebarWidth);
         }
      }
   }

   useEffect(() => {
      cancelDrag();
      return cancelDrag;
   }, [isMobile, cancelDrag]);

   useEffect(() => {
      if (isMobile || !settings) return;

      if (settings.isChannelSidebarOpen) {
         openRight();
      } else {
         closeRight();
      }
   }, [isMobile, settings?.isChannelSidebarOpen, openRight, closeRight]);

   useBackHandler(BackHandlerId.LeftSidebar, () => {
      if (!isLeftOpen) {
         openLeft();
         return true;
      }
   });

   useBackHandler(BackHandlerId.RightSidebar, () => {
      if (isRightOpen) {
         closeRight();
         return true;
      }
   });

   return (
      <div
         className="bg-surface relative flex h-full w-full overflow-hidden select-none"
         ref={containerRef}
         onTouchStart={handleTouchStart}
         onTouchMove={handleTouchMove}
         onTouchEnd={handleTouchEnd}
         onTouchCancel={cancelDrag}
      >
         <div
            className={clsx(
               "fixed inset-0 z-10 bg-black/50 transition-all lg:pointer-events-none lg:z-auto lg:opacity-0",
               isLeftOpen ? "opacity-100" : "pointer-events-none opacity-0",
            )}
            style={{ bottom: lastNavBarHeight }}
            onClick={resetToCenter}
         />

         <div
            className={clsx(
               "absolute top-0 bottom-0 z-20 flex lg:relative lg:top-0 lg:bottom-0 lg:z-auto lg:h-full",
               !isDragging && "transition-transform",
            )}
            style={{
               width: leftSidebarWidth,
               transform: isMobile ? `translateX(-${leftSidebarWidth - leftOffset}px)` : "none",
            }}
         >
            <GuildsBar />
            <div className="bg-surface flex w-64 shrink-0 flex-col">
               {sidebar}
               {user && <UserInfo user={user} />}
            </div>
         </div>
         <div
            className={clsx("bg-surface-deep w-full overflow-hidden", !isDragging && "transition-transform")}
            style={{ transform: isMobile ? `translateX(${leftOffset}px)` : "none" }}
         >
            {children}
         </div>
      </div>
   );
}

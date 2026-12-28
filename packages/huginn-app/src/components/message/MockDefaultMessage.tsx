import UserAvatar from "@components/UserAvatar";
import clsx from "clsx";

export default function MockDefaultMessage(props: {
   separate?: boolean;
   text: string;
   authorColor?: string | null;
   roundedTop?: number;
   roundedBottom?: number;
   end?: boolean;
   self?: boolean;
   marginTop?: boolean;
}) {
   return (
      <div
         className={clsx(
            "group hover:bg-surface-alt/70 active:bg-surface-alt/70 flex flex-col items-start gap-y-2 pl-4 transition-colors duration-150",
            props.separate && "pt-2",
            props.separate && props.end && "pb-2",
            props.separate && props.marginTop && "mt-1.5",
         )}
      >
         {props.separate && (
            <div className="flex min-h-8.5 w-full items-center gap-x-2 pr-2">
               <div className="shrink-0">
                  <UserAvatar userId="0" size={1.75} />
               </div>
               <div className="text-text truncate text-sm" style={{ color: props.authorColor ?? undefined }}>
                  {props.self ? "You" : "ThorEnjoyer"}
               </div>
               <div className="text-text/70 shrink-0 text-xs">{props.self ? "27.12.2024 11:40" : "27.12.2024 11:41"}</div>
            </div>
         )}
         <div
            className={clsx(
               "mr-2.5 px-2.5 py-1.5 font-normal wrap-anywhere whitespace-break-spaces text-white transition-shadow group-hover:shadow-sm",
               props.self ? "bg-primary-800" : "bg-surface",
               props.separate && "rounded-t-xl!",
               props.end && "rounded-b-xl!",
            )}
            style={{
               borderTopRightRadius: props.roundedTop,
               borderBottomRightRadius: props.roundedBottom,
            }}
         >
            {props.text}
         </div>
      </div>
   );
}

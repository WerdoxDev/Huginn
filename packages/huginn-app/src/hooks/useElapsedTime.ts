import moment from "moment";
import { useEffect, useState } from "react";

export function useElapsedTime(startTime?: number) {
   const [currentTime, setCurrentTime] = useState(new Date());

   useEffect(() => {
      const timer = setInterval(() => {
         setCurrentTime(new Date());
      }, 1000);

      return () => {
         clearInterval(timer);
      };
   }, [startTime]);

   function getFormattedDuration(format: "full" | "compact" = "full") {
      const duration = moment.duration(Math.max(0, moment(currentTime).diff(startTime)));
      const hours = Math.floor(duration.asHours());
      const minutes = duration.minutes();
      const seconds = duration.seconds().toString().padStart(2, "0");

      if (format === "compact" && !hours) return `${minutes}:${seconds}`;

      const formattedHours = format === "compact" ? hours : hours.toString().padStart(2, "0");
      return `${formattedHours}:${minutes.toString().padStart(2, "0")}:${seconds}`;
   }

   return { getFormattedDuration };
}

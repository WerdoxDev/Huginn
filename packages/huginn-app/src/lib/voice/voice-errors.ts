import { TransportError } from "@huginnjs/api";
import { VoiceSignallingErrorCode } from "@huginnjs/shared";

export const voiceTimeoutMessage = "A voice request timed out. Check your connection. If the problem continues, leave and rejoin the call.";

export function getVoiceConnectionErrorMessage(error: unknown): string {
   if (error instanceof TransportError) {
      if (error.code === VoiceSignallingErrorCode.COMMAND_TIMEOUT) return "Joining the call timed out. Check your connection and try again.";
      return error.message;
   }

   return "Make sure you have an internet connection and try again.";
}

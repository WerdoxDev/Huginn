import type { Producer, RtpEncodingParameters } from "mediasoup-client/types";

import { clamp, CONSTANTS, EventEmitter, type MediasoupAppData } from "@huginnjs/shared";

import type { VoiceStreamOptions } from ".";
import type { VoiceTransportManager } from "./voice-transport-manager";

type Events = {
   video_constraints_updated: { width?: number; height?: number; frameRate?: number };
   video_bitrate_updated: { maxBitrate: number };
   audio_bitrate_updated: { maxBitrate: number };
};

export class VoiceStreamManager extends EventEmitter<Events> {
   private transport: VoiceTransportManager;
   // a stream with audio is opened, but before audio is produced, a call to close the audio happens. This is to remove that pending audio and prevent
   // it from being produced after the close call.
   private readonly pendingStreamAudio = new Set<{ track: MediaStreamTrack }>();

   public constructor(transport: VoiceTransportManager) {
      super();
      this.transport = transport;
      transport.on("reset", () => this.cancelQueuedAudio());
   }

   public async openStream(videoTrack?: MediaStreamTrack, audioTrack?: MediaStreamTrack, options?: VoiceStreamOptions): Promise<void> {
      const maxVideoBitrate = clamp(options?.maxVideoBitrate ?? CONSTANTS.DEFAULT_VIDEO_BITRATE, CONSTANTS.MIN_VIDEO_BITRATE, CONSTANTS.MAX_VIDEO_BITRATE);
      const maxAudioBitrate = clamp(options?.maxAudioBitrate ?? CONSTANTS.DEFAULT_AUDIO_BITRATE, CONSTANTS.MIN_AUDIO_BITRATE, CONSTANTS.MAX_AUDIO_BITRATE);
      const scalabilityMode = "L1T3";
      const useSimulcast = options?.useSimulcast ?? true;

      let videoProducer: Producer<MediasoupAppData> | undefined;
      if (videoTrack) {
         // ENCODING ORDERING MATTERS FOR SIMULCAST
         const encodings: RtpEncodingParameters[] = useSimulcast
            ? [
                 { scaleResolutionDownBy: 3, maxBitrate: maxVideoBitrate / 3, scalabilityMode },
                 { scaleResolutionDownBy: 1, maxBitrate: maxVideoBitrate, scalabilityMode },
              ]
            : [{ scaleResolutionDownBy: 1, maxBitrate: maxVideoBitrate, scalabilityMode }];

         // Audio waits for video and is not yet visible to the transport.
         const queued = audioTrack && { track: audioTrack };
         if (queued) this.pendingStreamAudio.add(queued);

         try {
            videoProducer = await this.transport.createProducer("stream_video", videoTrack, {
               encodings,
               codecOptions: { videoGoogleStartBitrate: 1000 },
            });
            if (videoProducer.closed || (queued && !this.pendingStreamAudio.has(queued))) return;
         } finally {
            if (queued) this.pendingStreamAudio.delete(queued);
         }
      }

      if (!audioTrack) return;

      try {
         await this.transport.createProducer("stream_audio", audioTrack, {
            encodings: [{ maxBitrate: maxAudioBitrate }],
            codecOptions: { opusStereo: true },
         });
      } catch (error) {
         // Only roll back video published by this call.
         if (videoProducer && this.transport.getProducer("stream_video") === videoProducer) {
            await this.closeStreamVideo().catch(() => undefined);
         }

         throw error;
      }
   }

   /**
    * Change resolution and/or framerate of the video track without replacing it
    * @param width - Target width
    * @param height - Target height
    * @param frameRate - Target frame rate
    */
   public async updateVideoConstraints(width?: number, height?: number, frameRate?: number): Promise<void> {
      const producer = this.transport.getProducer("stream_video");
      if (!producer) {
         throw new Error("No video producer found");
      }

      const track = producer.track;
      if (!track) {
         throw new Error("No video track found on producer");
      }

      const settings = track.getSettings();
      const constraints: MediaTrackConstraints = {};
      constraints.width = width ?? settings.width;
      constraints.height = height ?? settings.height;
      constraints.frameRate = frameRate ?? settings.frameRate;

      await track.applyConstraints(constraints);

      const newSettings = track.getSettings();

      this.emit("video_constraints_updated", {
         width: newSettings.width,
         height: newSettings.height,
         frameRate: newSettings.frameRate,
      });
   }

   /**
    * Update the max bitrate for video producer
    * @param maxBitrate - Maximum bitrate in bps
    */
   public async updateVideoBitrate(maxBitrate: number): Promise<void> {
      const clampedBitrate = clamp(maxBitrate, CONSTANTS.MIN_VIDEO_BITRATE, CONSTANTS.MAX_VIDEO_BITRATE);

      const producer = this.transport.getProducer("stream_video");
      if (!producer) {
         throw new Error("No video producer found");
      }

      const params = producer.rtpSender?.getParameters();
      if (!params) {
         throw new Error("Failed to get RTP parameters");
      }

      // Update encodings based on simulcast configuration
      if (params.encodings.length > 1) {
         params.encodings[0].maxBitrate = clampedBitrate / 3;
         params.encodings[1].maxBitrate = clampedBitrate;
      } else {
         params.encodings[0].maxBitrate = clampedBitrate;
      }

      await producer.rtpSender?.setParameters(params);

      this.emit("video_bitrate_updated", { maxBitrate: clampedBitrate });
   }

   /**
    * Update the max bitrate for audio producer
    * @param maxBitrate - Maximum bitrate in bps
    */
   public async updateAudioBitrate(maxBitrate: number): Promise<void> {
      const clampedBitrate = clamp(maxBitrate, CONSTANTS.MIN_AUDIO_BITRATE, CONSTANTS.MAX_AUDIO_BITRATE);

      const producer = this.transport.getProducer("stream_audio");
      if (!producer) {
         throw new Error("No audio producer found");
      }

      const params = producer.rtpSender?.getParameters();
      if (!params) {
         throw new Error("Failed to get RTP parameters");
      }

      params.encodings[0].maxBitrate = clampedBitrate;

      await producer.rtpSender?.setParameters(params);

      this.emit("audio_bitrate_updated", { maxBitrate: clampedBitrate });
   }

   /**
    * Update multiple video parameters at once
    * @param options - Combined options for constraints and bitrate
    */
   public async updateVideoParameters(options: { width?: number; height?: number; frameRate?: number; maxBitrate?: number }): Promise<void> {
      const { width, height, frameRate, maxBitrate } = options;

      // Update constraints if any are provided
      if (width !== undefined || height !== undefined || frameRate !== undefined) {
         await this.updateVideoConstraints(width, height, frameRate);
      }

      // Update bitrate if provided
      if (maxBitrate !== undefined) {
         await this.updateVideoBitrate(maxBitrate);
      }
   }

   public async replaceStreamVideoTrack(track: MediaStreamTrack): Promise<void> {
      await this.transport.replaceProducerTrack("stream_video", track);
   }

   public async replaceStreamAudioTrack(track: MediaStreamTrack): Promise<void> {
      await this.transport.replaceProducerTrack("stream_audio", track);
   }

   private cancelQueuedAudio(): void {
      for (const queued of this.pendingStreamAudio) queued.track.stop();
      this.pendingStreamAudio.clear();
   }

   public async closeStreamAudio(): Promise<void> {
      if (this.pendingStreamAudio.size) {
         this.cancelQueuedAudio();
         if (!this.transport.hasActiveOrPendingProducer("stream_audio")) return;
      }

      await this.transport.closeProducer("stream_audio");
   }

   public async closeStreamVideo(): Promise<void> {
      await this.transport.closeProducer("stream_video");
   }

   public async closeStream(): Promise<void> {
      const audio = this.pendingStreamAudio.size > 0 || this.transport.hasActiveOrPendingProducer("stream_audio");
      const video = this.transport.hasActiveOrPendingProducer("stream_video");

      await Promise.all([audio && this.closeStreamAudio(), video && this.closeStreamVideo()]);
   }
}

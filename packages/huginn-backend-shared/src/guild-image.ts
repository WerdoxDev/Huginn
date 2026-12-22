import sharp from "sharp";

export async function prepareGuildImage(data: ArrayBuffer, kind: "icon" | "banner"): Promise<ArrayBuffer> {
   const image = sharp(Buffer.from(data), { animated: true, limitInputPixels: 40_000_000 });
   const { format, width, height, pageHeight } = await image.metadata();
   if (!["png", "jpeg", "webp", "gif"].includes(format)) throw new Error("Unsupported guild image");

   const ratio = kind === "icon" ? 1 : 16 / 9;
   const maxWidth = kind === "icon" ? 1024 : 1920;
   const targetWidth = Math.min(maxWidth, width, Math.round((pageHeight ?? height) * ratio));
   const targetHeight = Math.max(1, Math.round(targetWidth / ratio));

   const output = await image.resize(targetWidth, targetHeight, { fit: "cover" }).toBuffer();
   return new Uint8Array(output).buffer;
}

const aspectRatio = 16 / 9;
const minTileHeight = 144;
const minTileWidth = minTileHeight * aspectRatio;
const maxTileWidth = 640;

export function getVoiceGridLayout(count: number, width: number, height: number, gap = 12) {
   if (count <= 0 || width <= 0 || height <= 0) {
      return { elementWidth: 0, elementHeight: 0 };
   }

   let best = { elementWidth: 0, elementHeight: 0 };

   for (let rows = 1; rows <= count; rows++) {
      const cols = Math.ceil(count / rows);
      const tileWidth = Math.floor(Math.min(maxTileWidth, (width - (cols - 1) * gap) / cols, ((height - (rows - 1) * gap) / rows) * aspectRatio));
      const tileHeight = Math.floor(tileWidth / aspectRatio);

      if (tileWidth >= minTileWidth && tileHeight >= minTileHeight && tileWidth > best.elementWidth) {
         best = { elementWidth: tileWidth, elementHeight: tileHeight };
      }
   }

   if (best.elementWidth > 0) {
      return best;
   }

   // Keep tiles at the minimum size until all rows fit without scrolling.
   return { elementWidth: Math.min(Math.floor(width), minTileWidth), elementHeight: minTileHeight };
}

import { hasPermission, type Overwrite, P } from "./permissions";

export function getChannelMemberListId(everyone: bigint, overwrites: readonly Overwrite[]): string {
   if (hasPermission(everyone, P.VIEW_CHANNEL) && !overwrites.some((o) => hasPermission(o.deny, P.VIEW_CHANNEL))) return "everyone";

   const entries: string[] = [];
   for (const overwrite of overwrites) {
      if (hasPermission(overwrite.allow, P.VIEW_CHANNEL)) entries.push(`allow:${overwrite.targetId}`);
      if (hasPermission(overwrite.deny, P.VIEW_CHANNEL)) entries.push(`deny:${overwrite.targetId}`);
   }

   return murmurHash3(entries.sort().join(",")).toString();
}

// MurmurHash3 x86 32-bit, seed 0. The permission string contains only ASCII.
function murmurHash3(value: string): number {
   let hash = 0;
   for (let i = 0; i < value.length; i += 4) {
      // Out-of-bounds char codes become zero under bitwise operations.
      let block = value.charCodeAt(i) | (value.charCodeAt(i + 1) << 8) | (value.charCodeAt(i + 2) << 16) | (value.charCodeAt(i + 3) << 24);
      block = Math.imul(block, 0xcc9e2d51);
      block = (block << 15) | (block >>> 17);
      hash ^= Math.imul(block, 0x1b873593);

      if (i + 4 > value.length) break;
      hash = (hash << 13) | (hash >>> 19);
      hash = Math.imul(hash, 5) + 0xe6546b64;
   }

   hash ^= value.length;
   hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
   hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
   return (hash ^ (hash >>> 16)) >>> 0;
}

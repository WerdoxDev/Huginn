import type { GatewayMemberListItem, GatewayMemberListOp, GatewayMemberListRange } from "@huginnjs/shared";

function key(item: GatewayMemberListItem) {
   return "group" in item ? `group:${item.group.id}` : item.member.user.id;
}

export function diffMemberListRange(
   range: GatewayMemberListRange,
   previous: GatewayMemberListItem[],
   items: GatewayMemberListItem[],
   canShift: boolean,
): GatewayMemberListOp[] {
   const [start, end] = range;
   const ops: GatewayMemberListOp[] = [];

   // Shifts affect every later index, including other independently subscribed windows.
   if (!canShift) {
      items.forEach((item, offset) => {
         if (!Bun.deepEquals(previous[offset], item)) ops.push({ op: "UPDATE", index: start + offset, item });
      });
      if (previous.length > items.length) ops.push({ op: "INVALIDATE", range: [start + items.length, start + previous.length - 1] });
      return ops;
   }

   // Work in the same evolving index space as the client. A window is bounded to 100 rows.
   const rows = [...previous];
   const wanted = new Set(items.map(key));
   for (let offset = 0; offset < items.length; offset++) {
      const index = start + offset;
      const item = items[offset];

      // Drop departed rows and rows moving down when their successor takes this index.
      while (rows[offset] && (!wanted.has(key(rows[offset])) || (rows[offset + 1] && key(rows[offset + 1]) === key(item)))) {
         rows.splice(offset, 1);
         ops.push({ op: "DELETE", index });
      }

      if (rows[offset] && key(rows[offset]) === key(item)) {
         if (!Bun.deepEquals(rows[offset], item)) ops.push({ op: "UPDATE", index, item });
         continue;
      }

      const from = rows.findIndex((row) => key(row) === key(item));
      if (from !== -1) {
         rows.splice(from, 1);
         ops.push({ op: "DELETE", index: start + from });
      }
      rows.splice(offset, 0, item);
      // A displaced row beyond the window must be supplied again if it returns.
      if (rows.length > end - start + 1) rows.pop();
      ops.push({ op: "INSERT", index, item });
   }

   for (let index = start + rows.length - 1; index >= start + items.length; index--) ops.push({ op: "DELETE", index });
   return ops;
}

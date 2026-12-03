import { Dialog } from "@base-ui/react";
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import SettingsModal from "./SettingsModal";

it("only offers System settings on desktop", () => {
   render(
      <Dialog.Root defaultOpen>
         <Dialog.Portal>
            <SettingsModal />
         </Dialog.Portal>
      </Dialog.Root>,
   );

   const settings = within(screen.getByRole("dialog", { name: "Settings" }));
   expect(settings.queryByRole("button", { name: "Theme" })).not.toBeNull();
   const systemTab = settings.queryByRole("button", { name: "System" });
   expect(Boolean(systemTab)).toBe(__IS_ELECTRON__);
});

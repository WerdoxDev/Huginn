import { useFileDialog } from "@hooks/useFileDialog";
import { useModals } from "@stores/modalsStore";

import ImagePicker from "./ImagePicker";

export default function IconPicker(props: { data?: string | null; onChange: (data: string | null) => void }) {
   const { openFileDialog } = useFileDialog("image");
   const { updateModals } = useModals();

   async function handleEditIcon() {
      const result = await openFileDialog();
      if (!result) return;

      updateModals({
         imageCrop: {
            isOpen: true,
            originalImageData: result.dataUrl,
            mimeType: result.mimeType,
            cropType: "avatar",
            callback: (data) => {
               props.onChange(data);
               updateModals({ imageCrop: { isOpen: false } });
            },
         },
      });
   }

   return <ImagePicker data={props.data} editButtonColor="surface-alt" onDelete={() => props.onChange(null)} onEdit={handleEditIcon} />;
}

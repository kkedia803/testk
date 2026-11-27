/** Downscales a large photo in the browser so it fits under the hosting body limit. */
export async function downscaleImage(file: File, targetBytes: number): Promise<File> {
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  let quality = 0.85;
  for (let i = 0; i < 4; i++) {
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", quality));
    if (blob && blob.size <= targetBytes) return new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" });
    scale *= 0.8;
    quality = Math.max(0.6, quality - 0.1);
  }
  return file;
}

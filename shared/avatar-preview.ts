export const avatarFileTypes = 'image/jpeg,image/png,image/webp';

export async function cropAvatar(file: File): Promise<Blob> {
  if (!avatarFileTypes.split(',').includes(file.type) || file.size === 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Выбери изображение JPEG, PNG или WebP до 10 МБ.');
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 20_000_000) throw new Error('Слишком большое изображение.');
    const edge = Math.min(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(edge, 320);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Не удалось обработать фотографию.');
    context.fillStyle = '#1b272d';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Не удалось обработать фотографию.')), 'image/jpeg', 0.85,
    ));
  } finally {
    URL.revokeObjectURL(url);
  }
}

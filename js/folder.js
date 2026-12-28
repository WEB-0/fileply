// Swap the still for a complete stack only when every part has decoded.
// A partial download (for example, offline) leaves a usable folder.
export function loadFolderLayers(base) {
  return Promise.all(['back', 'paper', 'movie', 'photo', 'cover'].map(async name => {
    const image = new Image();
    image.alt = '';
    image.draggable = false;
    image.className = 'part ' + (name === 'cover' || name === 'back' ? 'folder-' + name : name);
    image.src = base + name + '.webp';
    await image.decode();
    return image;
  }));
}

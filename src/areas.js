import { homedir } from 'node:os';
import { join } from 'node:path';

/** Profile folders that can be mapped. The browser only ever sends their ids. */
export function mapRoots(home = homedir()) {
  const folder = (id, label, name) => ({ id, label, path: () => join(home, name), within: () => home });
  return Object.freeze([
    folder('downloads', 'Downloads', 'Downloads'),
    folder('documents', 'Documentos', 'Documents'),
    folder('desktop', 'Área de Trabalho', 'Desktop'),
    folder('pictures', 'Imagens', 'Pictures'),
    folder('videos', 'Vídeos', 'Videos'),
    folder('music', 'Músicas', 'Music'),
    { id: 'profile', label: 'Perfil inteiro', path: () => home },
  ]);
}

import { homedir } from 'node:os';
import { join } from 'node:path';

/** Cleanup areas. Every one of them is a folder inside the profile of the current user. */
export function cleanupRules(home = homedir()) {
  const local = join(home, 'AppData', 'Local');
  const within = () => home;
  return Object.freeze([
    {
      id: 'temp',
      label: 'Temporários do seu perfil',
      description: 'Sobras de instaladores e programas na pasta temporária do seu usuário.',
      root: () => join(local, 'Temp'),
      within,
    },
    {
      id: 'nvidia-dx',
      label: 'Cache de shaders NVIDIA (DirectX)',
      description: 'É recriado pelo driver. O primeiro carregamento de jogos pode ficar mais lento.',
      root: () => join(local, 'NVIDIA', 'DXCache'),
      within,
    },
    {
      id: 'nvidia-gl',
      label: 'Cache de shaders NVIDIA (OpenGL)',
      description: 'É recriado pelo driver. O primeiro carregamento de jogos pode ficar mais lento.',
      root: () => join(local, 'NVIDIA', 'GLCache'),
      within,
    },
  ]);
}

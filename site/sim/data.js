/** Made-up files, the same ones used in the screenshots of the product page. */

export const areas = Object.freeze([
  { id: 'temp', label: 'Temporários do usuário', total: 117, files: 14,
    samples: [['instalacao-07.tmp', 11], ['instalacao-09.tmp', 8], ['instalacao-12.tmp', 10]] },
  { id: 'dx', label: 'Cache de shaders DirectX', total: 72, files: 9,
    samples: [['shader-2.bin', 5], ['shader-5.bin', 11], ['shader-7.bin', 12]] },
]);

/** One file is open in another program, to show that it stays. */
export const busy = Object.freeze({ area: 'temp', name: 'instalacao-09.tmp', size: 8 });

export const disk = Object.freeze({ free: '199,3', total: '476,8', projected: '199,5', usedShare: 0.58 });

export const folders = Object.freeze([
  { name: 'videos', size: 195, files: [['aniversario-2023.mp4', 96], ['gravacao-de-tela.mp4', 58], ['viagem-praia.mp4', 41]] },
  { name: 'Fotos', size: 68, files: [['viagem-praia.mp4', 41], ['album-familia.zip', 27]] },
  { name: 'documentos', size: 45, files: [['editor-setup (1).exe', 33], ['apresentacao.pptx', 12]] },
  { name: 'Instaladores', size: 33, files: [['editor-setup.exe', 33]] },
]);

export const groups = Object.freeze([
  { size: 41, files: ['Fotos\\viagem-praia.mp4', 'videos\\viagem-praia.mp4'] },
  { size: 33, files: ['documentos\\editor-setup (1).exe', 'Instaladores\\editor-setup.exe'] },
]);

export const channels = Object.freeze([
  ['inicio', 'Início'], ['limpeza', 'Limpeza'], ['mapa', 'Mapa'], ['copias', 'Cópias'], ['grandes', 'Grandes'],
  ['atualizacoes', 'Atualizar'], ['programas', 'Desinstalar'], ['restos', 'Restos'], ['lixeira', 'Lixeira'],
]);

export const playable = Object.freeze(['inicio', 'limpeza', 'mapa', 'copias']);

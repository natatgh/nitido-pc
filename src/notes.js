/**
 * What changed in each version, newest first. It ships with the app, so the window shown after
 * an update needs no internet. Add the entry together with the version in package.json.
 */
export const notes = Object.freeze([
  {
    version: '0.5.0-beta.8',
    date: '2026-12-06',
    after: [],
    sections: [{
      title: 'Correções',
      items: [
        { title: 'Lixeira e histórico', text: 'A lista principal mostra apenas os arquivos que continuam na Lixeira. Os registros antigos ficam em um histórico recolhido, e o menu só acende quando há arquivos presentes. Quando está vazia, a tela explica por que não há nada para esvaziar.' },
      ],
    }],
  },
  {
    version: '0.5.0-beta.7',
    date: '2026-12-06',
    after: [],
    sections: [{
      title: 'Novidades',
      items: [
        { title: 'Todos os discos', text: 'Mapa e Grandes agora reúnem seu perfil e os outros discos conectados em uma análise só. No disco do Windows entra apenas o perfil.' },
        { title: 'Resultado parcial por disco', text: 'A análise mede um disco por vez, com limite de quatro minutos, e informa quais áreas ficaram incompletas ou indisponíveis.' },
        { title: 'Arquivos de vários discos', text: 'Grandes mostra o caminho completo e permite reunir arquivos de discos diferentes em uma limpeza, conferindo cada um antes de enviar à Lixeira. Em discos removíveis, os arquivos ficam no lugar.' },
      ],
    }],
  },
  {
    version: '0.5.0-beta.6',
    date: '2026-12-04',
    after: [{
      title: 'Escolha se o app pode procurar versões novas.',
      text: 'A pergunta aparece na tela Início. Dá para mudar depois em Ferramentas.',
    }],
    sections: [{
      title: 'Novidades',
      items: [
        { title: 'Aviso de versão nova', text: 'Se você aceitar, o app consulta o GitHub ao abrir e avisa quando houver versão. Baixar e instalar continuam com você.' },
        { title: 'Procurar quando quiser', text: 'Em Ferramentas há um botão para procurar na hora.' },
        { title: 'Esta janela', text: 'Depois de atualizar, o app mostra o que mudou. Dá para reabrir em Ferramentas.' },
      ],
    }],
  },
  {
    version: '0.5.0-beta.5',
    date: '2026-12-04',
    after: [],
    sections: [{
      title: 'Novidades',
      items: [{ title: 'Primeira versão pública', text: 'Gratuito e de código aberto, sob a licença MIT.' }],
    }],
  },
]);

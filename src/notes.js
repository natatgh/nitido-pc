/**
 * What changed in each version, newest first. It ships with the app, so the window shown after
 * an update needs no internet. Add the entry together with the version in package.json.
 */
export const notes = Object.freeze([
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

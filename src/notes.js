/**
 * What changed in each version, newest first. It ships with the app, so the window shown after
 * an update needs no internet. Add the entry together with the version in package.json.
 */
export const notes = Object.freeze([
  {
    version: '0.5.0-beta.12',
    date: '2026-12-25',
    after: [],
    sections: [{
      title: 'Novidades e melhorias',
      items: [
        { title: 'Claro ou escuro', text: 'O app segue o tema do Windows, com o roxo e o amarelo de sempre. O amarelo marca o que pode sair e a ação principal; o vermelho, o que não tem volta.' },
        { title: 'Início mais direta', text: 'Um visor mostra o espaço livre no disco do Windows. Ao lado, um botão só indica o próximo passo: Varrer, Limpar ou abrir a Lixeira. As etapas, a alternância Antes/Depois e o botão Atualizar medidas saíram.' },
        { title: 'Telas com menos texto', text: 'Cada tela explica o que faz em um parágrafo curto, no lugar do passo a passo. As listas usam linhas simples.' },
        { title: 'Terminal em qualquer tema', text: 'O terminal que mostra cada tarefa continua escuro também no tema claro.' },
        { title: 'Janela estreita', text: 'O menu vira uma linha que desliza para o lado e mantém à vista a tela aberta.' },
        { title: 'Medidores sempre à vista', text: 'Processador, memória e atividade do disco ficam em um rodapé fixo em todas as telas. A leitura pausa quando a janela fica oculta.' },
      ],
    }, {
      title: 'Correções',
      items: [
        { title: 'Novidades em janela baixa', text: 'O botão Entendi continua visível quando a lista de novidades é longa.' },
        { title: 'Falha ao ler o disco', text: 'O visor avisa que o disco está indisponível, em vez de continuar em “Lendo o disco”.' },
      ],
    }],
  },
  {
    version: '0.5.0-beta.11',
    date: '2026-12-06',
    after: [],
    sections: [{
      title: 'Novidades e melhorias',
      items: [
        { title: 'Menu em grupos', text: 'As telas ficam agrupadas em Liberar espaço, Entender e Manter, sem numeração. Em janelas estreitas o menu vira uma coluna de ícones, com o nome ao passar o mouse.' },
        { title: 'Início diz como está o disco', text: 'Uma frase colorida mostra se o disco está com espaço, ficando cheio ou quase cheio. Os outros discos aparecem com barras quadriculadas, e a tela avisa quando a limpeza libera pouco, com atalhos para Grandes, Cópias e Desinstalar.' },
        { title: 'Botão principal que acompanha a etapa', text: 'Varrer, depois Limpar e, depois de limpar, Esvaziar a Lixeira para recuperar o espaço. As etapas Revisar e Enviar à Lixeira levam direto às telas. Varrer de novo virou um link discreto.' },
        { title: 'Início mais limpo', text: 'CPU, memória e disco ficam numa linha no rodapé, as conquistas ficam recolhidas, e o aviso de leitura parcial diz qual área não pôde ser lida.' },
        { title: 'Telas de busca explicam o que fazem', text: 'Grandes, Cópias, Restos, Atualizar e Mapa mostram um passo a passo antes do primeiro resultado.' },
        { title: 'Marcar todos em cima da lista', text: 'Em Atualizar, o botão fica acima dos programas e alterna para Desmarcar todos.' },
        { title: 'Leitura mais confortável', text: 'Nenhum texto fica abaixo de 12 px, e os botões comuns ficaram mais discretos para destacar a ação principal.' },
      ],
    }],
  },
  {
    version: '0.5.0-beta.10',
    date: '2026-12-06',
    after: [],
    sections: [{
      title: 'Correções e melhorias',
      items: [
        { title: 'Medidores ao vivo', text: 'CPU, memória e atividade dos discos são atualizadas continuamente na tela Início. A leitura pausa quando a tela fica oculta e retoma ao voltar.' },
        { title: 'Atividade e espaço são diferentes', text: 'O medidor Disco agora mostra o tempo ativo do disco físico mais ocupado. A barra ao lado continua mostrando o espaço ocupado e livre.' },
        { title: 'Outros discos à vista', text: 'A tela Início mostra os outros discos conectados e atalhos para Mapa e Grandes. As duas telas já abrem com Todos os discos selecionado; você também pode escolher uma unidade no campo Área.' },
        { title: 'Atualizar a lista de discos', text: 'Use Procurar discos de novo depois de conectar uma unidade. Se não for possível listar os discos, a tela mostra o problema e permite tentar novamente.' },
      ],
    }],
  },
  {
    version: '0.5.0-beta.9',
    date: '2026-12-06',
    after: [{ title: 'Ative uma vez em Ferramentas', text: 'Ligue “Baixar e instalar atualizações automaticamente” para receber as próximas versões sem abrir o navegador. Quem só autorizou procurar versões continua escolhendo quando instalar.' }],
    sections: [{
      title: 'Novidades',
      items: [
        { title: 'Atualização automática', text: 'O app instalado pode baixar a versão nova do GitHub, conferir o SHA-256, instalar e reabrir sozinho, mantendo o histórico.' },
        { title: 'Atualizar agora', text: 'Em Ferramentas, instale a versão encontrada com um clique. A versão sem instalar continua usando a página de download.' },
        { title: 'Espera pelas tarefas', text: 'A atualização automática aguarda a análise, limpeza ou manutenção em andamento terminar antes de reiniciar.' },
        { title: 'Conferência e recuperação', text: 'O pacote é conferido antes do download ser executado. Uma cópia da instalação anterior é guardada para recuperação se o instalador falhar.' },
      ],
    }],
  },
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

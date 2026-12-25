# Nítido PC

Painel local em português para entender onde o espaço do SSD ou HD está indo no Windows. É gratuito e de código aberto, sob a [licença MIT](LICENSE). A versão 0.5.0-beta.12 reúne diagnóstico, limpeza revisada, mapa de disco (incluindo todos os discos em uma análise), remoção de cópias e de arquivos grandes, atualização e desinstalação de programas, restos no AppData, histórico da Lixeira, programas que abrem com o Windows, ajustes com desfazer, manutenção do Windows e um relatório antes e depois para atendimentos.

## Baixar

A Beta está na [página de versões](https://github.com/natatgh/nitido-pc/releases). Os arquivos **não têm assinatura digital**, então o Windows pode avisar antes de abrir: baixe só dali e confira o SHA-256 publicado junto (`certutil -hashfile <arquivo> SHA256`). Faça backup do que for importante. Página do projeto: https://nitido-pc.vercel.app

## Abrir no Windows

Com o pacote Beta, o Node.js vai junto: abra o `NitidoPC-Setup` (instala só para o seu usuário) ou extraia o `.zip` e abra `NitidoPC.exe`. O app abre em janela própria. A instalação vai para `%LOCALAPPDATA%\Programs\NitidoPC` e sai por **Aplicativos instalados**; o histórico em `%LOCALAPPDATA%\NitidoPC` fica.

A partir do repositório, com Windows e Node.js 22 ou superior, sem administrador e sem dependências:

1. Execute `abrir.cmd` ou `node src/start.js`.
2. O painel abre no navegador padrão. Se não abrir, copie o endereço completo `http://127.0.0.1:...#chave=...` mostrado no terminal. Sem a chave, as ações ficam bloqueadas.
3. A varredura começa sozinha. Em **Início**, aperte **Limpar** e confirme, ou **Escolher itens** para revisar antes.
4. O que foi encontrado já vem marcado; desmarque o que quiser manter. Para devolver, use **Restaurar** (um arquivo) ou **Restaurar tudo** (a limpeza inteira), no resultado ou na tela **Lixeira**.
5. Feche o terminal ou pressione Ctrl+C para encerrar.

## Telas

- **Início:** um visor com o espaço livre no disco do Windows, a barra de ocupado, o que pode sair e livre, e uma frase de estado. Ao lado, o próximo passo em um botão só: Varrer, Limpar (com confirmação) ou abrir a Lixeira. A varredura é automática ao abrir e só lê. Abaixo, o que pode sair por área, os outros discos e conquistas calculadas só pelo histórico real da Lixeira. O rodapé, fixo em todas as telas, mostra ao vivo processador, memória e atividade dos discos (o mais ocupado) e pausa quando a janela fica oculta. Letras e desenhos são próprios (`public/pixel.js`).
- **Limpeza:** temporários do perfil e caches de shaders NVIDIA (DirectX e OpenGL), apenas arquivos sem alterações há sete dias. Cada categoria lista os 300 maiores; marcar o nome da área inclui todos os elegíveis, também os não listados, até 2.000 por rodada. As áreas vêm marcadas; nada é movido sem confirmação. Em **Cópias**, nada vem marcado.
- **Mapa de disco:** anel clicável e lista das maiores pastas e arquivos de Downloads, Documentos, Área de Trabalho, Imagens, Vídeos, Músicas ou do perfil, sem seguir links. Inclui a análise rápida com exportação em JSON.
- **Cópias:** arquivos idênticos pelo SHA-256 do conteúdo inteiro, a partir de 1 MB. Ao menos uma cópia de cada grupo fica no lugar e é mantida aberta enquanto as outras vão para a Lixeira. Ficam fora `AppData`, pastas do OneDrive, arquivos sem conteúdo totalmente local (inclui compactados e esparsos), vínculos e nomes terminados em ponto ou espaço.
- **Grandes e antigos:** até 200 dos maiores arquivos das mesmas áreas, a partir de um tamanho e sem alterações há um período (conta a data mais recente entre a alteração e a chegada à pasta; o Windows não informa com segurança o último uso). Ficam de fora os mesmos itens das Cópias: `AppData`, `node_modules`, pastas iniciadas por ponto, OneDrive, arquivos sem conteúdo totalmente local (inclui compactados e esparsos) e vínculos. Nada vem marcado, e só vai para a Lixeira o que continua igual à busca.
- **Atualizar:** programas com versão nova segundo o `winget upgrade`, atualizados pelo app, um por vez, depois da confirmação (que vale como aceite dos termos de cada programa). O que o winget não conhece, ou cuja linha vem cortada, não aparece.
- **Desinstalar:** os programas da lista do Windows, do maior para o menor. O app abre o desinstalador registrado por cada um (MSI sempre com `msiexec /X`), espera terminar e confere se saiu da lista. Desinstalar não passa pela Lixeira. Apps da Microsoft Store e entradas sem um programa local não são removidos por aqui.
- **Restos:** pastas de primeiro nível em `AppData\Local` e `AppData\Roaming` cujo nome não bate com nenhum programa instalado (registro e pastas de programas) e sem nenhuma mudança pelo tempo escolhido (de 1 mês a 1 ano; 2 meses de início). É uma heurística, por isso nada vem marcado, pastas do Windows, de chaves, senhas e carteiras ficam de fora (assim como qualquer pasta com jogo salvo, chave ou credencial dentro), e os arquivos escolhidos vão para a Lixeira com restauração. Pasta que mudou depois da busca fica inteira; pastas vazias permanecem.
- **Outros discos:** além das pastas do perfil, Mapa, Cópias e Grandes listam os outros discos conectados. A tela Início mostra os outros discos conectados e um atalho para o Mapa. Mapa e Grandes já abrem com **Todos os discos** selecionado: um resultado só com o seu perfil e os outros discos, medidos um por vez em até quatro minutos, que avisa qual ficou incompleto. No disco do Windows entra só o perfil. Em disco inteiro, Cópias e Grandes deixam de fora pastas de programas e jogos (as que têm `.exe` ou `.dll`, e tudo abaixo delas). Em disco removível o Windows não usa Lixeira, então os arquivos ficam no lugar. A medição de um disco para em 90 segundos e avisa quando ficou parcial.
- **Ícones:** Atualizar e Desinstalar mostram o ícone que o Windows usa para cada programa, lido de arquivos locais. Em Atualizar o programa é casado pelo nome; para apps da Microsoft Store o logotipo vem do próprio pacote. Quando não dá para ter certeza, aparece um desenho padrão.
- **Tamanho da janela:** as listas longas ocupam a altura que sobra, com rolagem própria. Em janela média o menu vira uma coluna de ícones; em janela estreita, uma linha que desliza para o lado.
- **Visual:** claro ou escuro, conforme o Windows. As cores têm função: amarelo é o que pode sair e a ação que tira, roxo é navegação e espaço ocupado, vermelho é o que não tem volta.
- **Cancelar:** a varredura de limpeza, o mapa, as buscas de cópias e de grandes e a de restos têm um botão **Cancelar** no painel de andamento. O que já foi conferido aparece marcado como parcial, e uma limpeza cancelada não vem marcada. Em disco inteiro, uma pasta lida pela metade não oferece arquivos. O que move ou altera arquivos não pode ser interrompido.
- **Andamento:** enquanto uma tarefa roda, um painel de console (só leitura) mostra o que o app está fazendo de verdade: pasta lida, contadores, lotes enviados ou o texto do winget. Ao terminar, fica em "Ver registro". Reparo e otimização rodam como administrador e mostram só etapa e tempo.
- **Lixeira:** o que o app enviou, agrupado por limpeza, com restauração de um arquivo ou do grupo inteiro no local original. Nada é sobrescrito. Também dá para apagar em definitivo o que o app enviou, ou esvaziar a Lixeira inteira do Windows, sempre segurando o botão. O histórico fica em `%LOCALAPPDATA%\NitidoPC\historico.json`.
- **Ao ligar:** programas das chaves Run e das pastas Inicializar. Os itens do seu usuário podem ser desligados e religados, na mesma chave usada pelo Gerenciador de Tarefas; os de todos os usuários pedem a confirmação de administrador do Windows na hora. Tarefas agendadas e serviços não entram.
- **Ajustes:** preferências do usuário atual (aceleração do mouse, repetição de teclas, transparência e animações), uma por vez. O valor anterior é guardado em `%LOCALAPPDATA%\NitidoPC\ajustes.json` antes da mudança, e **Desfazer** devolve esse valor sem passar por cima do que foi alterado fora do app.
- **Versões:** o app avisa quando há versão nova (se você aceitar) e, depois de atualizar, mostra o que mudou. Na cópia instalada, **Baixar e instalar atualizações automaticamente**, em Ferramentas, permite baixar do GitHub, conferir o SHA-256, aguardar as tarefas em andamento, instalar e reabrir o app, preservando o histórico. A permissão de procurar versões continua separada da de instalar. A versão sem instalar usa download manual. As notas vão dentro do app (`src/notes.js`).
- **Ferramentas:** limpar o cache de DNS e, com a confirmação de administrador do Windows a cada vez, verificar e reparar arquivos (DISM e SFC) e otimizar o disco do Windows. Rodam em segundo plano, uma por vez.
- **Relatório:** marca o antes de um atendimento e gera um arquivo HTML com o disco livre antes e agora, o que foi enviado à Lixeira por área, restaurado ou apagado. Sem nomes de arquivos e sem medir desempenho. Pensado para quem cuida do computador de outras pessoas.

## Segurança dos arquivos

- Limpeza, cópias e arquivos grandes só movem para a Lixeira; apagar em definitivo existe apenas na tela **Lixeira**. Ao apagar o que o app enviou, cada item é conferido no registro da própria Lixeira antes. Se o Windows não garantir o envio à Lixeira, o arquivo fica onde está. Também ficam arquivos em uso, alterados depois da análise, links, redirecionamentos e arquivos com mais de um vínculo.
- Arquivos na Lixeira continuam ocupando o disco. O que não couber no limite da Lixeira fica no lugar.
- A restauração confere, no próprio registro da Lixeira, para onde o item vai voltar.

## Privacidade e limites

O processo escuta apenas no endereço de loopback e não tem telemetria nem servidor próprio. A internet só é usada quando você pede em **Atualizar** (o `winget` do Windows consulta as fontes dele e baixa os instaladores), quando procura uma versão nova do Nítido PC, ou pelo que um desinstalador ou o reparo do Windows fizerem por conta própria. A busca de versão nova consulta a API do GitHub, que vê o seu endereço de internet, como em qualquer site; nada sobre os seus arquivos é enviado. Ela só acontece pelo botão em **Ferramentas** ou ao abrir, se você aceitar a pergunta da tela **Início**. O download e a instalação automática de novas versões só acontecem se você ativar essa opção em Ferramentas; o pacote vem do GitHub e seu SHA-256 é conferido antes de executar. As varreduras têm limite de tempo e de itens e avisam quando são parciais. O JSON exportado inclui nomes e caminhos relativos dos maiores arquivos; confira antes de compartilhar. Use uma janela do app por vez. O histórico guarda até 10 mil itens; os mais antigos saem dele, mas continuam na Lixeira do Windows.

## Desenvolver

```powershell
npm.cmd run verify
npm.cmd run build:beta
```

O primeiro comando confere a sintaxe da interface e executa os testes com arquivos criados pelo próprio teste. O teste de instalação do pacote é separado. No Windows, alguns enviam esses arquivos à Lixeira real e os restauram, e alguns gravam em chaves de registro de teste, removidas ao final. Nenhum atualiza ou desinstala programas, esvazia a Lixeira ou pede administrador. Para ensaiar o painel com serviços reais ligados por engano, defina `NITIDO_ENSAIO=1`: com ela o app não pede administrador, não esvazia a Lixeira, não atualiza e não abre desinstaladores. O segundo monta o pacote.

### Montar o pacote

`build:beta` gera em `dist/` o instalador, o `.zip`, os SHA-256 e um manifesto com o hash de cada arquivo. A montagem não baixa nada: usa o `node.exe` da máquina (ou `--node`), o compilador C# e o `tar.exe` do Windows e o pacote **Microsoft.Web.WebView2 1.0.4370.26**, baixado uma vez de `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4370.26/microsoft.web.webview2.1.0.4370.26.nupkg` para `vendor/webview2/` (ou indicado em `--webview2`) e conferido por SHA-256. A licença do Node.js precisa estar em `installer/licencas/` com o nome da versão, obtida do repositório oficial na etiqueta correspondente; sem ela o pacote sai marcado como `interno` e não deve ser distribuído.

Testar a instalação em pasta, atalho e registro isolados:

```powershell
node scripts/instalacao.mjs --setup dist/NitidoPC-Setup-<versão>-x64.exe --zip dist/NitidoPC-<versão>-win-x64.zip
```

Para conferir a atualização entre versões, acrescente `--previous-setup <instalador-anterior.exe>`. O teste instala a versão anterior em pasta isolada, cria um histórico com arquivos de teste e confere se ele e as notas da atualização são preservados ao instalar a nova.

Acrescente também `--self-update` para executar o atualizador automático real, com processo separado, download simulado a partir do pacote local, instalação silenciosa e reabertura. Este modo só aceita destino isolado.

Em máquina limpa, com a Área Restrita do Windows ativada: `npm.cmd run sandbox` e abra `dist/sandbox/nitido-teste.wsb`. Para assinar, com um certificado de código instalado no usuário: `npm.cmd run build:beta -- --assinar <impressão digital> --carimbo <URL>`.

- `src/diagnostics.js` reúne as informações do sistema.
- `src/storage.js` registra as áreas permitidas e mede seus arquivos.
- `src/rules.js` e `src/eligibility.js` definem o que pode ser limpo e revalidam cada item.
- `src/cleanup.js` controla prévia, seleção, resultado e restauração.
- `src/recycle.js` e `src/recycle.ps1` falam com a Lixeira do Windows.
- `src/diskmap.js`, `src/tree.js` e `src/duplicates.js` fazem o mapa e a comparação de conteúdo.
- `src/copies.js`, `src/large.js`, `src/send.js` e `src/trash.js` cuidam da remoção de cópias e arquivos grandes e do histórico.
- `src/winget.js` e `src/updates.js` listam e atualizam programas; `src/installed.js` e `src/programs.js` desinstalam; `src/leftovers.js` procura restos; `src/drives.js` lista os outros discos.
- `src/elevated.js` e `src/maintenance.js` pedem administrador, por ação, e rodam a manutenção.
- `src/startup.js` lê a inicialização do Windows e liga ou desliga os itens do usuário.
- `src/tweaks.js`, `src/registry.js` e `src/registry.ps1` aplicam e desfazem os ajustes no registro do usuário.
- `src/report.js` soma o antes e depois de um atendimento.
- `src/setup.js`, `installer/` e `scripts/` montam, instalam e removem o pacote; `installer/windows/` tem o programa com a janela e o instalador.
- `src/server.js` e `src/api.js` servem a interface e a API local.
- `public/` contém a interface em HTML, CSS e JavaScript; `public/window.js` desenha os botões quando ela é a janela do programa.
- `test/` cobre a análise e a API com diretórios controlados.

Esta é uma versão Beta: foi testada em um computador com Windows 11, ainda não em máquina limpa, em conta sem administrador nem no Windows 10, e os arquivos não têm assinatura digital.

## Contribuir e licença

Veja [como contribuir](CONTRIBUTING.md) e [como avisar uma falha de segurança](SECURITY.md). O código é distribuído sob a [licença MIT](LICENSE), sem garantia. O pacote para Windows leva também o Node.js e o componente WebView2, cada um com a própria licença na pasta `runtime`.
